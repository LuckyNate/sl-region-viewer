import { SEA_LEVEL, SPAWN_SHELF, heightAt as seededHeightAt, spawnHeight } from './heightfield.js';

// ---------------------------------------------------------------------------
// The world: a seed, and a folder of metadata.
//
// The ground is not read from any file. `heightfield.js` answers in absolute
// metres anywhere, and `chunks.js` turns cells of that function into geometry as
// you walk, so the world continues in every direction for as long as you care to
// walk. What the region folder still provides is everything that is authored
// rather than generated: the light, where you arrive, the prims, the props.
//
// `tile` here is therefore a cell of the world rather than a file to load: its
// name, its cell coordinates and its water height are made up on the spot, which
// is what lets the map and the readouts name a place you have never visited.
// ---------------------------------------------------------------------------

// The cells the authored content (props and objects) is read from: the one the
// world was authored around and the eight that touch it.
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

// How far from the origin the simulation may go, in metres. The ground streams
// past this; the limit is where "edge of the world" is said out loud.
export const WORLD_LIMIT = 2048;

function defaultMeta() {
  return {
    format: 1,
    name: 'the world',
    size: 256,
    waterHeight: SEA_LEVEL,
    handle: { gridX: 0, gridY: 0 },
    spawn: { x: SPAWN_SHELF.x, y: SPAWN_SHELF.y, z: spawnHeight() },
    environment: {
      sunAzimuth: 225,
      sunElevation: 38,
      skyTop: '#4b7fa8',
      skyHorizon: '#cfe0e8',
    },
  };
}

function tileOf(gx, gy) {
  return {
    name: `region ${gx}-${gy}`,
    cell: { gx, gy },
    standIn: gx !== 0 || gy !== 0,
  };
}

export async function loadWorld({ root = '/regions', log = console } = {}) {
  let meta;
  try {
    const response = await fetch(`${root}/0-0/region.json`);
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    meta = await response.json();
  } catch (err) {
    // The ground does not need the file — the seed is the world — but the light
    // and the spawn do, so a missing one has a built-in answer rather than an
    // empty screen.
    log.warn?.('[world] region file skipped, using the built-in grade —', err.message ?? err);
    meta = defaultMeta();
  }

  const size = Number(meta.size) || 256;
  const waterHeight = Number.isFinite(meta.waterHeight) ? meta.waterHeight : SEA_LEVEL;

  const tiles = RING.map(([gx, gy]) => {
    const tile = tileOf(gx, gy);
    // The one cell with a file: its name and spawn are the authored ones.
    if (gx === 0 && gy === 0) return { ...tile, meta, name: tile.name };
    return tile;
  });
  const parent = tiles[0];
  const byCell = new Map(tiles.map((tile) => [`${tile.cell.gx},${tile.cell.gy}`, tile]));

  // Height anywhere in the world, from the seed alone: one function for the
  // terrain, the walk, the props and the camera, so nothing disagrees about
  // where the ground is.
  const heightAt = (x, y) => seededHeightAt(x, y);

  function tileAt(gx, gy) {
    return byCell.get(`${gx},${gy}`) || tileOf(gx, gy);
  }

  const bounds = { minX: -WORLD_LIMIT, minY: -WORLD_LIMIT, maxX: WORLD_LIMIT, maxY: WORLD_LIMIT };

  return { parent, tiles, byCell, size, waterHeight, bounds, heightAt, tileAt, meta };
}
