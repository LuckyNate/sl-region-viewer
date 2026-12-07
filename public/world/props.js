import * as THREE from '/vendor/three.module.js';
import { GLTFLoader } from '/vendor/GLTFLoader.js';

// ---------------------------------------------------------------------------
// Props: the .glb models a region places.
//
// The terrain is generated; props are authored. A region says what stands in it
// in props.json, next to its region.json, and every model it names is fetched
// from public/models/ once and shared by every copy of it — a street of forty
// identical lamps is forty small scene graphs over one set of buffers.
//
// A prop is placed in region metres the way a prim is: x east, y north, z up,
// heading clockwise from north in degrees. Leave z out and the prop stands on
// the terrain instead of at whatever height was written down, which is what you
// want for anything that was never meant to float.
//
// Each placed prop gets an id — its cell, its model and which copy it is, so
// `0-0:crate.glb#2` — because a script has to be able to name the thing it
// moves, and a name made of where it came from survives a reload. That id is
// what the scripting registry files it under.
// ---------------------------------------------------------------------------

const MODELS_ROOT = '/models';

function modelUrl(modelsRoot, file) {
  if (file.startsWith('/')) return file;
  return `${modelsRoot}/${file.replace(/^\.?\//, '')}`;
}

// One model, one parse. The promise is cached rather than the scene, so a model
// named by ten regions is still fetched once, and a broken one warns once.
function createModels(modelsRoot) {
  const loader = new GLTFLoader();
  const scenes = new Map();

  return function model(file) {
    const url = modelUrl(modelsRoot, file);
    let scene = scenes.get(url);
    if (!scene) {
      scene = loader
        .loadAsync(url)
        .then((gltf) => gltf.scene)
        .catch((err) => {
          console.warn('[props] model skipped', url, err.message ?? err);
          return null;
        });
      scenes.set(url, scene);
    }
    return scene;
  };
}

// A region's list, or null when it has none: most regions do not, and a missing
// props.json is not an error worth a line in the console.
async function readProps({ root, gx, gy }) {
  try {
    const res = await fetch(`${root}/${gx}-${gy}/props.json`);
    if (!res.ok) return null;
    const doc = await res.json();
    return Array.isArray(doc.props) ? doc.props : null;
  } catch (err) {
    console.warn('[props] list skipped', `${gx}-${gy}`, err.message);
    return null;
  }
}

function place({ prototype, world, ring, entry, cell, id, materials }) {
  const size = ring.size;
  const x = cell.gx * size + (entry.x ?? 0);
  const y = cell.gy * size + (entry.y ?? 0);
  const z = typeof entry.z === 'number' ? entry.z : ring.heightAt(x, y);

  // glTF is Y-up and this frame is Z-up, so the model is stood on its feet once
  // inside a holder that carries the placement. Cloning the holder is what makes
  // the second lamp cost nothing but a transform.
  const model = prototype.clone(true);
  model.rotation.x = Math.PI / 2;
  const scale = typeof entry.scale === 'number' ? entry.scale : 1;
  if (scale !== 1) model.scale.setScalar(scale);
  model.traverse((node) => {
    if (!node.isMesh) return;
    node.castShadow = true;
    node.receiveShadow = true;
  });

  // An entry may name a material from the viewer's own library instead of the
  // one baked into the model. The geometry and its UVs stay the model's; only
  // the surface changes, so a crate can be a crate in rusted plate.
  const surface = typeof entry.material === 'string' ? entry.material : null;
  if (surface && materials?.has?.(surface)) materials.apply(model, surface);
  else if (surface) console.warn('[props] no such material', surface, 'on', entry.model);

  const holder = new THREE.Group();
  holder.name = `prop ${entry.model}`;
  holder.position.set(x, y, z);
  holder.rotation.z = -THREE.MathUtils.degToRad(entry.heading ?? 0);
  holder.add(model);
  world.add(holder);
  return {
    id,
    kind: 'prop',
    model: entry.model,
    cell: { gx: cell.gx, gy: cell.gy },
    position: { x, y, z },
    holder,
    material: surface,
  };
}

// Every prop in the ring, in one pass. A region with no props.json, a model that
// is not there and an entry with no model are all skipped with a warning rather
// than failing the load: a missing prop must not cost you the world.
export async function loadProps({ world, ring, root = '/regions', models = MODELS_ROOT, materials = null } = {}) {
  const model = createModels(models);
  const placed = [];
  const failed = [];

  for (const tile of ring.tiles) {
    const entries = await readProps({ root, gx: tile.cell.gx, gy: tile.cell.gy });
    if (!entries) continue;

    const copies = new Map();
    for (const entry of entries) {
      if (!entry || typeof entry.model !== 'string') continue;
      const prototype = await model(entry.model);
      if (!prototype) {
        if (!failed.includes(entry.model)) failed.push(entry.model);
        continue;
      }
      const copy = copies.get(entry.model) ?? 0;
      copies.set(entry.model, copy + 1);
      const id = `${tile.cell.gx}-${tile.cell.gy}:${entry.model}#${copy}`;
      placed.push(place({ prototype, world, ring, entry, cell: tile.cell, id, materials }));
    }
  }

  if (placed.length || failed.length) {
    const missing = failed.length ? `, ${failed.length} model(s) missing` : '';
    console.log(`[props] ${placed.length} placed${missing}`);
  }
  return { count: placed.length, failed, placed };
}

// What a region's file looks like, for the docs and for anything that wants to
// write one later:
//
//   { "format": 1,
//     "props": [ { "model": "crate.glb", "x": 124, "y": 120, "heading": 30 } ] }
