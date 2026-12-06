// Generates the prototype region and the ring of stand-ins around it.
//
// Everything is authored in Second Life coordinates: metres, Z up, x east,
// y north, and the region origin at a CORNER (not the centre). A region is
// 256 x 256 m, terrain is a 1 m heightfield of 16-bit samples.
//
// The noise is sampled in GLOBAL grid space and the whole ring is normalised
// against one set of bounds, so neighbouring regions meet on the shared edge
// with no seam and the same water level. The eight around the parent are
// stand-ins: real terrain, so the world does not end at the region border and a
// crossing has somewhere to go, but nothing else in them.

import fsp from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

export const GRID = { x: 0, y: 0 };
export const REGION_SIZE = 256;
export const WATER_HEIGHT = 20;
export const SPAWN_HEIGHT = 22.6;

export const REGIONS_ROOT = path.join(ROOT, 'regions');

// The parent region's folder: the one the host serves, journals into and keeps
// the objects file in. Named here because the layout of `regions/` is this
// file's business and nothing else should be spelling it out.
export const REGION_DIR = path.join(REGIONS_ROOT, `${GRID.x}-${GRID.y}`);

// The parent first, then the eight that touch it. Nothing beyond one ring: the
// viewer draws these and the fog hides whatever is past them.
export const RING = [
  [0, 0],
  [-1, 0],
  [1, 0],
  [0, -1],
  [0, 1],
  [-1, -1],
  [-1, 1],
  [1, -1],
  [1, 1],
];

const RING_MIN = -1;
const RING_MAX = 1;
const SAMPLES = REGION_SIZE + 1; // 257 x 257 samples, 1 m apart
const SPACING = 1;
// The whole ring sampled as one field, so the edges are the same numbers.
const BIG = (RING_MAX - RING_MIN + 1) * REGION_SIZE + 1;
const NOISE_SEED = 0x9e3779b1;

// Height band the region is normalised into. Water sits at 20, so roughly the
// lowest quarter of the ring ends up submerged.
const BAND_MIN = 12;
const BAND_MAX = 40;

function hash2(ix, iy, seed) {
  let h = Math.imul(ix, 374761393) ^ Math.imul(iy, 668265263) ^ Math.imul(seed, 1274126177);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967295;
}

const smooth = (t) => t * t * (3 - 2 * t);

function valueNoise(x, y, seed) {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const fx = smooth(x - ix);
  const fy = smooth(y - iy);
  const a = hash2(ix, iy, seed);
  const b = hash2(ix + 1, iy, seed);
  const c = hash2(ix, iy + 1, seed);
  const d = hash2(ix + 1, iy + 1, seed);
  return (a * (1 - fx) + b * fx) * (1 - fy) + (c * (1 - fx) + d * fx) * fy;
}

function fbm(x, y, octaves = 4) {
  let sum = 0;
  let amp = 0.5;
  let freq = 1;
  for (let o = 0; o < octaves; o++) {
    sum += amp * valueNoise(x * freq, y * freq, NOISE_SEED + o * 131);
    freq *= 2;
    amp *= 0.5;
  }
  return sum;
}

// Raw (unnormalised) terrain shape at a global grid position, in metres.
function rawHeight(gx, gy) {
  const hills = fbm(gx / 110, gy / 110);
  const detail = fbm(gx / 34 + 100, gy / 34 - 40);
  return hills * 0.78 + detail * 0.22;
}

async function writeIfMissing(file, data) {
  try {
    await fsp.writeFile(file, data, { flag: 'wx' });
  } catch (err) {
    if (err.code !== 'EEXIST') throw err;
  }
}

function regionDir(gx, gy) {
  return path.join(REGIONS_ROOT, `${gx}-${gy}`);
}

function regionMeta(gx, gy, min, max) {
  const parent = gx === GRID.x && gy === GRID.y;
  return {
    format: 1,
    name: parent ? 'Prototype Region' : `Stand-in ${gx}-${gy}`,
    standIn: !parent,
    handle: { gridX: gx, gridY: gy },
    size: REGION_SIZE,
    waterHeight: WATER_HEIGHT,
    spawn: parent ? { x: REGION_SIZE / 2, y: REGION_SIZE / 2, z: SPAWN_HEIGHT } : null,
    environment: {
      sunAzimuth: 225,
      sunElevation: 38,
      skyTop: '#4b7fa8',
      skyHorizon: '#cfe0e8',
    },
    terrain: {
      file: 'terrain.raw',
      width: SAMPLES,
      height: SAMPLES,
      sampleSpacing: SPACING,
      encoding: 'uint16le',
      minHeight: min,
      maxHeight: max,
    },
  };
}

export async function ensureRing({ force = false } = {}) {
  const parentMeta = path.join(regionDir(GRID.x, GRID.y), 'region.json');
  const exists = await fsp
    .access(parentMeta)
    .then(() => true)
    .catch(() => false);
  if (exists && !force) return REGIONS_ROOT;

  // 1. Sample the whole ring once, in global grid space.
  const field = new Float64Array(BIG * BIG);
  let rawMin = Infinity;
  let rawMax = -Infinity;
  for (let j = 0; j < BIG; j++) {
    for (let i = 0; i < BIG; i++) {
      const gx = RING_MIN * REGION_SIZE + i * SPACING;
      const gy = RING_MIN * REGION_SIZE + j * SPACING;
      const v = rawHeight(gx, gy);
      field[j * BIG + i] = v;
      if (v < rawMin) rawMin = v;
      if (v > rawMax) rawMax = v;
    }
  }

  // 2. Normalise into the height band. The parent keeps a flat spawn shelf in
  //    its middle; the stand-ins are left as they come out of the noise.
  const span = Math.max(1e-6, rawMax - rawMin);
  const parentFrom = (GRID.x - RING_MIN) * REGION_SIZE;
  const parentTo = parentFrom + REGION_SIZE;
  const parentCentre = parentFrom + REGION_SIZE / 2;
  const heightsM = new Float64Array(field.length);
  let min = Infinity;
  let max = -Infinity;
  for (let j = 0; j < BIG; j++) {
    for (let i = 0; i < BIG; i++) {
      const k = j * BIG + i;
      let h = BAND_MIN + ((field[k] - rawMin) / span) * (BAND_MAX - BAND_MIN);
      const insideParent = i >= parentFrom && i <= parentTo && j >= parentFrom && j <= parentTo;
      if (insideParent) {
        const d = Math.hypot(i - parentCentre, j - parentCentre);
        const shelf = 1 - smooth(Math.min(1, d / 26));
        h = h * (1 - shelf) + SPAWN_HEIGHT * shelf;
      }
      heightsM[k] = h;
      if (h < min) min = h;
      if (h > max) max = h;
    }
  }

  // 3. One set of encode bounds for the ring, so the shared edges agree.
  min = Math.floor(min * 10) / 10;
  max = Math.ceil(max * 10) / 10;
  const outSpan = Math.max(0.1, max - min);

  for (const [gx, gy] of RING) {
    const dir = regionDir(gx, gy);
    await fsp.mkdir(dir, { recursive: true });

    // The region's own corner of the ring, corner to corner inclusive, so the
    // last column of one is the first column of the next.
    const fromX = (gx - RING_MIN) * REGION_SIZE;
    const fromY = (gy - RING_MIN) * REGION_SIZE;
    const raw = new Uint16Array(SAMPLES * SAMPLES);
    for (let j = 0; j < SAMPLES; j++) {
      for (let i = 0; i < SAMPLES; i++) {
        const h = heightsM[(fromY + j) * BIG + (fromX + i)];
        const v = Math.round(((h - min) / outSpan) * 65535);
        raw[j * SAMPLES + i] = Math.max(0, Math.min(65535, v));
      }
    }
    await fsp.writeFile(path.join(dir, 'terrain.raw'), Buffer.from(raw.buffer, raw.byteOffset, raw.byteLength));

    const meta = regionMeta(gx, gy, min, max);
    await fsp.writeFile(path.join(dir, 'region.json'), JSON.stringify(meta, null, 2) + '\n');

    // Every region keeps its own contents: a prim belongs to the region it
    // stands in, so what is built in a neighbour is written next door instead of
    // into the parent's file.
    await writeIfMissing(
      path.join(dir, 'objects.llsd.xml'),
      '<?xml version="1.0" encoding="UTF-8"?>\n<!-- Viewer build backups go here, one <llsd> document per linkset. -->\n<llsd><map/></llsd>\n'
    );

    // What a region places, as opposed to what the generator made: seeded empty
    // so every region has the file to edit, and never overwritten once there are
    // props in it.
    await writeIfMissing(
      path.join(dir, 'props.json'),
      JSON.stringify({ format: 1, props: [] }, null, 2) + '\n'
    );

    if (gx === GRID.x && gy === GRID.y) {
      for (const sub of ['journal', 'cache', 'textures', 'meshes']) {
        await fsp.mkdir(path.join(dir, sub), { recursive: true });
      }
      await writeIfMissing(
        path.join(dir, 'manifest.json'),
        JSON.stringify({ format: 1, textures: [], meshes: [], note: 'missing assets resolve to neutral grey' }, null, 2) + '\n'
      );
      await writeIfMissing(
        path.join(dir, 'scene.json'),
        JSON.stringify({ format: 1, note: 'normalised runtime form, generated from objects.llsd.xml', objects: [] }, null, 2) + '\n'
      );
    }
  }

  return REGIONS_ROOT;
}

// A host serves one region, not the ring, so it asks for the parent by name.
// Same work: if the ring is there the parent is, and if it is not, generating it
// brings the stand-ins in with it.
export const ensureRegion = ensureRing;

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  ensureRing({ force: process.argv.includes('--force') }).then((dir) => {
    console.log('regions ready:', dir);
  });
}
