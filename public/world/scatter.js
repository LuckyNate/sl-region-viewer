import * as THREE from '/vendor/three.module.js';
import { BIOMES, biomeWeights, cellItems, moistureAt } from './biomes.js';
import { SEED } from './heightfield.js';
import { seededUnit } from './rng.js';

// ---------------------------------------------------------------------------
// Scatter: the small things the seed puts on the ground.
//
// Sticks and stones are not authored, so they are not files: a 32 m cell asks
// biomes.js how many of each it holds, and rng.js decides where each one lies.
// Walk away and the cell is forgotten; walk back and the same cell produces the
// same sticks in the same places, because the answer was always the seed.
//
// Nothing here is a mesh of its own. Every instance lives in an InstancedMesh
// per kind, grown in batches, so a hundred sticks are one draw call and the
// ground is never asked to carry a scene graph. Visibility is by distance only —
// a cell is either streamed in or it is not — and the fog covers the edge.
//
// This is one streamer for one kind of thing. A tree, a rock worth mining and a
// creature are the same shape of problem — cell, density, seeded slot, id — and
// the next thing that streams should arrive through this file rather than beside
// it.
// ---------------------------------------------------------------------------

const KINDS = ['stick', 'stone'];

function createKinds() {
  // Laid flat along the ground: the frame is Z-up, so a three cylinder (Y-up)
  // has to be turned before it can lie down.
  const stick = new THREE.CylinderGeometry(0.045, 0.065, 0.9, 5);
  stick.rotateZ(Math.PI / 2);
  const stone = new THREE.DodecahedronGeometry(0.22, 0);

  return {
    stick: { geometry: stick, material: new THREE.MeshLambertMaterial({ color: '#795230' }), lift: 0.09 },
    stone: { geometry: stone, material: new THREE.MeshLambertMaterial({ color: '#828484' }), lift: 0.2 },
  };
}

export function createScatter({
  world,
  heightAt,
  waterHeight,
  size = 32,
  range = 160,
  seed = SEED,
  perFrame = 1,
  budgetMs = 4,
} = {}) {
  const group = new THREE.Group();
  group.name = 'scatter';
  world.add(group);

  const kinds = createKinds();
  const batches = new Map(KINDS.map((kind) => [kind, []]));
  const cells = new Map();
  const queue = [];
  const weights = new Float32Array(BIOMES.length);
  const dummy = new THREE.Object3D();
  let centre = null;
  let live = 0;

  const keyOf = (gx, gy) => `${gx},${gy}`;

  // One instanced mesh per kind per batch. A batch fills up and the next one is
  // opened at twice the size, so a cell that comes back after its neighbours
  // does not allocate a mesh of its own.
  function batchFor(kind) {
    const list = batches.get(kind);
    for (const batch of list) if (batch.entries.length < batch.capacity) return batch;

    const capacity = list.length ? Math.min(4096, list[list.length - 1].capacity * 2) : 128;
    const mesh = new THREE.InstancedMesh(kinds[kind].geometry, kinds[kind].material, capacity);
    mesh.count = 0;
    mesh.name = `scatter ${kind}`;
    // The instances are spread over the whole world, so the geometry's own
    // bounds would cull the batch the moment its origin went off screen.
    mesh.frustumCulled = false;
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    mesh.castShadow = false;
    mesh.receiveShadow = false;
    group.add(mesh);

    const batch = { mesh, entries: [], capacity };
    list.push(batch);
    return batch;
  }

  function write(item) {
    dummy.position.set(item.x, item.y, item.z);
    // Z up in this frame, so a turn about Z is a turn about the vertical.
    dummy.rotation.set(0, 0, item.angle);
    dummy.scale.setScalar(item.scale);
    dummy.updateMatrix();
    item.batch.mesh.setMatrixAt(item.index, dummy.matrix);
    item.batch.mesh.instanceMatrix.needsUpdate = true;
  }

  function add(kind, x, y, ground, angle, scale) {
    const batch = batchFor(kind);
    const item = {
      kind,
      x,
      y,
      z: ground + kinds[kind].lift,
      angle,
      scale,
      batch,
      index: batch.entries.length,
    };
    batch.entries.push(item);
    batch.mesh.count = batch.entries.length;
    write(item);
    live++;
    return item;
  }

  // Swap-remove: the last instance takes the hole, so a batch never carries a
  // gap and its length is exactly what is drawn.
  function drop(item) {
    const batch = item.batch;
    if (!batch) return;
    const last = batch.entries.pop();
    if (last !== item) {
      batch.entries[item.index] = last;
      last.index = item.index;
      write(last);
    }
    batch.mesh.count = batch.entries.length;
    item.batch = null;
    live--;
  }

  function surfaceAt(x, y) {
    const h = heightAt(x, y);
    const d = 4;
    const slope = Math.hypot(
      (heightAt(x + d, y) - heightAt(x - d, y)) / (2 * d),
      (heightAt(x, y + d) - heightAt(x, y - d)) / (2 * d)
    );
    return { h, slope };
  }

  // Rough ground: how far the surface moves within a metre of a candidate. A
  // stick on a cliff face would stand in the air, so it is simply not placed.
  function reliefAt(x, y) {
    const a = heightAt(x + 1.2, y);
    const b = heightAt(x - 1.2, y);
    const c = heightAt(x, y + 1.2);
    const d = heightAt(x, y - 1.2);
    return Math.max(a, b, c, d) - Math.min(a, b, c, d);
  }

  function build(gx, gy) {
    const cx = (gx + 0.5) * size;
    const cy = (gy + 0.5) * size;
    const { h, slope } = surfaceAt(cx, cy);
    biomeWeights(h, slope, moistureAt(cx, cy), waterHeight, weights);
    const target = cellItems(weights);

    const entry = { gx, gy, items: [] };

    for (const kind of KINDS) {
      const want = target[kind];
      const whole = Math.floor(want);
      const count = whole + (seededUnit(seed, kind, gx, gy, 'count') < want - whole ? 1 : 0);

      for (let i = 0; i < count; i++) {
        const x = (gx + seededUnit(seed, kind, gx, gy, 'x:' + i)) * size;
        const y = (gy + seededUnit(seed, kind, gx, gy, 'y:' + i)) * size;
        const ground = heightAt(x, y);
        // Nothing lies in the shallows, and nothing lies on a face that falls
        // away under it.
        if (ground < waterHeight + 0.3) continue;
        if (reliefAt(x, y) > 1.1) continue;

        const angle = seededUnit(seed, kind, gx, gy, 'a:' + i) * Math.PI * 2;
        const scale = 0.75 + seededUnit(seed, kind, gx, gy, 's:' + i) * 0.5;
        entry.items.push(add(kind, x, y, ground, angle, scale));
      }
    }

    cells.set(keyOf(gx, gy), entry);
    return entry;
  }

  // The cells whose footprint is within `range` of where you stand. Cell identity
  // is a fixed 32 m grid, so it never depends on what is drawn, and the same
  // cell is the same cell on every visit.
  function plan(x, y) {
    const wanted = new Set();
    const want = [];
    const cr = Math.ceil(range / size);

    for (let dy = -cr; dy <= cr; dy++) {
      for (let dx = -cr; dx <= cr; dx++) {
        const gx = centre.gx + dx;
        const gy = centre.gy + dy;
        const nx = Math.max(gx * size, Math.min(x, (gx + 1) * size));
        const ny = Math.max(gy * size, Math.min(y, (gy + 1) * size));
        if ((nx - x) ** 2 + (ny - y) ** 2 > range ** 2) continue;
        const key = keyOf(gx, gy);
        wanted.add(key);
        want.push([gx, gy]);
      }
    }

    for (const [key, entry] of cells) {
      if (wanted.has(key)) continue;
      for (const item of entry.items) drop(item);
      cells.delete(key);
    }

    queue.length = 0;
    for (const [gx, gy] of want) if (!cells.has(keyOf(gx, gy))) queue.push([gx, gy]);
    // Nearest cell first, so the ground under your feet is dressed before the
    // ground at the fog line.
    queue.sort(
      (a, b) =>
        (a[0] - centre.gx) ** 2 + (a[1] - centre.gy) ** 2 - ((b[0] - centre.gx) ** 2 + (b[1] - centre.gy) ** 2)
    );
  }

  // Cheap when you have not crossed into a new cell, and a bounded amount of
  // placement when you have: one cell a frame, which is a dozen instances.
  function update(x, y) {
    const gx = Math.floor(x / size);
    const gy = Math.floor(y / size);
    const moved = !centre || centre.gx !== gx || centre.gy !== gy;

    if (moved) {
      centre = { gx, gy };
      plan(x, y);
    }

    const started = performance.now();
    let built = 0;
    while (queue.length && built < perFrame) {
      if (built > 0 && performance.now() - started > budgetMs) break;
      const [ngx, ngy] = queue.shift();
      if (cells.has(keyOf(ngx, ngy))) continue;
      build(ngx, ngy);
      built++;
    }

    return { moved, built, queued: queue.length, loaded: cells.size, instances: live };
  }

  // Everything planned, now: for a test, a screenshot or a teleport, never for a
  // frame.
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
    update,
    flush,
    cellAt: (x, y) => ({ gx: Math.floor(x / size), gy: Math.floor(y / size) }),
    get size() {
      return size;
    },
    get range() {
      return range;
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
    get count() {
      return live;
    },
    cells,
  };
}
