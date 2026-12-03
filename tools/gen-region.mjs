// Generates one prototype region on disk.
//
// Everything is authored in Second Life coordinates: metres, Z up, x east,
// y north, and the region origin at a CORNER (not the centre). A region is
// 256 x 256 m, terrain is a 1 m heightfield of 16-bit samples.
//
// Noise is sampled in GLOBAL grid space, so a neighbouring region would line
// up on the shared edge with no seam if we ever add one. The field is then
// normalised to a fixed height band so the region always has both land and
// water, whatever the noise happens to do.

import fsp from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

export const GRID = { x: 0, y: 0 };
export const REGION_SIZE = 256;
export const WATER_HEIGHT = 20;
export const SPAWN_HEIGHT = 22.6;

export const REGIONS_ROOT = path.join(ROOT, 'regions');
export const REGION_DIR = path.join(REGIONS_ROOT, `${GRID.x}-${GRID.y}`);

const SAMPLES = REGION_SIZE + 1; // 257 x 257 samples, 1 m apart
const SPACING = 1;
const NOISE_SEED = 0x9e3779b1;

// Height band the region is normalised into. Water sits at 20, so roughly the
// lowest quarter of the region ends up submerged.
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

export async function ensureRegion({ force = false } = {}) {
  await fsp.mkdir(REGION_DIR, { recursive: true });
  for (const sub of ['journal', 'cache', 'textures', 'meshes']) {
    await fsp.mkdir(path.join(REGION_DIR, sub), { recursive: true });
  }

  const metaPath = path.join(REGION_DIR, 'region.json');
  const exists = await fsp
    .access(metaPath)
    .then(() => true)
    .catch(() => false);
  if (exists && !force) return REGION_DIR;

  // 1. Sample the raw field.
  const field = new Float64Array(SAMPLES * SAMPLES);
  let rawMin = Infinity;
  let rawMax = -Infinity;
  for (let j = 0; j < SAMPLES; j++) {
    for (let i = 0; i < SAMPLES; i++) {
      const gx = GRID.x * REGION_SIZE + i * SPACING;
      const gy = GRID.y * REGION_SIZE + j * SPACING;
      const v = rawHeight(gx, gy);
      field[j * SAMPLES + i] = v;
      if (v < rawMin) rawMin = v;
      if (v > rawMax) rawMax = v;
    }
  }

  // 2. Normalise into the height band, then flatten a spawn shelf.
  const span = Math.max(1e-6, rawMax - rawMin);
  const cx = REGION_SIZE / 2;
  const cy = REGION_SIZE / 2;
  const heightsM = new Float64Array(field.length);
  let min = Infinity;
  let max = -Infinity;
  for (let j = 0; j < SAMPLES; j++) {
    for (let i = 0; i < SAMPLES; i++) {
      const k = j * SAMPLES + i;
      const t = (field[k] - rawMin) / span;
      let h = BAND_MIN + t * (BAND_MAX - BAND_MIN);

      const d = Math.hypot(i - cx, j - cy);
      const shelf = 1 - smooth(Math.min(1, d / 26));
      h = h * (1 - shelf) + SPAWN_HEIGHT * shelf;

      heightsM[k] = h;
      if (h < min) min = h;
      if (h > max) max = h;
    }
  }

  // 3. Encode as uint16 across [min, max].
  min = Math.floor(min * 10) / 10;
  max = Math.ceil(max * 10) / 10;
  const outSpan = Math.max(0.1, max - min);
  const raw = new Uint16Array(field.length);
  for (let k = 0; k < field.length; k++) {
    const v = Math.round(((heightsM[k] - min) / outSpan) * 65535);
    raw[k] = Math.max(0, Math.min(65535, v));
  }

  await fsp.writeFile(
    path.join(REGION_DIR, 'terrain.raw'),
    Buffer.from(raw.buffer, raw.byteOffset, raw.byteLength)
  );

  const meta = {
    format: 1,
    name: 'Prototype Region',
    handle: { gridX: GRID.x, gridY: GRID.y },
    size: REGION_SIZE,
    waterHeight: WATER_HEIGHT,
    spawn: { x: cx, y: cy, z: SPAWN_HEIGHT },
    environment: {
      sunAzimuth: 225,
      sunElevation: 38,
      skyTop: '#4b7fa8',
      skyHorizon: '#cfe0e8',
      fogDensity: 0.0032,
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
  await fsp.writeFile(metaPath, JSON.stringify(meta, null, 2) + '\n');

  await writeIfMissing(
    path.join(REGION_DIR, 'manifest.json'),
    JSON.stringify({ format: 1, textures: [], meshes: [], note: 'missing assets resolve to neutral grey' }, null, 2) + '\n'
  );

  // The ingest format: the viewer writes these when you back up a build.
  await writeIfMissing(
    path.join(REGION_DIR, 'objects.llsd.xml'),
    '<?xml version="1.0" encoding="UTF-8"?>\n<!-- Viewer build backups go here, one <llsd> document per linkset. -->\n<llsd><map/></llsd>\n'
  );

  await writeIfMissing(
    path.join(REGION_DIR, 'scene.json'),
    JSON.stringify({ format: 1, note: 'normalised runtime form, generated from objects.llsd.xml', objects: [] }, null, 2) + '\n'
  );

  return REGION_DIR;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  ensureRegion({ force: process.argv.includes('--force') }).then((dir) => {
    console.log('region ready:', dir);
  });
}
