import * as THREE from '/vendor/three.module.js';
import { clamp } from './coords.js';
import { BIOMES, biomeWeights, mixColour, moistureAt } from './biomes.js';

// ---------------------------------------------------------------------------
// Terrain chunks: the ground, built around you from the seed.
//
// There is no heightmap on disk in this path. `heightAt` in heightfield.js
// answers in absolute metres anywhere in the world, so a cell is a window on
// that function: a chunk is 256 m of ground sampled from it at `resolution`
// quads, and two neighbouring cells agree on their shared edge because both
// evaluate the same coordinates. Nothing is normalised, nothing has to exist
// before you get there, and a cell you have never visited costs nothing.
//
// The set of built cells follows the player: a disc `radius` cells out is kept,
// cells beyond it are dropped (their geometry freed), and a cell you walk back
// into is built again from the same numbers. What stands on the ground is a
// separate streamer — authored props by file, seeded sticks and stones in
// scatter.js — so dropping terrain never drops them. Building is capped per frame and per millisecond, so
// walking into new ground costs a few frames of one chunk at a time rather than
// a hitch. The fog is what hides the edge while the queue catches up.
// ---------------------------------------------------------------------------

// What the ground is painted with: the biome we attribute, mixed by its weights,
// rather than a palette chosen here. The colours live in one table in biomes.js,
// where the density of what stands on the ground lives too, so a forest looks
// like a forest because it is one — the same decision painted and populated.
const WEIGHTS = new Float32Array(BIOMES.length);
const _colour = new THREE.Color();

function paint(h, slope, waterHeight, x, y, out) {
  biomeWeights(h, slope, moistureAt(x, y), waterHeight, WEIGHTS);
  mixColour(WEIGHTS, out);

  // Fine per-vertex variation, so flat lighting does not read as plastic. A hash
  // rather than a modulus, which lays out a visible diagonal lattice.
  const n = Math.sin(x * 12.9898 + y * 78.233) * 43758.5453;
  const dither = n - Math.floor(n) - 0.5;
  out.offsetHSL(0, 0.015 * dither, 0.03 * dither);
  return out;
}

export function createChunks({
  world,
  heightAt,
  waterHeight,
  size = 256,
  radius = 2,
  resolution = 64,
  perFrame = 2,
  budgetMs = 6,
  seed = 0,
} = {}) {
  const group = new THREE.Group();
  group.name = 'terrain';
  world.add(group);

  // One material for every chunk: the terrain is vertex-coloured and matte, so
  // physically based shading buys nothing over every pixel of the screen.
  const material = new THREE.MeshLambertMaterial({ vertexColors: true });

  const cells = new Map();
  const queue = [];
  let centre = null;

  const step = size / resolution;
  const keyOf = (gx, gy) => `${gx},${gy}`;
  const span = size * (radius * 2 + 5);

  // The sea: one plane, kept centred on the cell you are in. The fog is total
  // long before its edge, so it is always water to the horizon rather than a
  // second streaming problem.
  const water = new THREE.Mesh(
    new THREE.PlaneGeometry(span, span, 1, 1),
    new THREE.MeshLambertMaterial({
      color: '#285f6e',
      transparent: true,
      opacity: 0.86,
      depthWrite: false,
    })
  );
  water.name = 'sea';
  water.position.z = waterHeight;
  water.receiveShadow = false;
  world.add(water);

  // The box the B key shows: the cells that are loaded, which is the honest
  // answer to "how far does the world go" in a world that streams.
  const bounds = new THREE.LineSegments(
    new THREE.EdgesGeometry(new THREE.BoxGeometry(span, span, 90)),
    new THREE.LineBasicMaterial({ color: '#d7f3ea', transparent: true, opacity: 0.26 })
  );
  bounds.name = 'loaded';
  bounds.visible = false;
  world.add(bounds);

  function build(gx, gy) {
    const N = resolution + 1;
    const positions = new Float32Array(N * N * 3);
    const colours = new Float32Array(N * N * 3);
    const heights = new Float32Array(N * N);
    const ox = gx * size;
    const oy = gy * size;

    // One sample per vertex. The height field is the expensive part of building
    // a chunk, so it is asked once and the slope is measured between samples
    // rather than by asking again.
    for (let j = 0; j < N; j++) {
      for (let i = 0; i < N; i++) {
        heights[j * N + i] = heightAt(ox + i * step, oy + j * step);
      }
    }

    const hAt = (i, j) => heights[clamp(j, 0, N - 1) * N + clamp(i, 0, N - 1)];

    for (let j = 0; j < N; j++) {
      for (let i = 0; i < N; i++) {
        const h = heights[j * N + i];
        const o = (j * N + i) * 3;
        positions[o] = i * step;
        positions[o + 1] = j * step;
        positions[o + 2] = h;

        const slope = Math.hypot(
          (hAt(i + 1, j) - hAt(i - 1, j)) / (2 * step),
          (hAt(i, j + 1) - hAt(i, j - 1)) / (2 * step)
        );
        paint(h, slope, waterHeight, ox + i * step, oy + j * step, _colour);
        colours[o] = _colour.r;
        colours[o + 1] = _colour.g;
        colours[o + 2] = _colour.b;
      }
    }

    const index = new Uint32Array((N - 1) * (N - 1) * 6);
    let p = 0;
    for (let j = 0; j < N - 1; j++) {
      for (let i = 0; i < N - 1; i++) {
        const a = j * N + i;
        const b = a + 1;
        const c = a + N;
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

    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geometry.setAttribute('color', new THREE.BufferAttribute(colours, 3));
    geometry.setIndex(new THREE.BufferAttribute(index, 1));
    geometry.computeVertexNormals();
    geometry.computeBoundingSphere();

    const mesh = new THREE.Mesh(geometry, material);
    mesh.name = `terrain ${gx}-${gy}`;
    mesh.position.set(ox, oy, 0);
    mesh.receiveShadow = true;
    // Terrain does not cast: with nothing else in the scene it only produced
    // self-shadow banding on flat slopes.
    mesh.castShadow = false;
    group.add(mesh);
    cells.set(keyOf(gx, gy), { gx, gy, mesh });
    return mesh;
  }

  function unload(key) {
    const cell = cells.get(key);
    if (!cell) return;
    group.remove(cell.mesh);
    cell.mesh.geometry.dispose();
    cells.delete(key);
  }

  // What should exist: every cell whose centre is within `radius` of the one you
  // stand in. Cells just outside are kept for a while, so walking over a border
  // and back does not rebuild what you just left.
  function plan() {
    const want = [];
    for (let dy = -radius; dy <= radius; dy++) {
      for (let dx = -radius; dx <= radius; dx++) {
        if (Math.hypot(dx, dy) > radius + 0.001) continue;
        want.push([centre.gx + dx, centre.gy + dy]);
      }
    }
    const wanted = new Set(want.map(([gx, gy]) => keyOf(gx, gy)));

    for (const [key, cell] of cells) {
      if (wanted.has(key)) continue;
      const d = Math.hypot(cell.gx - centre.gx, cell.gy - centre.gy);
      if (d > radius + 0.9) unload(key);
    }

    queue.length = 0;
    for (const [gx, gy] of want) {
      if (!cells.has(keyOf(gx, gy))) queue.push([gx, gy]);
    }
    // Nearest first, so the ground under your feet exists before the horizon.
    queue.sort(
      (a, b) => Math.hypot(a[0] - centre.gx, a[1] - centre.gy) - Math.hypot(b[0] - centre.gx, b[1] - centre.gy)
    );
  }

  function move() {
    water.position.x = (centre.gx + 0.5) * size;
    water.position.y = (centre.gy + 0.5) * size;
    bounds.position.set((centre.gx + 0.5) * size, (centre.gy + 0.5) * size, 45);
  }

  // Called with the agent's position: cheap when the cell has not changed, and a
  // bounded amount of building when it has.
  function update(x, y) {
    const gx = Math.floor(x / size);
    const gy = Math.floor(y / size);
    const moved = !centre || centre.gx !== gx || centre.gy !== gy;

    if (moved) {
      centre = { gx, gy };
      plan();
      move();
    }

    const started = performance.now();
    let built = 0;
    while (queue.length && built < perFrame) {
      if (built > 0 && performance.now() - started > budgetMs) break;
      const [ngx, ngy] = queue.shift();
      const key = keyOf(ngx, ngy);
      if (cells.has(key)) continue;
      build(ngx, ngy);
      built++;
    }

    return { moved, built, queued: queue.length, loaded: cells.size };
  }

  // Everything planned, now: for anything that needs the ground to be complete
  // before it looks (a test, a screenshot, a teleport), never for a frame.
  function flush() {
    if (!centre) return 0;
    let built = 0;
    while (queue.length) {
      const [gx, gy] = queue.shift();
      if (cells.has(keyOf(gx, gy))) continue;
      build(gx, gy);
      built++;
    }
    return built;
  }

  return {
    group,
    material,
    water,
    bounds,
    update,
    flush,
    cellAt: (x, y) => ({ gx: Math.floor(x / size), gy: Math.floor(y / size) }),
    get size() {
      return size;
    },
    get radius() {
      return radius;
    },
    get seed() {
      return seed;
    },
    get centre() {
      return centre;
    },
    get loaded() {
      return cells.size;
    },
    get queued() {
      return queue.length;
    },
    cells,
  };
}
