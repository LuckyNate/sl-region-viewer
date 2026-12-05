// ---------------------------------------------------------------------------
// The building rules.
//
// A simulator enforces a few limits on what can be built, and a viewer that lets
// you build past them is lying about what the region would accept. They are
// small enough to state exactly, and they are all about the same three things:
// how big a prim can be, how many prims one linkset can hold, and how far apart
// those prims may be.
//
//   prim dimensions     0.01 m to 64 m on each axis
//   a linkset           256 prims at most
//   linking distance    every prim centre inside one sphere 64 m across
//
// The size limit was 10 m an axis until 2011, and the linking distance was 54 m
// until June 2023; these are the numbers Second Life uses now. The link rule is
// written as LINKABLE = D < 64 AND N <= 256, where D is the diameter of the
// smallest sphere that holds every centre — which is why a wide flat group can
// link and a long thin one the same length cannot.
//
// Nothing here imports anything: the rules are arithmetic on points, so the
// editor, the model and a console can all ask the same question and get the same
// answer.
// ---------------------------------------------------------------------------

export const MIN_SIZE = 0.01;
export const MAX_SIZE = 64;
export const MAX_LINKSET = 256;
export const LINK_SPAN = 64;

const EPS = 1e-9;

// A size is clamped rather than refused: a slider dragged past the limit should
// stop at it, not snap back to where it was, and a number typed into the panel
// should land on the biggest thing the region would allow.
export function clampSize(value) {
  const n = Number(value);
  if (!Number.isFinite(n)) return MIN_SIZE;
  return n < MIN_SIZE ? MIN_SIZE : n > MAX_SIZE ? MAX_SIZE : n;
}

export function clampDimensions(size) {
  return { x: clampSize(size?.x), y: clampSize(size?.y), z: clampSize(size?.z) };
}

const sub = (a, b) => ({ x: a.x - b.x, y: a.y - b.y, z: a.z - b.z });
const dot = (a, b) => a.x * b.x + a.y * b.y + a.z * b.z;
const len2 = (a) => dot(a, a);
const dist2 = (a, b) => len2(sub(a, b));

function inside(p, sphere) {
  return dist2(p, sphere.c) <= sphere.r * sphere.r + 1e-6;
}

function through2(a, b) {
  const c = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, z: (a.z + b.z) / 2 };
  return { c, r: Math.sqrt(dist2(a, b)) / 2 };
}

function widestPair(points) {
  let best = through2(points[0], points[1] ?? points[0]);
  for (let i = 0; i < points.length; i++) {
    for (let j = i + 1; j < points.length; j++) {
      const s = through2(points[i], points[j]);
      if (s.r > best.r) best = s;
    }
  }
  return best;
}

// The circle through three points, in the plane they span. Three that lie on a
// line have no such circle; the widest pair is what holds them.
function through3(a, b, c) {
  const u = sub(b, a);
  const v = sub(c, a);
  const uu = dot(u, u);
  const vv = dot(v, v);
  const uv = dot(u, v);
  const det = uu * vv - uv * uv;
  if (det < 1e-12) return widestPair([a, b, c]);
  const alpha = (vv * (uu - uv)) / (2 * det);
  const beta = (uu * (vv - uv)) / (2 * det);
  const offset = { x: alpha * u.x + beta * v.x, y: alpha * u.y + beta * v.y, z: alpha * u.z + beta * v.z };
  return { c: { x: a.x + offset.x, y: a.y + offset.y, z: a.z + offset.z }, r: Math.sqrt(len2(offset)) };
}

// The sphere through four points, by Cramer's rule on the three planes halfway
// between them. Four in one plane have no such sphere.
function through4(a, b, c, d) {
  const r1 = sub(b, a);
  const r2 = sub(c, a);
  const r3 = sub(d, a);
  const m = [
    [2 * r1.x, 2 * r1.y, 2 * r1.z],
    [2 * r2.x, 2 * r2.y, 2 * r2.z],
    [2 * r3.x, 2 * r3.y, 2 * r3.z],
  ];
  const rhs = [len2(r1), len2(r2), len2(r3)];
  const det = (q) =>
    q[0][0] * (q[1][1] * q[2][2] - q[1][2] * q[2][1]) -
    q[0][1] * (q[1][0] * q[2][2] - q[1][2] * q[2][0]) +
    q[0][2] * (q[1][0] * q[2][1] - q[1][1] * q[2][0]);
  const detM = det(m);
  if (Math.abs(detM) < 1e-12) return null;
  const swap = (col) => m.map((row, i) => row.map((v, j) => (j === col ? rhs[i] : v)));
  const x = det(swap(0)) / detM;
  const y = det(swap(1)) / detM;
  const z = det(swap(2)) / detM;
  const offset = { x, y, z };
  return { c: { x: a.x + x, y: a.y + y, z: a.z + z }, r: Math.sqrt(len2(offset)) };
}

function bestThree(pts, spare) {
  // Coplanar or worse: the smallest sphere through three of them that still
  // holds the fourth is the one.
  let best = null;
  for (let i = 0; i < 4; i++) {
    const three = pts.filter((_, j) => j !== i);
    const cand = through3(three[0], three[1], three[2]);
    if (inside(pts[i], cand) && (!best || cand.r < best.r)) best = cand;
  }
  return best || widestPair(pts);
}

// The sphere through what the search has decided must be on the boundary. Two
// points fix it, three fix it, four fix it; four that lie flat have no sphere of
// their own, so the smallest one through any three that still holds the fourth
// is the answer.
function boundarySphere(boundary) {
  if (boundary.length === 1) return { c: { ...boundary[0] }, r: 0 };
  if (boundary.length === 2) return through2(boundary[0], boundary[1]);
  if (boundary.length === 3) return through3(boundary[0], boundary[1], boundary[2]);
  return through4(...boundary) || bestThree(boundary);
}

// A sphere round the centroid that certainly holds everything, for the rare case
// where the search below runs long: bigger than the smallest sphere, never
// smaller, so a linkset may be refused a little early but never allowed too far.
function cover(points) {
  const c = { x: 0, y: 0, z: 0 };
  for (const p of points) {
    c.x += p.x / points.length;
    c.y += p.y / points.length;
    c.z += p.z / points.length;
  }
  let r = 0;
  for (const p of points) r = Math.max(r, Math.sqrt(dist2(p, c)));
  return { c, r };
}

// Welzl's algorithm: the sphere of the first n points either holds the newest
// one or the answer passes through it, and then the same question is asked of
// the points before it with that one pinned to the boundary. A sphere needs at
// most four boundary points, so the question runs out quickly.
//
// The points are shuffled first because the algorithm is fast for a random order
// and slow for a sorted one; the shuffle is seeded so the same linkset always
// measures the same. Four prims in an odd arrangement are the only case that can
// wander, and that gives up into `cover` above rather than stalling a phone.
function enclose(points) {
  if (points.length === 1) return { c: { ...points[0] }, r: 0 };
  const pts = points.slice();
  let seed = 0x2f6e2b1;
  for (let i = pts.length - 1; i > 0; i--) {
    seed = (seed * 1664525 + 1013904223) % 4294967296;
    const j = seed % (i + 1);
    [pts[i], pts[j]] = [pts[j], pts[i]];
  }

  let calls = 0;
  // `null` is the sphere of no points at all: nothing is inside it, so the
  // first point always goes on the boundary.
  const solve = (n, boundary) => {
    if (++calls > 20000) return cover(points);
    if (n === 0) return boundary.length ? boundarySphere(boundary) : null;
    if (boundary.length === 4) return boundarySphere(boundary);
    const sphere = solve(n - 1, boundary);
    if (sphere && inside(pts[n - 1], sphere)) return sphere;
    return solve(n - 1, [...boundary, pts[n - 1]]);
  };
  return solve(pts.length, []);
}

// How wide a linkset is, in metres: the diameter of the smallest sphere round
// its prim centres. One prim is no width at all, and a pair is exactly the
// distance between them.
export function linkSpan(records) {
  const points = (records || []).map((o) => o.pos).filter(Boolean);
  if (points.length < 2) return 0;
  return enclose(points).r * 2;
}

// What stops these prims being linked, or null if nothing does. The message is
// what the viewer says: the limit and what was measured, so the next attempt can
// be a shorter one rather than a guess.
export function linkRefusal(records) {
  const n = (records || []).length;
  if (n > MAX_LINKSET) return `a linkset holds at most ${MAX_LINKSET} prims — that is ${n}`;
  const span = linkSpan(records);
  if (span >= LINK_SPAN - 1e-6) {
    return `too far apart to link — ${span.toFixed(1)} m across, ${LINK_SPAN} m at most`;
  }
  return null;
}
