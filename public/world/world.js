import * as THREE from '/vendor/three.module.js';
import { clamp } from './coords.js';

// ---------------------------------------------------------------------------
// The region ring: its files, its heightfields, and the ground you can see.
//
// The parent region is drawn in full. The eight around it are stand-ins — the
// same terrain and water, at half resolution — so the world does not stop at a
// hard edge when you walk to the border, and so a crossing has somewhere to go.
// Nothing exists beyond that one ring.
//
// Loading, decoding and the terrain meshes all live here, so the rest of the app
// asks for a height in metres and never touches a raw sample or a buffer. Height
// is asked for in region coordinates across the whole ring, which is what lets
// the simulation walk from one region into the next without knowing it happened.
// ---------------------------------------------------------------------------

// The parent, then the eight that touch it.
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

async function loadTile({ root, gx, gy }) {
  const dir = `${root}/${gx}-${gy}`;
  const meta = await fetch(`${dir}/region.json`).then((r) => {
    if (!r.ok) throw new Error(`region.json ${gx},${gy}: ${r.status}`);
    return r.json();
  });
  const terrainBuf = await fetch(`${dir}/terrain.raw`).then((r) => {
    if (!r.ok) throw new Error(`terrain.raw ${gx},${gy}: ${r.status}`);
    return r.arrayBuffer();
  });

  const T = meta.terrain;
  const heights = new Uint16Array(terrainBuf);
  const rawToMetres = (v) => T.minHeight + (v / 65535) * (T.maxHeight - T.minHeight);

  // Bilinear terrain sample, in this region's own metres.
  function heightAt(x, y) {
    const gxLocal = clamp(x / T.sampleSpacing, 0, T.width - 1.001);
    const gyLocal = clamp(y / T.sampleSpacing, 0, T.height - 1.001);
    const x0 = Math.floor(gxLocal);
    const y0 = Math.floor(gyLocal);
    const tx = gxLocal - x0;
    const ty = gyLocal - y0;
    const i = y0 * T.width + x0;
    const h00 = rawToMetres(heights[i]);
    const h10 = rawToMetres(heights[i + 1]);
    const h01 = rawToMetres(heights[i + T.width]);
    const h11 = rawToMetres(heights[i + T.width + 1]);
    return (h00 * (1 - tx) + h10 * tx) * (1 - ty) + (h01 * (1 - tx) + h11 * tx) * ty;
  }

  // A tile is named for what it is and its cell, so the map, a landmark and
  // the readouts all say the same words for the same place.
  const name = `${meta.standIn ? 'stand-in' : 'region'} ${gx}-${gy}`;
  return { name, cell: { gx, gy }, meta, T, heights, rawToMetres, heightAt, standIn: !!meta.standIn };
}

// The parent region and, when the files are there, the ring around it. A missing
// neighbour is not fatal: the viewer draws and walks in the parent alone, which
// is what it did before the ring existed.
export async function loadRing({ root = '/regions', cells = RING } = {}) {
  const parent = await loadTile({ root, gx: 0, gy: 0 });
  const rest = cells.filter(([gx, gy]) => gx !== 0 || gy !== 0);
  const neighbours = await Promise.all(
    rest.map(([gx, gy]) =>
      loadTile({ root, gx, gy }).catch((err) => {
        console.warn('[region] neighbour skipped', gx, gy, err.message);
        return null;
      })
    )
  );

  const tiles = [parent, ...neighbours.filter(Boolean)];
  const byCell = new Map(tiles.map((t) => [`${t.cell.gx},${t.cell.gy}`, t]));
  const size = parent.meta.size;
  const waterHeight = parent.meta.waterHeight;

  const xs = tiles.map((t) => t.cell.gx);
  const ys = tiles.map((t) => t.cell.gy);
  const bounds = {
    minX: Math.min(...xs) * size,
    minY: Math.min(...ys) * size,
    maxX: (Math.max(...xs) + 1) * size,
    maxY: (Math.max(...ys) + 1) * size,
  };

  // Height anywhere in the ring, from region coordinates. Past the ring there is
  // no tile, so it answers with the sea bed rather than a hole.
  function heightAt(x, y) {
    const gx = Math.floor(x / size);
    const gy = Math.floor(y / size);
    const tile = byCell.get(`${gx},${gy}`);
    if (!tile) return waterHeight - 0.6;
    return tile.heightAt(x - gx * size, y - gy * size);
  }

  function tileAt(gx, gy) {
    return byCell.get(`${gx},${gy}`) || null;
  }

  return { parent, tiles, byCell, size, waterHeight, bounds, heightAt, tileAt };
}

// The ring as geometry: the terrain of every tile, the sea across the whole
// ring, and the bounds box the simulation is kept inside.
export function buildScenery({ world, ring }) {
  const parent = ring.parent;
  const terrain = buildTerrain({ world, tile: parent, step: 1 });
  const standIns = ring.tiles
    .filter((t) => t !== parent)
    .map((tile) => buildTerrain({ world, tile, step: 2 }));
  const water = buildWater({ world, ring });
  const bounds = buildBounds({ world, ring });

  return { terrain, standIns, water, bounds };
}

// The parent's heightfield, vertex-coloured, and the stand-ins' the same way at
// every second sample: at the far side of the fog the difference cannot be seen,
// and it keeps eight extra regions from costing the frame.
function buildTerrain({ world, tile, step }) {
  const { cell, meta, T, heights, rawToMetres } = tile;
  const W = Math.floor((T.width - 1) / step) + 1;
  const H = Math.floor((T.height - 1) / step) + 1;
  const positions = new Float32Array(W * H * 3);
  const colors = new Float32Array(W * H * 3);

  const sand = new THREE.Color('#c9bd97');
  const grass = new THREE.Color('#6d8a4c');
  const rock = new THREE.Color('#8b8377');
  const wet = new THREE.Color('#7d8264');
  const tmp = new THREE.Color();
  const waterHeight = meta.waterHeight;

  const at = (i, j) => rawToMetres(heights[clamp(j, 0, T.height - 1) * T.width + clamp(i, 0, T.width - 1)]);

  for (let j = 0; j < H; j++) {
    for (let i = 0; i < W; i++) {
      const si = Math.min(T.width - 1, i * step);
      const sj = Math.min(T.height - 1, j * step);
      const h = at(si, sj);
      const o = (j * W + i) * 3;
      positions[o] = si * T.sampleSpacing;
      positions[o + 1] = sj * T.sampleSpacing;
      positions[o + 2] = h;

      // Slope in metres per metre, from the heightfield neighbours, so steep
      // ground can show dirt and rock the way bare terrain does.
      const slope = Math.hypot(
        (at(si + step, sj) - at(si - step, sj)) / (2 * step),
        (at(si, sj + step) - at(si, sj - step)) / (2 * step)
      );

      if (h < waterHeight - 0.1) {
        tmp.copy(wet).lerp(sand, clamp((h - waterHeight + 4) / 4, 0, 1));
      } else if (h < waterHeight + 1.2) {
        tmp.copy(sand);
      } else if (h < 30) {
        tmp.copy(sand).lerp(grass, clamp((h - waterHeight - 1.2) / 3.4, 0, 1));
      } else {
        tmp.copy(grass).lerp(rock, clamp((h - 30) / 9, 0, 1));
      }

      // Steep faces turn to rock, which is what gives the surface its shape.
      tmp.lerp(rock, clamp((slope - 0.5) / 0.55, 0, 1));

      // Fine per-vertex variation, so flat lighting does not read as plastic.
      // Hash rather than a modulus, which lays out a visible diagonal lattice.
      const n = Math.sin(si * 12.9898 + sj * 78.233) * 43758.5453;
      const dither = n - Math.floor(n) - 0.5;
      tmp.offsetHSL(0, 0.015 * dither, 0.03 * dither);

      colors[o] = tmp.r;
      colors[o + 1] = tmp.g;
      colors[o + 2] = tmp.b;
    }
  }

  const index = new Uint32Array((W - 1) * (H - 1) * 6);
  let p = 0;
  for (let j = 0; j < H - 1; j++) {
    for (let i = 0; i < W - 1; i++) {
      const a = j * W + i;
      const b = a + 1;
      const c = a + W;
      const d = c + 1;
      // Counter-clockwise seen from above, so the normals point up.
      index[p++] = a;
      index[p++] = b;
      index[p++] = c;
      index[p++] = b;
      index[p++] = d;
      index[p++] = c;
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geo.setIndex(new THREE.BufferAttribute(index, 1));
  geo.computeVertexNormals();
  geo.computeBoundingSphere();

  // Lambert rather than Standard: the terrain is matte and vertex-coloured, so
  // physically based shading buys no visible difference and costs a much heavier
  // fragment shader over every pixel of the screen.
  const mesh = new THREE.Mesh(geo, new THREE.MeshLambertMaterial({ vertexColors: true }));
  mesh.name = `terrain ${cell.gx}-${cell.gy}`;
  mesh.position.set(cell.gx * meta.size, cell.gy * meta.size, 0);
  mesh.receiveShadow = step === 1;
  // Terrain does not cast: with nothing else in the scene it only produced
  // self-shadow banding on flat slopes.
  mesh.castShadow = false;
  world.add(mesh);
  return mesh;
}

function buildWater({ world, ring }) {
  // The sea reaches a region past the ring on every side, so looking outward ends
  // in haze over water rather than at the edge of a plane: the fog has something
  // to fade into everywhere you can stand.
  const margin = ring.size;
  const width = ring.bounds.maxX - ring.bounds.minX + margin * 2;
  const depth = ring.bounds.maxY - ring.bounds.minY + margin * 2;
  // A plane is drawn facing its own +z, and in this frame +z is up: no rotation
  // to lay it flat, which is the conversion the frame has already done.
  const geo = new THREE.PlaneGeometry(width, depth, 1, 1);
  // The water covers most of the screen whenever the camera looks out to sea, so
  // its material has to be cheap per pixel; nothing is above it to cast onto it.
  const mesh = new THREE.Mesh(
    geo,
    new THREE.MeshLambertMaterial({
      color: '#285f6e',
      transparent: true,
      opacity: 0.86,
      depthWrite: false,
    })
  );
  mesh.position.set(ring.bounds.minX - margin + width / 2, ring.bounds.minY - margin + depth / 2, ring.waterHeight);
  mesh.receiveShadow = false;
  world.add(mesh);
  return mesh;
}

// A faint box around the ring, so the extent of the sim is visible.
function buildBounds({ world, ring }) {
  const width = ring.bounds.maxX - ring.bounds.minX;
  const depth = ring.bounds.maxY - ring.bounds.minY;
  // Breadth, depth and height: x and y are the ground plane here, z is up.
  const mesh = new THREE.LineSegments(
    new THREE.EdgesGeometry(new THREE.BoxGeometry(width, depth, 90)),
    new THREE.LineBasicMaterial({ color: '#d7f3ea', transparent: true, opacity: 0.26 })
  );
  mesh.position.set(ring.bounds.minX + width / 2, ring.bounds.minY + depth / 2, 45);
  world.add(mesh);
  return mesh;
}
