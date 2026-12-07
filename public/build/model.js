import * as THREE from '/vendor/three.module.js';
import { clampDimensions, clampSize } from './limits.js';
import { toSl } from '../world/coords.js';
import { createPrimMaterial, createPrimMesh, defaultSize, primGeometry, primLabel } from './prims.js';
import { defaultShape } from './volume.js';

// ---------------------------------------------------------------------------
// The objects in the region, and nothing about how they are edited.
//
// A record is the truth — position, rotation, dimensions, colour — and the mesh
// is drawn from it. Every edit therefore goes through this file, which is what
// makes the property panel, the handles and undo all agree: they change the same
// numbers, and the picture follows.
//
// Object space is Second Life's: metres, Z up, x east, y north — and so is the
// space the meshes are drawn in, because they hang off the world frame. A record
// is therefore the same numbers the region uses, straight across.
// ---------------------------------------------------------------------------

// Only for reading scenes saved before the world frame existed, when meshes were
// drawn in three's own axes and their rotations carried that turn.
export const SL_TO_THREE = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), -Math.PI / 2);
export const THREE_TO_SL = SL_TO_THREE.clone().invert();
export const AXIS = {
  x: new THREE.Vector3(1, 0, 0),
  y: new THREE.Vector3(0, 0, -1),
  z: new THREE.Vector3(0, 1, 0),
};

const _q = new THREE.Quaternion();
const _e = new THREE.Euler();
const _box = new THREE.Box3();

// Rotation is kept as a quaternion and shown as three angles. Converting between
// them here means the panel and the ring handles can never disagree about what
// an angle means.
export function quatFromRot(rot) {
  return new THREE.Quaternion().setFromEuler(
    _e.set(
      THREE.MathUtils.degToRad(rot.x || 0),
      THREE.MathUtils.degToRad(rot.y || 0),
      THREE.MathUtils.degToRad(rot.z || 0),
      'ZYX'
    )
  );
}

export function rotFromQuat(quat) {
  _e.setFromQuaternion(quat, 'ZYX');
  return {
    x: +THREE.MathUtils.radToDeg(_e.x).toFixed(1),
    y: +THREE.MathUtils.radToDeg(_e.y).toFixed(1),
    z: +THREE.MathUtils.radToDeg(_e.z).toFixed(1),
  };
}

export function createModel({
  frame,
  heightAt,
  waterHeight,
  size = 256,
  storageKey = 'slviewer.build.objects.v1',
  materials = null,
}) {
  const group = new THREE.Group();
  group.name = 'prims';
  // Inside the world frame, so a prim's position is its region position and its
  // quaternion is its region rotation, with no conversion on the way through.
  frame.add(group);

  // A region shows its own contents and nothing else. Which region a prim is in
  // follows from where it stands, so each region gets a group of its own and
  // only the one you are standing in is drawn. Nothing is ever unloaded, so
  // walking back finds everything where it was.
  const cells = new Map();
  let shown = null;

  const keyOf = (cell) => `${cell.gx},${cell.gy}`;
  const cellOf = (pos) => ({ gx: Math.floor(pos.x / size), gy: Math.floor(pos.y / size) });

  function cellGroup(cell) {
    const key = keyOf(cell);
    let g = cells.get(key);
    if (!g) {
      g = new THREE.Group();
      g.name = `prims ${key}`;
      g.visible = !shown || key === keyOf(shown);
      group.add(g);
      cells.set(key, g);
    }
    return g;
  }

  function place(o) {
    o.cell = cellOf(o.pos);
    const g = cellGroup(o.cell);
    if (o.mesh.parent !== g) g.add(o.mesh);
  }

  // The region you are in: its group draws, the rest keep their prims unseen.
  function setCell(cell) {
    shown = cell ? { gx: cell.gx, gy: cell.gy } : null;
    for (const [key, g] of cells) g.visible = !shown || key === keyOf(shown);
  }

  const objects = [];
  let nextName = 1;

  // A prim's surface: the library's material when the record names one, and the
  // plain colour-only surface otherwise. The maps and the PBR numbers come from
  // the spec; the object's own colour is the tint over them and its alpha the
  // transparency, so a prim still behaves like a prim.
  function applySurface(o, name) {
    const built = name && materials?.has?.(name) ? materials.build(name, { color: o.color, alpha: o.alpha }) : null;
    const next = built || createPrimMaterial({ color: o.color });
    const old = o.mesh.material;
    o.mesh.material = next;
    if (old && old !== next) old.dispose();
    o.mesh.userData.materialName = built ? name : null;
  }

  function sync(o) {
    o.mesh.position.set(o.pos.x, o.pos.y, o.pos.z);
    o.mesh.quaternion.copy(o.quat);
    // SL dimensions: x breadth, y depth, z height — the same axes as the mesh.
    // The record is clamped when it is written, so this only repeats the rule in
    // case something older or odder than this file wrote a size first.
    o.mesh.scale.set(clampSize(o.size.x), clampSize(o.size.y), clampSize(o.size.z));
    if ((o.material || null) !== o.mesh.userData.materialName) applySurface(o, o.material);
    o.mesh.material.color.set(o.color);
    o.mesh.material.opacity = o.alpha;
    o.mesh.material.transparent = o.alpha < 1 || o.mesh.material.userData.alphaBlend === true;
    if (Number.isFinite(o.roughness)) o.mesh.material.roughness = o.roughness;
    if (Number.isFinite(o.metalness)) o.mesh.material.metalness = o.metalness;
    o.mesh.userData.record = o;
    o.rot = rotFromQuat(o.quat);
    // Moving a prim can move it into another region, which changes which group
    // draws it.
    place(o);
  }

  function make(init) {
    const type = init.type || 'box';
    // Only x, y and z: a saved record may carry whatever an older version wrote,
    // and a dimension is never a key that is not an axis.
    const base = defaultSize(type);
    const given = init.size || {};
    // A prim is never made or loaded outside 0.01 m – 64 m an axis, however it
    // was asked for: the saved regions and the size fields both come through here.
    const size = clampDimensions({
      x: Number.isFinite(given.x) ? given.x : base.x,
      y: Number.isFinite(given.y) ? given.y : base.y,
      z: Number.isFinite(given.z) ? given.z : base.z,
    });
    const quat = init.quat
      ? init.quat.isQuaternion
        ? init.quat.clone().normalize()
        : new THREE.Quaternion().fromArray(init.quat).normalize()
      : quatFromRot(init.rot || { x: 0, y: 0, z: 0 });
    const o = {
      id: init.id || `o${nextName}-${Math.random().toString(36).slice(2, 7)}`,
      name: init.name || `${primLabel(type)} ${nextName}`,
      type,
      pos: { x: 0, y: 0, z: 0, ...(init.pos || {}) },
      size,
      quat,
      rot: { x: 0, y: 0, z: 0 },
      // The shape block: hollow, cuts, twist, taper and the rest. It rides on the
      // record the way a region sends it, so editing a shape is editing a number.
      shape: { ...defaultShape(type), ...(init.shape || {}) },
      color: init.color || '#c9d6da',
      alpha: Number.isFinite(init.alpha) ? init.alpha : 1,
      // A named material from the library, or null for colour only.
      material: init.material || null,
      // PBR overrides on top of the material: null means the material's own
      // number, which is what a new prim has and what the panel shows.
      roughness: Number.isFinite(init.roughness) ? init.roughness : null,
      metalness: Number.isFinite(init.metalness) ? init.metalness : null,
      // Physics on means the prim falls: physics.js moves it, everything else
      // stands where it was put.
      physical: !!init.physical,
    };
    o.mesh = createPrimMesh({ type, color: o.color, shape: o.shape });
    o.mesh.name = o.name;
    sync(o);
    objects.push(o);
    nextName++;
    return o;
  }

  // Drop a prim on a surface: the tap gives the point, this puts its base there.
  function add({ type, at, size, color, name }) {
    const dims = { ...defaultSize(type), ...(size || {}) };
    const ground = heightAt(at.x, at.y);
    const z = Math.max(at.z ?? ground, ground) + dims.z / 2;
    return make({ type, pos: { x: at.x, y: at.y, z }, size: dims, color, name });
  }

  function remove(o) {
    const i = objects.indexOf(o);
    if (i < 0) return;
    objects.splice(i, 1);
    o.mesh.parent?.remove(o.mesh);
    o.mesh.material.dispose();
  }

  function clear() {
    for (const o of [...objects]) remove(o);
  }

  function patch(o, props) {
    if (props.name != null) o.name = String(props.name);
    if (props.type && props.type !== o.type) {
      o.type = props.type;
      // Geometry comes from the shared cache, so it is swapped rather than
      // disposed: another prim may still be holding the same buffers.
      o.mesh.geometry = primGeometry(o.type, o.shape);
    }
    if (props.shape) {
      Object.assign(o.shape, props.shape);
      o.mesh.geometry = primGeometry(o.type, o.shape);
    }
    if (props.pos) Object.assign(o.pos, props.pos);
    if (props.size) {
      for (const axis of ['x', 'y', 'z']) {
        if (Number.isFinite(props.size[axis])) o.size[axis] = clampSize(props.size[axis]);
      }
    }
    if (props.rot && !props.quat) o.quat = quatFromRot({ ...o.rot, ...props.rot });
    if (props.quat) o.quat = props.quat.clone();
    if (props.color) o.color = props.color;
    if (Number.isFinite(props.alpha)) o.alpha = THREE.MathUtils.clamp(props.alpha, 0.05, 1);
    if (props.material !== undefined) o.material = props.material || null;
    if (props.roughness !== undefined) {
      o.roughness = Number.isFinite(props.roughness) ? THREE.MathUtils.clamp(props.roughness, 0, 1) : null;
    }
    if (props.metalness !== undefined) {
      o.metalness = Number.isFinite(props.metalness) ? THREE.MathUtils.clamp(props.metalness, 0, 1) : null;
    }
    if (props.physical !== undefined) o.physical = !!props.physical;
    sync(o);
  }

  // The meshes the region you are in is drawing. A hidden region's prims are not
  // there to be picked, tapped or measured.
  function drawn() {
    return objects.filter((o) => o.mesh.parent && o.mesh.parent.visible).map((o) => o.mesh);
  }

  // Closest object under a ray from the camera.
  function pick(raycaster) {
    const meshes = drawn();
    if (!meshes.length) return null;
    const hits = raycaster.intersectObjects(meshes, false);
    return hits.length ? hits[0].object.userData.record || null : null;
  }

  // The point where the ray meets an object's surface, in SL space.
  function pointAt(raycaster) {
    const meshes = drawn();
    if (!meshes.length) return null;
    const hits = raycaster.intersectObjects(meshes, false);
    if (!hits.length) return null;
    const p = toSl(hits[0].point, new THREE.Vector3());
    return { x: p.x, y: p.y, z: p.z };
  }

  function boxOf(records) {
    _box.makeEmpty();
    for (const o of records) _box.expandByObject(o.mesh);
    return _box.isEmpty() ? new THREE.Box3(new THREE.Vector3(), new THREE.Vector3()) : _box;
  }

  function serialize() {
    return objects.map((o) => ({
      id: o.id,
      name: o.name,
      type: o.type,
      pos: { x: o.pos.x, y: o.pos.y, z: o.pos.z },
      size: { x: o.size.x, y: o.size.y, z: o.size.z },
      quat: o.quat.toArray(),
      shape: { ...o.shape },
      color: o.color,
      alpha: o.alpha,
      material: o.material || null,
      roughness: o.roughness ?? null,
      metalness: o.metalness ?? null,
      physical: !!o.physical,
      // A prim's contents are part of the object, the way they are in Second
      // Life: the scripts inside a prim travel with its record.
      contents: (o.contents || []).map((item) => ({ ...item })),
    }));
  }

  function restore(list) {
    if (!Array.isArray(list)) return;
    clear();
    nextName = 1;
    for (const o of list) {
      const rec = make({ ...o, quat: o.quat && o.quat.length === 4 ? new THREE.Quaternion().fromArray(o.quat) : undefined });
      rec.id = o.id || rec.id;
      if (o.name) rec.name = o.name;
      rec.contents = Array.isArray(o.contents) ? o.contents.map((item) => ({ ...item })) : [];
      rec.mesh.name = rec.name;
    }
  }

  function save() {
    try {
      localStorage.setItem(storageKey, JSON.stringify({ v: 2, nextName, objects: serialize() }));
    } catch (err) {
      console.warn('[build] could not save objects', err);
    }
  }

  function load() {
    try {
      const raw = localStorage.getItem(storageKey);
      if (!raw) return false;
      const data = JSON.parse(raw);
      // Scenes written before the world frame kept rotations in three's axes.
      // Turning them into region rotations once keeps the prims themselves.
      if (data.v !== 2) {
        for (const o of data.objects || []) {
          if (Array.isArray(o.quat) && o.quat.length === 4) {
            const q = new THREE.Quaternion().fromArray(o.quat);
            o.quat = new THREE.Quaternion().copy(THREE_TO_SL).multiply(q).multiply(SL_TO_THREE).toArray();
          }
        }
        data.v = 2;
      }
      restore(data.objects || []);
      return objects.length > 0;
    } catch (err) {
      console.warn('[build] could not load objects', err);
      return false;
    }
  }

  return {
    group,
    objects,
    setCell,
    cellOf,
    get cell() {
      return shown;
    },
    add,
    make,
    remove,
    clear,
    patch,
    sync,
    pick,
    pointAt,
    boxOf,
    serialize,
    restore,
    save,
    load,
  };
}
