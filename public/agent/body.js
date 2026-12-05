import * as THREE from '/vendor/three.module.js';

// ---------------------------------------------------------------------------
// The skin over the bones.
//
// The skeleton in avatar.js is a hierarchy of joints at Second Life's
// proportions. A mesh is what those joints are for: a surface whose vertices
// carry, each one, up to four bones and how much of each moves it. Turn a hip
// and every vertex with any of that bone on it swings; the skin at the knee is
// part hip and part shin, so the bend is a bend rather than a crease.
//
// There is no avatar asset here and nothing to download: the surface is
// generated once, in the rest pose, out of the same joint table the bones were
// made from. Limbs are tubes down a chain of joints, the head and the hands are
// ellipsoids, the feet boxes, and the colour of each vertex is what that part of
// the body wears — a shirt across the chest and over the shoulders, shorts on
// the hips, shoes on the feet. One material, one mesh, no textures.
//
// A tube does not only run joint to joint: it can be given a shape between two
// joints as well, which is how the shoulders get to be wider than the neck and
// the hips round off at the crotch. A shape names the bone that carries it and
// nothing else, so a body can be built out of as many rings as it takes.
//
// three.js does the deforming on the GPU from the weights, so a frame costs the
// same as drawing any other mesh: the numbers below are paid once, at startup.
//
// Every tube is built in Second Life axes (z up, +y forward), because that is
// what the joint table is written in and the group the bones hang off carries
// the turn into three's frame. Nothing here turns anything.
// ---------------------------------------------------------------------------

const UP = new THREE.Vector3(0, 0, 1);
const FORWARD = new THREE.Vector3(0, 1, 0);

// Points round a limb, and rings per span. A ring every fifth of a bone is
// enough for a joint to bend through a right angle without going polygonal.
const RADIAL = 14;
const RINGS = 5;

// The share of a span, at its far end, over which the skin eases into the next
// bone. Most of a bone moves with that bone; the last half of it hands over,
// which is what puts the bend of an elbow where the joint is.
const BLEND = 0.55;

// A vertex carries four bones at most: three.js's skinning is four per vertex.
const INFLUENCES = 4;

// What the body is wearing. Colours are per vertex, so one material draws the lot.
const SKIN = new THREE.Color('#c4997a');
const SHIRT = new THREE.Color('#47627e');
const SHORTS = new THREE.Color('#38424e');
const SHOE = new THREE.Color('#2f2b28');
const EYE = new THREE.Color('#231d1a');

function smoothstep(t) {
  return t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t);
}

// Where every joint sits with nothing posed, in metres above the ground: the
// bones carry only their offset from a parent, so the offsets are added up the
// chain once and the rest of the module reads positions rather than offsets.
function restPositions(bones) {
  const rest = {};
  for (const bone of bones) {
    const at = new THREE.Vector3().copy(bone.position);
    let parent = bone.parent;
    while (parent && rest[parent.name]) {
      at.add(parent.position);
      parent = parent.parent;
    }
    rest[bone.name] = at;
  }
  return rest;
}

// The two axes of a ring, across a limb running along dir. u is the side of the
// body and v the front of it, so a cross-section can be wider than it is deep —
// a chest rather than a pipe. u cross v is dir, which is what keeps every tube's
// faces pointing outwards however the limb happens to hang.
function frameOf(dir) {
  const u = new THREE.Vector3().crossVectors(dir, FORWARD);
  if (u.lengthSq() < 1e-8) u.crossVectors(dir, UP);
  u.normalize();
  const v = new THREE.Vector3().crossVectors(dir, u).normalize();
  return [u, v];
}

export function createBody({ bones }) {
  const rest = restPositions(bones);
  const at = new Map(bones.map((bone, i) => [bone.name, i]));

  const positions = [];
  const colors = [];
  const faces = [];
  const skinIndex = [];
  const skinWeight = [];

  // One vertex: where it is, what colour it is, and which bones own it. Weights
  // are sorted and cut to four here rather than where they are worked out, so a
  // part can hand over however many bones it likes.
  function vertex(point, weights, tint) {
    positions.push(point.x, point.y, point.z);
    colors.push(tint.r, tint.g, tint.b);

    const list = weights.filter(([, w]) => w > 1e-4).sort((a, b) => b[1] - a[1]).slice(0, INFLUENCES);
    let total = 0;
    for (const [, w] of list) total += w;
    if (total <= 0) {
      list.length = 0;
      list.push([bones[0].name, 1]);
      total = 1;
    }
    for (let i = 0; i < INFLUENCES; i++) {
      const pair = list[i];
      skinIndex.push(pair ? at.get(pair[0]) : 0);
      skinWeight.push(pair ? pair[1] / total : 0);
    }
    return positions.length / 3 - 1;
  }

  // Two rings of a tube, joined round, wound so the surface faces outwards.
  function stitch(near, far) {
    for (let i = 0; i < near.length; i++) {
      const j = (i + 1) % near.length;
      faces.push(near[i], near[j], far[i], near[j], far[j], far[i]);
    }
  }

  function ring(centre, u, v, side, depth, tint, weights) {
    const made = [];
    for (let i = 0; i < RADIAL; i++) {
      const turn = (i / RADIAL) * Math.PI * 2;
      const point = centre
        .clone()
        .addScaledVector(u, Math.cos(turn) * side)
        .addScaledVector(v, Math.sin(turn) * depth);
      made.push(vertex(point, weights, tint));
    }
    return made;
  }

  // A cross-section of a tube: where it is, which bone carries it, how wide it is
  // across the body and deep front to back, and what colour it is there.
  const joint = (name, side, depth, tint) => ({ at: rest[name], bone: name, side, depth, tint });
  const mark = (point, bone, side, depth, tint) => ({ at: point, bone, side, depth, tint });
  const shape = (z, bone, side, depth, tint) => mark(new THREE.Vector3(0, 0, z), bone, side, depth, tint);

  // A tube down a chain of cross-sections: one ring every fifth of a span, its
  // radius and its colour eased from one to the next, and its weights easing from
  // the bone it starts at into the bone it ends at. The ring at the far end
  // belongs wholly to that bone, so the next tube down a chain starts from the
  // ring the last one ended on.
  function tube(chain, { cap = false } = {}) {
    let previous = null;
    let first = null;

    for (let s = 0; s < chain.length - 1; s++) {
      const from = chain[s];
      const to = chain[s + 1];
      const [u, v] = frameOf(to.at.clone().sub(from.at).normalize());

      for (let k = 0; k < RINGS; k++) {
        const t = k / RINGS;
        const ease = smoothstep((t - (1 - BLEND)) / BLEND);
        const made = ring(
          from.at.clone().lerp(to.at, t),
          u,
          v,
          from.side + (to.side - from.side) * t,
          from.depth + (to.depth - from.depth) * t,
          from.tint.clone().lerp(to.tint, t),
          [[from.bone, 1 - ease], [to.bone, ease]]
        );
        if (!first) first = made;
        if (previous) stitch(previous, made);
        previous = made;
      }
    }

    const end = chain[chain.length - 1];
    const before = chain[chain.length - 2];
    const [u, v] = frameOf(end.at.clone().sub(before.at).normalize());
    const last = ring(end.at, u, v, end.side, end.depth, end.tint, [[end.bone, 1]]);
    stitch(previous, last);

    // The near end is closed where nothing continues it — the crotch under the
    // hips — rather than left as a hole a raised camera could look into.
    if (cap) {
      const down = chain[0].at.clone().sub(chain[1].at).normalize();
      const centre = vertex(chain[0].at.clone().addScaledVector(down, 0.015), [[chain[0].bone, 1]], chain[0].tint);
      for (let i = 0; i < first.length; i++) faces.push(first[i], centre, first[(i + 1) % first.length]);
    }
  }

  // Anything rigid on one bone — a head, a hand, a foot — takes its shape from
  // three's own geometry and is moved into place once. A box keeps its own
  // corners, because its faces do not share vertices.
  function rigid(shapeGeometry, { position, scale, tint, bone }) {
    const base = positions.length / 3;
    const points = shapeGeometry.attributes.position;
    for (let i = 0; i < points.count; i++) {
      const point = new THREE.Vector3(points.getX(i), points.getY(i), points.getZ(i));
      if (scale) point.multiply(scale);
      vertex(point.add(position), [[bone, 1]], tint);
    }
    const index = shapeGeometry.index;
    for (let i = 0; i < index.count; i++) faces.push(base + index.getX(i));
    shapeGeometry.dispose();
  }

  // --- the body ------------------------------------------------------------

  // The crotch, up over the hips and the waist, the ribs and the chest, out to
  // the shoulders and in to the neck: shorts over the hips, shirt over the ribs
  // and the shoulders, skin from the collar up. The chest is wider than it is
  // deep, the waist narrower than both, and the shoulders are held out to where
  // the arms hang off them — most of what makes a tube read as a person.
  tube(
    [
      shape(0.845, 'pelvis', 0.055, 0.05, SHORTS),
      shape(0.885, 'pelvis', 0.108, 0.088, SHORTS),
      joint('pelvis', 0.15, 0.105, SHORTS),
      joint('torso', 0.138, 0.098, SHORTS),
      shape(1.13, 'torso', 0.14, 0.1, SHORTS),
      shape(1.19, 'torso', 0.148, 0.102, SHIRT),
      joint('chest', 0.172, 0.112, SHIRT),
      shape(1.395, 'chest', 0.178, 0.108, SHIRT),
      shape(1.445, 'chest', 0.125, 0.088, SHIRT),
      joint('neck', 0.055, 0.052, SKIN),
      joint('head', 0.07, 0.07, SKIN),
    ],
    { cap: true }
  );

  for (const side of ['Left', 'Right']) {
    // A point a fraction of the way down a bone, for a hem that is not at a joint.
    const along = (from, to, t) => rest[from].clone().lerp(rest[to], t);

    // Collar out to the shoulder, then down the arm, with the sleeve ending on
    // the upper arm the way a default avatar's shirt does.
    tube([
      joint(`collar${side}`, 0.04, 0.04, SHIRT),
      joint(`shoulder${side}`, 0.062, 0.058, SHIRT),
      mark(along(`shoulder${side}`, `elbow${side}`, 0.45), `shoulder${side}`, 0.054, 0.052, SHIRT),
      mark(along(`shoulder${side}`, `elbow${side}`, 0.6), `shoulder${side}`, 0.05, 0.048, SKIN),
      joint(`elbow${side}`, 0.045, 0.045, SKIN),
      joint(`wrist${side}`, 0.032, 0.034, SKIN),
      joint(`hand${side}`, 0.035, 0.03, SKIN),
    ]);

    // Hip down through the knee to the ankle. The top of the thigh is the bottom
    // of the shorts, so the hem is a line on the leg rather than the edge of the
    // hips: the two parts meet inside the cloth instead of on the skin.
    tube([
      joint(`hip${side}`, 0.098, 0.09, SHORTS),
      mark(along(`hip${side}`, `knee${side}`, 0.5), `hip${side}`, 0.079, 0.076, SHORTS),
      mark(along(`hip${side}`, `knee${side}`, 0.62), `hip${side}`, 0.076, 0.073, SKIN),
      joint(`knee${side}`, 0.062, 0.06, SKIN),
      joint(`ankle${side}`, 0.04, 0.04, SKIN),
    ]);

    const hand = rest[`hand${side}`];
    rigid(new THREE.SphereGeometry(1, 12, 9), {
      position: hand.clone().add(new THREE.Vector3(0, 0.008, -0.028)),
      scale: new THREE.Vector3(0.028, 0.042, 0.052),
      tint: SKIN,
      bone: `hand${side}`,
    });

    // A foot is flat on the ground and points the way the body faces: the bone is
    // at the ball of it, so the shoe runs back to the heel and on to the toe.
    const foot = rest[`foot${side}`];
    rigid(new THREE.BoxGeometry(1, 1, 1), {
      position: new THREE.Vector3(foot.x, 0.078, 0.048),
      scale: new THREE.Vector3(0.09, 0.26, 0.092),
      tint: SHOE,
      bone: `foot${side}`,
    });
  }

  // The head, a little taller than it is wide and set slightly forward on the
  // neck. The two eye bones are not drawn as bones any more: the eyes are two
  // dark dots put on the surface of the head where those bones point, which is
  // what tells the front of a symmetric figure from its back.
  const head = rest.head.clone().add(new THREE.Vector3(0, 0.005, 0.005));
  rigid(new THREE.SphereGeometry(1, 22, 16), {
    position: head,
    scale: new THREE.Vector3(0.104, 0.112, 0.122),
    tint: SKIN,
    bone: 'head',
  });
  for (const side of ['Left', 'Right']) {
    const look = rest[`eye${side}`].clone().sub(head).normalize().multiplyScalar(0.1);
    rigid(new THREE.SphereGeometry(1, 10, 8), {
      position: head.clone().add(look),
      scale: new THREE.Vector3(0.02, 0.02, 0.02),
      tint: EYE,
      bone: 'head',
    });
  }

  // --- the mesh ------------------------------------------------------------

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geometry.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(skinIndex, 4));
  geometry.setAttribute('skinWeight', new THREE.Float32BufferAttribute(skinWeight, 4));
  geometry.setIndex(faces);
  geometry.computeVertexNormals();
  geometry.computeBoundingSphere();

  const material = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.78, metalness: 0.02 });
  const mesh = new THREE.SkinnedMesh(geometry, material);
  mesh.name = 'skin';
  mesh.castShadow = true;
  // The bind pose is the whole of the bounding volume and a posed body is not, so
  // the mesh is never culled: there is one avatar and it must not vanish mid-bend.
  mesh.frustumCulled = false;

  return { mesh, skeleton: new THREE.Skeleton(bones) };
}
