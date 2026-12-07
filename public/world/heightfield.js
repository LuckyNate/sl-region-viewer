// ---------------------------------------------------------------------------
// The height of the world, at any point in it.
//
// One function, absolute metres, no normalisation pass anywhere: `heightAt(4189,
// -2003)` answers without a chunk, a file or a ring existing. That is the whole
// point — the terrain used to be one buffer sampled across a fixed 3 x 3 and
// then squeezed into a band, so the edges matched because they were the same
// numbers, and nothing outside that square had a height at all. A streamed world
// needs the opposite: the same numbers everywhere, computed on demand, and edges
// that agree because both sides evaluate the same coordinate.
//
// The shape is layered the way land is: a slow continental field deciding sea
// from shore, a medium field for hills, a ridged field for mountains where the
// continent says there is land, and a terrace where a slow mask says plateau. A
// domain warp moves the sampling point before the hills and ridges are read, so
// the land bends instead of looking like graph paper.
//
// Nothing here reads the clock or `Math.random`. Same seed, same file, same
// numbers on every device, in the viewer and in the generator.
// ---------------------------------------------------------------------------

export const SEED = 0x5eed1a7;

// Water sits at 20 m everywhere; heights are absolute, so a chunk's numbers mean
// the same thing in every cell.
export const SEA_LEVEL = 20;

// The band a chunk is encoded in. One band for the whole world, because a
// per-chunk range would make a neighbour's numbers mean something else: 240 m of
// range over 16 bits is 3.7 mm a step, which is finer than anything that stands
// on it.
export const FLOOR = -60;
export const CEIL = 180;

// The prototype's spawn shelf: a flat place to land, blended into the terrain
// rather than cut out of it. Its height is the terrain's own height at the
// centre, so flattening the middle does not dig a pit there.
export const SPAWN_SHELF = { x: 128, y: 128, radius: 46 };

const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);

function hash2(ix, iy, seed) {
  let h = Math.imul(ix, 374761393) ^ Math.imul(iy, 668265263) ^ Math.imul(seed, 1274126177);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967295;
}

// Quintic, not the usual cubic: its second derivative is zero at the lattice, so
// a fbm built on it has no visible grid along the cell boundaries.
const smoother = (t) => t * t * t * (t * (t * 6 - 15) + 10);
const smoothstep = (edge0, edge1, v) => {
  const t = clamp((v - edge0) / (edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
};

export function valueNoise(x, y, seed) {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const fx = smoother(x - ix);
  const fy = smoother(y - iy);
  const a = hash2(ix, iy, seed);
  const b = hash2(ix + 1, iy, seed);
  const c = hash2(ix, iy + 1, seed);
  const d = hash2(ix + 1, iy + 1, seed);
  return (a * (1 - fx) + b * fx) * (1 - fy) + (c * (1 - fx) + d * fx) * fy;
}

export function fbm(x, y, octaves, seed) {
  let sum = 0;
  let amp = 0.5;
  let norm = 0;
  let freq = 1;
  for (let o = 0; o < octaves; o++) {
    sum += amp * valueNoise(x * freq, y * freq, seed + o * 131);
    norm += amp;
    freq *= 2.03;
    amp *= 0.5;
  }
  return sum / norm;
}

// Ridged noise: the absolute distance from the middle, folded back, which makes
// sharp crests instead of round humps. Squared by the caller to sharpen further.
export function ridged(x, y, octaves, seed) {
  let sum = 0;
  let amp = 0.5;
  let norm = 0;
  let freq = 1;
  for (let o = 0; o < octaves; o++) {
    const n = 1 - Math.abs(valueNoise(x * freq, y * freq, seed + o * 197) * 2 - 1);
    sum += amp * n * n;
    norm += amp;
    freq *= 2.11;
    amp *= 0.5;
  }
  return sum / norm;
}

// Flat treads and steep risers, around a height that stays put: a mesa is not a
// hill with steps cut in it, it is a shelf that ends in a cliff.
function terrace(h, step) {
  const base = Math.floor(h / step) * step;
  const frac = (h - base) / step;
  const riser = smoothstep(0.62, 0.92, frac);
  return base + step * (0.62 * riser + 0.38 * frac);
}

// The ground before the spawn shelf is blended in.
function base(x, y, seed) {
  // Domain warp: where the hills and ridges are read from, not where the point
  // is. Slow and smooth, so the warp itself never creates a seam.
  const warpX = fbm(x / 900, y / 900, 3, seed + 7) - 0.5;
  const warpY = fbm(x / 900 + 31.7, y / 900 - 12.3, 3, seed + 13) - 0.5;

  // Continent: an island around the origin, a kilometre or so across, because a
  // world you start in should have land under you and a coast you can reach. The
  // noise decides where the coast actually falls; the radial term only says the
  // middle is inland and the outside is sea. Past it the noise takes over again,
  // so the sea has islands in it.
  const homeland = 1 - smoothstep(300, 1000, Math.hypot(x, y));
  const continent = 0.45 * homeland + 0.55 * fbm(x / 3200, y / 3200, 4, seed + 101);
  const land = smoothstep(0.46, 0.6, continent);

  // Base elevation crosses the waterline with the continent, which is what makes
  // beaches: no separate shoreline is drawn anywhere.
  let h = SEA_LEVEL + (continent - 0.5) * 150;

  // Hills, on land only, and pushed around by the warp.
  h += land * (fbm(x / 300 + warpX * 2.6, y / 300 + warpY * 2.6, 5, seed + 211) - 0.5) * 11;

  // Mountains: ridged, gated by how far inland the point is, and by a slower
  // mask so a range is somewhere rather than everywhere.
  const range = smoothstep(0.5, 0.82, fbm(x / 1100 + 71, y / 1100 - 33, 3, seed + 307));
  const ridge = ridged(x / 520 + warpX * 5, y / 520 + warpY * 5, 5, seed + 401);
  h += land * range * ridge * ridge * 105;

  // Plateaus, where a slow mask says so.
  const mesa = smoothstep(0.58, 0.8, fbm(x / 1400 - 19, y / 1400 + 51, 3, seed + 503));
  h += (terrace(h, 11) - h) * mesa * 0.8;

  return h;
}

// The shelf's own height, rounded so the region file and the viewer agree on the
// number exactly. Asked once per seed and remembered.
const shelfHeights = new Map();
export function spawnHeight(seed = SEED) {
  if (!shelfHeights.has(seed)) {
    shelfHeights.set(seed, Math.round(base(SPAWN_SHELF.x, SPAWN_SHELF.y, seed) * 10) / 10);
  }
  return shelfHeights.get(seed);
}

export function heightAt(x, y, seed = SEED) {
  const h = base(x, y, seed);

  // The spawn shelf last, so nothing above can undo it: flat at the height the
  // ground already had in the middle, blended out over its radius.
  const d = Math.hypot(x - SPAWN_SHELF.x, y - SPAWN_SHELF.y);
  const shelf = 1 - smoothstep(0, SPAWN_SHELF.radius, d);
  const blended = h * (1 - shelf) + spawnHeight(seed) * shelf;

  return clamp(blended, FLOOR + 0.5, CEIL - 0.5);
}
