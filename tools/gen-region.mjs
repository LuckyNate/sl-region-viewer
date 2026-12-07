// Generates the prototype region and the ring of stand-ins around it.
//
// Everything is authored in Second Life coordinates: metres, Z up, x east,
// y north, and the region origin at a CORNER (not the centre). A region is
// 256 x 256 m, terrain is a 1 m heightfield of 16-bit samples.
//
// The noise is sampled in GLOBAL grid space. There is no normalisation pass: the
// whole world is one height function (public/world/heightfield.js) answering in
// absolute metres, and a cell is a window on it, so neighbouring regions meet on
// the shared edge because both sides ask for the same coordinates. The eight
// around the parent are stand-ins: real terrain, so the world does not end at the
// region border and a crossing has somewhere to go, but nothing else in them.

import fsp from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { CEIL, FLOOR, SEA_LEVEL, heightAt, spawnHeight } from '../public/world/heightfield.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

export const GRID = { x: 0, y: 0 };
export const REGION_SIZE = 256;
export const WATER_HEIGHT = SEA_LEVEL;
export const SPAWN_HEIGHT = spawnHeight();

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

const SAMPLES = REGION_SIZE + 1; // 257 x 257 samples, 1 m apart
const SPACING = 1;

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

function regionMeta(gx, gy) {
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
      minHeight: FLOOR,
      maxHeight: CEIL,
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

  for (const [gx, gy] of RING) {
    const dir = regionDir(gx, gy);
    await fsp.mkdir(dir, { recursive: true });

    // A region is a window on the world's one height function: corner to corner
    // inclusive, sampled at absolute metres, so the last column of one cell is
    // the first column of the next because both ask heightAt for the same point.
    const raw = new Uint16Array(SAMPLES * SAMPLES);
    for (let j = 0; j < SAMPLES; j++) {
      for (let i = 0; i < SAMPLES; i++) {
        const h = heightAt(gx * REGION_SIZE + i * SPACING, gy * REGION_SIZE + j * SPACING);
        const v = Math.round(((h - FLOOR) / (CEIL - FLOOR)) * 65535);
        raw[j * SAMPLES + i] = Math.max(0, Math.min(65535, v));
      }
    }
    await fsp.writeFile(path.join(dir, 'terrain.raw'), Buffer.from(raw.buffer, raw.byteOffset, raw.byteLength));

    const meta = regionMeta(gx, gy);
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
