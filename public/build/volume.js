import * as THREE from '../vendor/three.module.js';

// ---------------------------------------------------------------------------
// Second Life primitives, built the way Second Life builds them.
//
// A prim is not a box or a sphere: it is a profile (a 2D contour) swept along a
// path (a line or a circle), with a set of parameters that bend both. That is
// what makes a hollow twisted cylinder possible at all, and it is why the
// parameters below are the ones a region sends in its shape block
// rather than invented ones.
//
//   box       square profile, line path
//   cylinder  circle profile, line path
//   prism     triangle profile, line path
//   sphere    half-circle profile, circular path of radius zero
//   torus     circle profile, circular path
//   tube      square profile, circular path
//   ring      triangle profile, circular path
//
// Every shape is one metre across in each direction and centred on its own
// origin, so the object's dimensions stay the mesh's scale — a handle drag, not
// a rebuild. Distances are profile-space metres: for a line path the profile
// lies flat, for a circular path its x runs outward from the axis and its y runs
// up, which is what turns a profile into a ring suspended round the origin.
//
// Faces are numbered the way a region numbers them, because face numbers are how
// textures and scripted llSetLinkPrimitiveParams calls name a surface: sides
// first in contour order, then the two caps, then the inside of a hollow. A box
// therefore has six, a cylinder three plus its hollow. The texture work that
// comes next reads these numbers directly.
// ---------------------------------------------------------------------------

const TAU = Math.PI * 2;
const DEG = Math.PI / 180;

// Which shapes exist, and which path and profile each is made of.
export const SHAPE_OF = {
  box: { path: 'line', profile: 'square' },
  cylinder: { path: 'line', profile: 'circle' },
  prism: { path: 'line', profile: 'triangle' },
  sphere: { path: 'circle', profile: 'halfcircle' },
  torus: { path: 'circle', profile: 'circleRing' },
  tube: { path: 'circle', profile: 'squareRing' },
  ring: { path: 'circle', profile: 'triangleRing' },
};

export const SHAPE_TYPES = Object.keys(SHAPE_OF);

const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);
const num = (v, fallback) => (Number.isFinite(v) ? v : fallback);

// The parameters every prim carries, with the values a fresh one starts on.
// The names are the region's: the shape block of an ObjectUpdate fills these
// fields, so the protocol work has nothing to rename on the way in.
export function defaultShape(type) {
  const ring = SHAPE_OF[type]?.path === 'circle' && type !== 'sphere';
  return {
    pathCutBegin: 0,
    pathCutEnd: 1,
    profileCutBegin: 0,
    profileCutEnd: 1,
    hollow: 0,
    twist: 0,
    twistBegin: 0,
    taperX: 0,
    taperY: 0,
    shearX: 0,
    shearY: 0,
    skew: 0,
    dimpleBegin: 0,
    dimpleEnd: 0,
    radiusOffset: 0,
    revolutions: 1,
    hole: ring ? 0.5 : 0,
  };
}

// A shape as a short string, for caching one geometry per distinct shape.
export function shapeKey(type, shape) {
  const s = { ...defaultShape(type), ...(shape || {}) };
  return SHAPE_TYPES.includes(type)
    ? `${type}|${Object.keys(s)
        .map((k) => `${k}=${Math.round(s[k] * 1000) / 1000}`)
        .join(',')}`
    : type;
}

// ---------------------------------------------------------------------------
// Profiles. A contour is a list of [x, y] points, whether it closes on itself,
// how many texture faces its edges add up to, and where a cap fans from.
// ---------------------------------------------------------------------------

function polygon(sides, radius, phase) {
  const pts = [];
  for (let i = 0; i < sides; i++) {
    const a = phase + (i / sides) * TAU;
    pts.push([Math.cos(a) * radius, Math.sin(a) * radius]);
  }
  return pts;
}

// A circle sampled finely enough that a 1 m prim looks round, but not so finely
// that a region full of them costs more than it shows.
function circlePts(radius, segments) {
  const pts = [];
  for (let i = 0; i < segments; i++) {
    const a = (i / segments) * TAU;
    pts.push([Math.cos(a) * radius, Math.sin(a) * radius]);
  }
  return pts;
}

function contourOf(type, s) {
  const hole = clamp(num(s.hole, 0), 0, 0.95);
  // A ring's cross-section sits between the hole and the outside of the prim.
  const inner = 0.5 * hole;
  const mid = (inner + 0.5) / 2;
  const radius = (0.5 - inner) / 2;

  switch (SHAPE_OF[type]?.profile) {
    case 'square':
      return { pts: polygon(4, Math.SQRT1_2, Math.PI / 4), closed: true, faces: 4, centre: [0, 0] };

    case 'triangle':
      return {
        pts: [
          [-0.5, -0.5],
          [0.5, -0.5],
          [0, 0.5],
        ],
        closed: true,
        faces: 3,
        centre: [0, 0],
      };

    case 'circle':
      return { pts: circlePts(0.5, 32), closed: true, faces: 1, centre: [0, 0] };

    // Half a circle standing on its diameter: revolved, the ends become the two
    // poles of the sphere, and its radius becomes the sphere's radius.
    case 'halfcircle': {
      const pts = [];
      const segments = 16;
      for (let i = 0; i <= segments; i++) {
        const a = (i / segments) * Math.PI;
        pts.push([Math.sin(a) * 0.5, Math.cos(a) * 0.5]);
      }
      return { pts, closed: false, faces: 1, centre: null };
    }

    case 'circleRing':
      return {
        pts: circlePts(radius, 24).map(([x, y]) => [x + mid, y]),
        closed: true,
        faces: 1,
        centre: [mid, 0],
      };

    case 'squareRing':
      return {
        pts: [
          [inner, -radius],
          [0.5, -radius],
          [0.5, radius],
          [inner, radius],
        ],
        closed: true,
        faces: 4,
        centre: [mid, 0],
      };

    case 'triangleRing':
      return {
        pts: [
          [inner, -radius],
          [0.5, 0],
          [inner, radius],
        ],
        closed: true,
        faces: 3,
        centre: [mid, 0],
      };

    default:
      return { pts: polygon(4, Math.SQRT1_2, Math.PI / 4), closed: true, faces: 4, centre: [0, 0] };
  }
}

// Cut a contour down to the fraction range a..b of its length. Second Life calls
// this the profile cut, and it is what turns a sphere into a bowl and a cylinder
// into a C.
function polyline(pts, closed) {
  const line = closed ? [...pts, pts[0]] : [...pts];
  const lens = [0];
  for (let i = 1; i < line.length; i++) {
    lens.push(lens[i - 1] + Math.hypot(line[i][0] - line[i - 1][0], line[i][1] - line[i - 1][1]));
  }
  return { line, lens, total: lens[lens.length - 1] };
}

function pointAt(line, lens, total, fraction) {
  const target = fraction * total;
  for (let i = 1; i < line.length; i++) {
    if (lens[i] >= target) {
      const span = lens[i] - lens[i - 1];
      const k = span > 0 ? (target - lens[i - 1]) / span : 0;
      return [
        line[i - 1][0] + (line[i][0] - line[i - 1][0]) * k,
        line[i - 1][1] + (line[i][1] - line[i - 1][1]) * k,
      ];
    }
  }
  return line[line.length - 1];
}

function trimContour(contour, begin, end) {
  if (begin <= 0.0001 && end >= 0.9999) return contour;
  const { line, lens, total } = polyline(contour.pts, contour.closed);
  const kept = [pointAt(line, lens, total, begin)];
  for (let i = 1; i < line.length - 1; i++) {
    const f = lens[i] / total;
    if (f > begin && f < end) kept.push(line[i]);
  }
  kept.push(pointAt(line, lens, total, end));
  return { ...contour, pts: kept, closed: false };
}

// The inside wall of a hollow prim: the same contour, scaled towards its centre
// to the fraction a hollow of that size leaves open. Hollow is the share of the
// profile taken out of the middle, so 0.05 is a pinhole through a solid prim and
// 0.95 is a shell whose wall is 2.5% of the prim's width at each side.
function shrink(contour, amount) {
  const [cx, cy] = contour.centre;
  const k = clamp(amount, 0, 0.95);
  return { ...contour, pts: contour.pts.map(([x, y]) => [cx + (x - cx) * k, cy + (y - cy) * k]), faces: contour.faces };
}

// ---------------------------------------------------------------------------
// Paths. Each step gives a frame: an origin, and the two directions the profile
// is laid out along, already rolled by the twist.
// ---------------------------------------------------------------------------

function isCircular(type) {
  return SHAPE_OF[type]?.path === 'circle';
}

function buildRings(type, s) {
  const circular = isCircular(type);
  const begin = clamp(num(s.pathCutBegin, 0), 0, 0.999);
  const end = clamp(num(s.pathCutEnd, 1), begin + 0.001, 1);
  const open = circular && (begin > 0.0001 || end < 0.9999);
  // More than one turn only means something when the path is being driven out of
  // its own plane — a coil — so without a radius offset or a twist the extra
  // turns would be the same circle drawn again.
  const coil = Math.abs(num(s.radiusOffset, 0)) > 1e-6 || Math.abs(num(s.twist, 0)) > 1e-6;
  const turns = circular && coil ? clamp(Math.round(num(s.revolutions, 1)), 1, 4) : 1;

  // A circle needs enough steps to read as round; a line needs enough to bend a
  // twist smoothly, and no more, because a straight side costs a quad per step.
  const steps = circular
    ? Math.max(10, Math.round(24 * turns * (end - begin)))
    : Math.max(1, Math.min(24, 2 + Math.round(Math.abs(num(s.twist, 0)) / 20)));

  const count = circular && !open ? steps : steps + 1;
  const twist = num(s.twist, 0) * DEG;
  const twistBegin = clamp(num(s.twistBegin, 0), 0, 0.95);
  const skew = num(s.skew, 0);
  const rings = [];

  for (let i = 0; i < count; i++) {
    const k = count === 1 ? 0 : i / steps;
    const t = begin + (end - begin) * k;

    let origin;
    let U;
    let V;
    let W;
    // The path is walked in the prim's own Second Life axes — x east, y north,
    // z up — because the geometry is built inside the world frame and never
    // turned afterwards. A line path climbs z; a circular one turns around z,
    // with the profile's x running outward from the axis and its y up the axis.
    if (circular) {
      const angle = TAU * turns * t;
      const cos = Math.cos(angle);
      const sin = Math.sin(angle);
      origin = new THREE.Vector3(0, 0, 0);
      U = new THREE.Vector3(cos, sin, 0);
      V = new THREE.Vector3(0, 0, 1);
      W = new THREE.Vector3(-sin, cos, 0);
    } else {
      origin = new THREE.Vector3(0, 0, t - 0.5);
      U = new THREE.Vector3(1, 0, 0);
      V = new THREE.Vector3(0, 1, 0);
      W = new THREE.Vector3(0, 0, 1);
    }

    // The twist ramps from where it is told to start, so a prim can hold its
    // shape at one end and wind up at the other.
    const ramp = twistBegin >= 0.9999 ? 0 : clamp((k - twistBegin) / (1 - twistBegin + 0.0001), 0, 1);
    const roll = twist * ramp + skew * 0.4 * k;
    if (roll) {
      const cos = Math.cos(roll);
      const sin = Math.sin(roll);
      const u2 = U.clone().multiplyScalar(cos).addScaledVector(V, sin);
      const v2 = V.clone().multiplyScalar(cos).addScaledVector(U, -sin);
      U = u2;
      V = v2;
    }

    rings.push({
      origin,
      U,
      V,
      W,
      t,
      k,
      circular,
      taperU: 1 + num(s.taperX, 0) * k,
      taperV: 1 + num(s.taperY, 0) * k,
      shearU: num(s.shearX, 0) * k,
      shearV: num(s.shearY, 0) * k,
      radial: 1 + num(s.radiusOffset, 0) * k,
      dimple: num(s.dimpleBegin, 0) * (1 - k) + num(s.dimpleEnd, 0) * k,
      closedPath: !open,
    });
  }

  return { rings, circular, open, steps, count };
}

// ---------------------------------------------------------------------------
// The sweep.
// ---------------------------------------------------------------------------

function ringPoint(ring, u, v) {
  const uu = ring.circular ? u * ring.radial : u * ring.taperU + ring.shearU;
  const vv = v * ring.taperV + ring.shearV;
  return new THREE.Vector3()
    .copy(ring.U)
    .multiplyScalar(uu)
    .addScaledVector(ring.V, vv)
    .add(ring.origin);
}

export function volumeGeometry(type, shape) {
  const s = { ...defaultShape(type), ...(shape || {}) };
  if (!SHAPE_OF[type]) return new THREE.BufferGeometry();

  const hollow = clamp(num(s.hollow, 0), 0, 0.95);
  const cutBegin = clamp(num(s.profileCutBegin, 0), 0, 0.99);
  const cutEnd = clamp(num(s.profileCutEnd, 1), cutBegin + 0.001, 1);
  const outer = trimContour(contourOf(type, s), cutBegin, cutEnd);
  // A hollow prim keeps its wall when the profile is cut: the inside is the same
  // trimmed contour pulled in towards the centre, so the outside and the inside
  // both stop at the cut and the wall shows as a flat face at each end of it.
  const inner = hollow > 0 && !isCircular(type) ? shrink(outer, hollow) : null;

  const { rings, circular, open, count } = buildRings(type, s);
  // A coil does not meet itself, so its ends stay open.
  const closedPath = circular && !open && Math.abs(num(s.radiusOffset, 0)) < 1e-6;

  const position = [];
  const index = [];
  const groups = [];

  const vertex = (ring, u, v) => {
    const p = ringPoint(ring, u, v);
    position.push(p.x, p.y, p.z);
    return position.length / 3 - 1;
  };

  function run(face, build) {
    const start = index.length;
    build();
    if (index.length > start) groups.push({ start, count: index.length - start, face });
  }

  // Where a profile collapses to a point — a sphere's poles, a fully tapered apex
  // — the quads there have no area. They are left out rather than kept as
  // invisible triangles that shade wrongly and waste the buffer.
  function flat(a, b, c) {
    const ab = b.clone().sub(a);
    const ac = c.clone().sub(a);
    return ab.cross(ac).length() < 1e-9;
  }

  // One band of quads: the surface between the contour edge a→b, swept along the
  // path. Each call owns its vertices, which is what gives a box hard edges and
  // keeps a face's triangles in one contiguous run for its texture.
  //
  // A line path stacks its profiles upwards, a circular path swings them round;
  // the two wind opposite ways, so the outward order is chosen per path rather
  // than assumed. `inward` builds the inside wall of a hollow prim.
  function band(contour, a, b, inward) {
    const pts = contour.pts;
    const get = (r) => (r + count) % count;
    const last = closedPath ? count : count - 1;
    const at = (ring, p) => ringPoint(ring, p[0], p[1]);

    for (let r = 0; r < last; r++) {
      const r0 = rings[get(r)];
      const r1 = rings[get(r + 1)];
      const p0 = pts[a];
      const p1 = pts[b];
      const q00 = at(r0, p0);
      const q10 = at(r1, p0);
      const q11 = at(r1, p1);
      const q01 = at(r0, p1);
      if (flat(q00, q10, q11) && flat(q00, q11, q01)) continue;
      const push = (q) => {
        position.push(q.x, q.y, q.z);
        return position.length / 3 - 1;
      };
      const v00 = push(q00);
      const v10 = push(q10);
      const v11 = push(q11);
      const v01 = push(q01);
      const tri = circular
        ? [v00, v10, v11, v00, v11, v01]
        : [v00, v11, v10, v00, v01, v11];
      if (inward) index.push(tri[0], tri[2], tri[1], tri[3], tri[5], tri[4]);
      else index.push(...tri);
    }
  }

  function cap(ring, contour, up) {
    const pts = contour.pts;
    const n = pts.length;
    const centre = contour.centre;
    const hub = ringPoint(ring, centre[0], centre[1] + ring.dimple * 0.5 * (up ? -1 : 1));
    const rimPts = pts.map(([u, v]) => ringPoint(ring, u, v));
    const c = vertex(ring, centre[0], centre[1] + ring.dimple * 0.5 * (up ? -1 : 1));
    const ids = pts.map(([u, v]) => vertex(ring, u, v));
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n;
      if (flat(hub, rimPts[i], rimPts[j])) continue;
      if (up) index.push(c, ids[i], ids[j]);
      else index.push(c, ids[j], ids[i]);
    }
  }

  // A polygon with no centre to fan from is capped from its first corner.
  function capFlat(ring, contour, up) {
    const pts = contour.pts;
    const ids = pts.map(([u, v]) => vertex(ring, u, v));
    for (let i = 1; i < ids.length - 1; i++) {
      if (up) index.push(ids[0], ids[i], ids[i + 1]);
      else index.push(ids[0], ids[i + 1], ids[i]);
    }
  }

  function addCap(ring, contour, up, face) {
    run(face, () => (contour.centre ? cap(ring, contour, up) : capFlat(ring, contour, up)));
  }

  const posOf = (i) => new THREE.Vector3(position[i * 3], position[i * 3 + 1], position[i * 3 + 2]);

  // One quad, wound so that it faces `want`. A cut's walls are the only place
  // where which way round a face goes depends on where the cut was made, and
  // asking the geometry is steadier than working it out with a pen.
  function quad(a, b, c, d, want) {
    const pa = posOf(a);
    const ab = posOf(b).sub(pa);
    const ac = posOf(c).sub(pa);
    const n = ab.cross(ac);
    if (n.dot(want) >= 0) index.push(a, b, c, a, c, d);
    else index.push(a, c, b, a, d, c);
  }

  // A cut leaves a wedge missing, so flat faces close the solid: each runs along
  // the path from the centre of the profile out to one end of the arc — or, on a
  // hollow prim, from the inside wall's end out to the outside wall's, which is
  // the wall itself seen edge on. They face into the gap, which is the direction
  // the missing material was in.
  function cutWalls(contour, innerC) {
    if (contour.closed || !contour.centre || contour.pts.length < 2) return;
    const pts = contour.pts;
    const centre = contour.centre;
    const n = pts.length;
    const innerPts = innerC && innerC.pts.length === n ? innerC.pts : null;
    const from = (i) => (innerPts ? innerPts[i] : centre);
    const away = (a, b) => new THREE.Vector2(b[0] - a[0], b[1] - a[1]).normalize();
    const ends = [
      { p: pts[0], q: from(0), want: away(pts[0], pts[1]).negate() },
      { p: pts[n - 1], q: from(n - 1), want: away(pts[n - 2], pts[n - 1]) },
    ];
    const last = closedPath ? count : count - 1;
    for (const end of ends) {
      for (let r = 0; r < last; r++) {
        const r0 = rings[(r + count) % count];
        const r1 = rings[(r + 1) % count];
        const want = r0.U.clone().multiplyScalar(end.want.x).addScaledVector(r0.V, end.want.y);
        quad(
          vertex(r0, end.q[0], end.q[1]),
          vertex(r0, end.p[0], end.p[1]),
          vertex(r1, end.p[0], end.p[1]),
          vertex(r1, end.q[0], end.q[1]),
          want
        );
      }
    }
  }

  // The rim of a hollow prim, joining the outside wall to the inside one. A cut
  // profile stops instead of wrapping round, and the cut's own faces close it.
  function rim(outerC, innerC, ring, up) {
    const n = outerC.pts.length;
    const edges = outerC.closed ? n : n - 1;
    for (let i = 0; i < edges; i++) {
      const j = (i + 1) % n;
      const o0 = vertex(ring, outerC.pts[i][0], outerC.pts[i][1]);
      const o1 = vertex(ring, outerC.pts[j][0], outerC.pts[j][1]);
      const i0 = vertex(ring, innerC.pts[i][0], innerC.pts[i][1]);
      const i1 = vertex(ring, innerC.pts[j][0], innerC.pts[j][1]);
      if (up) index.push(o0, o1, i1, o0, i1, i0);
      else index.push(o0, i0, i1, o0, i1, o1);
    }
  }

  const faces = outer.faces;

  // The sides, one texture face per contour edge — four for a box, three for a
  // prism, and a single wraparound face for anything round. The edges are dealt
  // out over the faces so that every edge is swept exactly once: a cut contour
  // has more points than the shape has faces, and an edge swept twice would show
  // up as a doubled surface.
  const edgeCount = outer.pts.length;
  // A closed contour sweeps its last edge back round to its first; a cut one
  // stops, because that gap is the cut's own two walls, not another side.
  const swept = outer.closed ? edgeCount : edgeCount - 1;
  for (let e = 0; e < faces; e++) {
    const from = Math.floor((e * swept) / faces);
    const to = Math.floor(((e + 1) * swept) / faces);
    if (to <= from) continue;
    run(e, () => {
      for (let i = from; i < to; i++) band(outer, i, outer.closed ? (i + 1) % edgeCount : i + 1, false);
    });
  }
  run(faces + 3, () => cutWalls(outer, inner));

  if (inner) {
    run(faces + 2, () => {
      const n = inner.pts.length;
      const edges = inner.closed ? n : n - 1;
      for (let i = 0; i < edges; i++) band(inner, i, (i + 1) % n, true);
    });
  }

  if (!circular) {
    const top = rings[rings.length - 1];
    const bottom = rings[0];
    if (inner) {
      run(faces, () => rim(outer, inner, top, true));
      run(faces + 1, () => rim(outer, inner, bottom, false));
    } else {
      addCap(top, outer, true, faces);
      addCap(bottom, outer, false, faces + 1);
    }
  }

  // A whole shell should face outwards. The sweep's winding depends on which way
  // the profile runs, so the mesh is checked once against the volume it encloses
  // rather than every profile having to be reasoned about by hand.
  let volume = 0;
  for (let i = 0; i < index.length; i += 3) {
    const a = index[i] * 3;
    const b = index[i + 1] * 3;
    const c = index[i + 2] * 3;
    const ax = position[a];
    const ay = position[a + 1];
    const az = position[a + 2];
    const bx = position[b];
    const by = position[b + 1];
    const bz = position[b + 2];
    const cx = position[c];
    const cy = position[c + 1];
    const cz = position[c + 2];
    volume += ax * (by * cz - bz * cy) - ay * (bx * cz - bz * cx) + az * (bx * cy - by * cx);
  }
  if (volume < 0) {
    for (let i = 0; i < index.length; i += 3) {
      const swap = index[i + 1];
      index[i + 1] = index[i + 2];
      index[i + 2] = swap;
    }
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
  geometry.setIndex(index);
  for (const g of groups) geometry.addGroup(g.start, g.count, g.face);
  geometry.computeVertexNormals();

  // Where a profile collapses to a point — the poles of a sphere, the apex of a
  // fully tapered prim — the triangle there has no area and its normal comes out
  // as nothing. Those vertices are given the straight-up normal instead of a zero
  // one, which would otherwise shade black and break anything that normalises it.
  const normals = geometry.getAttribute('normal');
  for (let i = 0; i < normals.count; i++) {
    if (!Number.isFinite(normals.getX(i)) || Math.hypot(normals.getX(i), normals.getY(i), normals.getZ(i)) < 1e-6) {
      // Straight up is the prim's own z, as everything else here is.
      normals.setXYZ(i, 0, 0, 1);
    }
  }
  normals.needsUpdate = true;

  geometry.computeBoundingBox();

  // Texture coordinates, one tile across each face. Prims are generated rather
  // than authored, so their geometry carries no UVs; each vertex is measured
  // along the two axes its normal is least aligned with, which gives a box four
  // whole faces and wraps a cylinder round its own width. The material's
  // `tiling` is what repeats a map inside that face.
  const box = geometry.boundingBox;
  const span = {
    x: Math.max(1e-6, box.max.x - box.min.x),
    y: Math.max(1e-6, box.max.y - box.min.y),
    z: Math.max(1e-6, box.max.z - box.min.z),
  };
  const uvs = new Float32Array(normals.count * 2);
  for (let i = 0; i < normals.count; i++) {
    const ax = Math.abs(normals.getX(i));
    const ay = Math.abs(normals.getY(i));
    const az = Math.abs(normals.getZ(i));
    const px = position[i * 3];
    const py = position[i * 3 + 1];
    const pz = position[i * 3 + 2];
    let u;
    let v;
    if (az >= ax && az >= ay) {
      u = (px - box.min.x) / span.x;
      v = (py - box.min.y) / span.y;
    } else if (ax >= ay) {
      u = (py - box.min.y) / span.y;
      v = (pz - box.min.z) / span.z;
    } else {
      u = (px - box.min.x) / span.x;
      v = (pz - box.min.z) / span.z;
    }
    uvs[i * 2] = u;
    uvs[i * 2 + 1] = v;
  }
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));

  geometry.computeBoundingSphere();
  return geometry;
}

// ---------------------------------------------------------------------------
// What the property panel offers for each shape, in the order it reads.
// A control is [parameter, label, min, max, step] and the panel draws all of
// them for the selected prim's own shape.
// ---------------------------------------------------------------------------

const CUT = [
  ['pathCutBegin', 'Cut start', 0, 0.95, 0.01],
  ['pathCutEnd', 'Cut end', 0.05, 1, 0.01],
];

const SLICE = [
  ['profileCutBegin', 'Slice start', 0, 0.95, 0.01],
  ['profileCutEnd', 'Slice end', 0.05, 1, 0.01],
];

const TWIST = [
  ['twist', 'Twist', -360, 360, 5],
  ['twistBegin', 'Twist from', 0, 0.9, 0.05],
];

const TAPER = [
  ['taperX', 'Taper across', -1, 1, 0.05],
  ['taperY', 'Taper depth', -1, 1, 0.05],
  ['shearX', 'Shear across', -0.5, 0.5, 0.05],
  ['shearY', 'Shear depth', -0.5, 0.5, 0.05],
];

const DIMPLE = [
  ['dimpleBegin', 'Dimple bottom', -1, 1, 0.05],
  ['dimpleEnd', 'Dimple top', -1, 1, 0.05],
];

const RING = [
  ['hole', 'Hole size', 0, 0.95, 0.05],
  ['radiusOffset', 'Radius offset', -0.9, 0.9, 0.05],
  ['revolutions', 'Revolutions', 1, 4, 1],
];

export function shapeControls(type) {
  const circular = isCircular(type);
  const controls = [...CUT];
  // Hollow is a wall thickness on a swept profile; a ring has no profile ends to
  // hollow, and a sphere is a surface rather than a solid.
  if (!circular) controls.push(['hollow', 'Hollow', 0, 0.95, 0.05]);
  controls.push(...SLICE, ...TWIST);
  if (!circular) controls.push(...TAPER, ...DIMPLE, ['skew', 'Skew', -1, 1, 0.05]);
  if (type === 'torus' || type === 'tube' || type === 'ring') controls.push(...RING);
  return controls;
}
