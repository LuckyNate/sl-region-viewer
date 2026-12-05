import * as THREE from '/vendor/three.module.js';
import { AXIS } from './model.js';

// ---------------------------------------------------------------------------
// The handles.
//
// Three gizmos — move, rotate, scale — drawn in SL axes and sized to the thing
// they edit, but never smaller than a fingertip on the glass, because a handle you
// cannot see is a handle you cannot use. Handles are hit-tested against generous
// invisible geometry: the visible arrow is thin, the thing your finger has to find
// is not.
//
// The drag maths lives here too, so that a transform is a few vectors and an
// angle rather than a subject the editor has to be an expert in.
// ---------------------------------------------------------------------------

const COLOR = { x: '#d7543f', y: '#57a85f', z: '#4d84d6' };
const WHITE = '#eef4f6';
const HOVER = '#ffd34d';

// A handle is sized by the thing it edits. The one guard is a floor: below a
// fingertip's share of what the camera can see at that distance a handle is
// invisible and cannot be caught, so a small prim seen from far away still gets
// a grabbable gizmo. Above the floor there is no ceiling. A big prim seen close
// gets handles that run off the glass, and that is the point: the handles sit on
// the prim's own corners at every scale, and you work with the part that shows.
const SCREEN_MIN = 0.13; // smallest share of the view's half height
const FIT = 1.15; // the handles reach just past the prim's own edge
const LOCAL_MIN = 0.42; // a thin axis never flattens a handle past this

const _v = new THREE.Vector3();
const _v2 = new THREE.Vector3();
const _corner = new THREE.Vector3();
const _inv = new THREE.Quaternion();
const _camDir = new THREE.Vector3();

function mat(color, opts = {}) {
  return new THREE.MeshBasicMaterial({
    color,
    transparent: true,
    opacity: opts.opacity ?? 0.92,
    depthTest: false,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
}

// Anything invisible but touchable: the finger gets a bigger target than the eye.
function hitMat() {
  return new THREE.MeshBasicMaterial({ transparent: true, opacity: 0, depthWrite: false, depthTest: false });
}

function tag(mesh, handle) {
  mesh.userData.handle = handle;
  return mesh;
}

function orient(mesh, dir) {
  mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.clone().normalize());
  return mesh;
}

function addHit(group, geometry, handle, position) {
  const m = new THREE.Mesh(geometry, hitMat());
  if (position) m.position.copy(position);
  m.userData.handle = handle;
  group.add(m);
  return m;
}

export function createGizmo({ scene, viewRect }) {
  // A handle's place on the glass is measured against the world's box, which is
  // the window minus the bands the tools are docked in. A finger's own coordinates
  // are the same space, so a drag and the handle agree even when the world has
  // been pushed up by an open palette.
  const group = new THREE.Group();
  group.name = 'gizmo';
  group.visible = false;
  group.renderOrder = 20;
  scene.add(group);

  let mode = 'translate';
  let spaceQuat = new THREE.Quaternion();
  const handles = [];
  let hovered = null;

  function clear() {
    for (const h of handles.splice(0)) {
      group.remove(h);
      h.traverse?.((c) => c.geometry?.dispose?.());
    }
    for (const child of [...group.children]) group.remove(child);
  }

  // --- move -----------------------------------------------------------------

  function buildTranslate() {
    for (const name of ['x', 'y', 'z']) {
      const a = AXIS[name];
      const color = COLOR[name];
      const handle = { kind: 'axis', axis: name };

      const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, 0.74, 8), mat(color));
      shaft.position.copy(a).multiplyScalar(0.44);
      orient(shaft, a);
      group.add(tag(shaft, handle));

      const tip = new THREE.Mesh(new THREE.ConeGeometry(0.085, 0.2, 14), mat(color));
      tip.position.copy(a).multiplyScalar(0.9);
      orient(tip, a);
      group.add(tag(tip, handle));

      // The finger's target runs the length of the arrow and past its tip, so
      // grabbing it does not depend on landing on the thin shaft.
      addHit(group, new THREE.CylinderGeometry(0.115, 0.115, 0.95, 6), handle, a.clone().multiplyScalar(0.46));
    }

    // Two-axis planes, the squares between the arrows.
    for (const [na, nb] of [['x', 'y'], ['y', 'z'], ['z', 'x']]) {
      const handle = { kind: 'plane', axes: [na, nb] };
      const a = AXIS[na];
      const b = AXIS[nb];
      const normal = new THREE.Vector3().crossVectors(a, b).normalize();
      const quad = new THREE.Mesh(new THREE.PlaneGeometry(0.24, 0.24), mat('#c9d6da', { opacity: 0.5 }));
      quad.position.copy(a).multiplyScalar(0.3).addScaledVector(b, 0.3);
      quad.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), normal);
      group.add(tag(quad, handle));
      addHit(group, new THREE.BoxGeometry(0.32, 0.32, 0.1), handle, quad.position);
    }

    const centre = { kind: 'centre' };
    const ball = new THREE.Mesh(new THREE.SphereGeometry(0.08, 14, 10), mat(WHITE));
    group.add(tag(ball, centre));
    addHit(group, new THREE.SphereGeometry(0.18, 10, 8), centre);
  }

  // --- rotate ---------------------------------------------------------------

  function buildRotate() {
    for (const name of ['x', 'y', 'z']) {
      const a = AXIS[name];
      const handle = { kind: 'ring', axis: name };
      const ring = new THREE.Mesh(new THREE.TorusGeometry(0.85, 0.03, 10, 64), mat(COLOR[name]));
      ring.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), a);
      group.add(tag(ring, handle));
      addHit(group, new THREE.TorusGeometry(0.85, 0.11, 6, 48), handle).quaternion.copy(ring.quaternion);
    }

    const free = { kind: 'sphere' };
    const ball = new THREE.Mesh(new THREE.SphereGeometry(0.15, 16, 12), mat(WHITE, { opacity: 0.85 }));
    group.add(tag(ball, free));
    addHit(group, new THREE.SphereGeometry(0.26, 12, 10), free);
  }

  // --- scale ----------------------------------------------------------------

  function buildScale() {
    const cube = (size, color, handle, pos) => {
      const m = new THREE.Mesh(new THREE.BoxGeometry(size, size, size), mat(color));
      m.position.copy(pos);
      group.add(tag(m, handle));
      addHit(group, new THREE.BoxGeometry(size * 2, size * 2, size * 2), handle, pos);
    };

    for (const name of ['x', 'y', 'z']) {
      for (const sign of [1, -1]) {
        cube(0.15, COLOR[name], { kind: 'face', axes: [name] }, AXIS[name].clone().multiplyScalar(0.85 * sign));
      }
    }

    for (const [na, nb] of [['x', 'y'], ['y', 'z'], ['z', 'x']]) {
      for (const sa of [1, -1]) {
        for (const sb of [1, -1]) {
          const pos = AXIS[na].clone().multiplyScalar(0.8 * sa).addScaledVector(AXIS[nb], 0.8 * sb);
          cube(0.12, WHITE, { kind: 'edge', axes: [na, nb] }, pos);
        }
      }
    }

    for (const sx of [1, -1]) {
      for (const sy of [1, -1]) {
        for (const sz of [1, -1]) {
          const pos = AXIS.x.clone().multiplyScalar(0.8 * sx)
            .addScaledVector(AXIS.y, 0.8 * sy)
            .addScaledVector(AXIS.z, 0.8 * sz);
          cube(0.16, WHITE, { kind: 'corner', axes: ['x', 'y', 'z'] }, pos);
        }
      }
    }
  }

  function setMode(next) {
    mode = next;
    clear();
    if (mode === 'rotate') buildRotate();
    else if (mode === 'scale') buildScale();
    else buildTranslate();
    for (const child of group.children) {
      if (!child.material) continue;
      child.material.depthTest = false;
      child.renderOrder = 20;
      if (child.userData.handle && child.userData.baseColor === undefined) {
        child.userData.baseColor = child.material.color.getHex();
      }
      handles.push(child);
    }
  }

  function setSpace(quat) {
    if (quat) spaceQuat.copy(quat);
    group.quaternion.copy(spaceQuat);
  }

  function place(origin, quat, visible) {
    if (quat) setSpace(quat);
    group.position.copy(origin);
    group.quaternion.copy(spaceQuat);
    group.visible = visible;
  }

  // How far the working context reaches along each of the gizmo's own axes. The
  // box is the selection's, in world axes; turning its corners into the gizmo's
  // frame gives the prim's own half extents when the frame is the prim's, and
  // the world-aligned ones when it is not.
  function halfExtents(box, origin, quat) {
    if (!box) return { x: 0, y: 0, z: 0 };
    _inv.copy(quat).invert();
    let x = 0;
    let y = 0;
    let z = 0;
    for (let i = 0; i < 8; i++) {
      _corner
        .set(i & 1 ? box.max.x : box.min.x, i & 2 ? box.max.y : box.min.y, i & 4 ? box.max.z : box.min.z)
        .sub(origin)
        .applyQuaternion(_inv);
      x = Math.max(x, Math.abs(_corner.x));
      // The handles' y runs along the frame's -z, its z along the frame's +y.
      y = Math.max(y, Math.abs(_corner.z));
      z = Math.max(z, Math.abs(_corner.y));
    }
    return { x, y, z };
  }

  // Match the working context. The handles reach as far as the selection does —
  // lifted only to the fingertip floor — so they stay on the prim's own edges
  // however far in or out the camera is, and in local axes each one is stretched
  // to the prim's own proportions — a long slab gets a long gizmo, a plate a flat
  // one — rather than a sphere drawn round everything.
  function resize(camera, origin, box, quat, useAxes) {
    const d = camera.position.distanceTo(origin);
    const halfView = Math.max(0.05, d * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)));
    const half = halfExtents(box, origin, quat);
    const widest = Math.max(half.x, half.y, half.z);
    const unit = Math.max(Math.max(widest, 0.02) * FIT, halfView * SCREEN_MIN);
    const share = (extent) =>
      useAxes && widest > 1e-4 ? THREE.MathUtils.clamp(extent / widest, LOCAL_MIN, 1) : 1;
    const units = {
      x: unit * share(half.x),
      y: unit * share(half.y),
      z: unit * share(half.z),
    };
    // Scale is in the group's own coordinates, where the y handle is drawn along
    // -z and the z handle along +y.
    group.scale.set(units.x, units.z, units.y);
    return units;
  }

  function pick(raycaster) {
    if (!group.visible) return null;
    // Handles rebuilt this frame have no world matrix yet; without this a press
    // that lands in the same frame as a mode switch hits nothing at all.
    group.updateMatrixWorld(true);
    const hits = raycaster.intersectObject(group, true);
    for (const hit of hits) {
      const handle = hit.object.userData.handle;
      if (handle) return { handle, point: hit.point.clone() };
    }
    return null;
  }

  function highlight(handle) {
    for (const child of group.children) {
      if (child.userData.baseColor === undefined) continue;
      child.material.color.setHex(child.userData.baseColor);
    }
    hovered = handle;
    if (!handle) return;
    for (const child of group.children) {
      const h = child.userData.handle;
      if (!h || child.userData.baseColor === undefined) continue;
      const same =
        h.kind === handle.kind &&
        h.axis === handle.axis &&
        String(h.axes || '') === String(handle.axes || '');
      if (same) child.material.color.set(HOVER);
    }
  }

  return { group, setMode, setSpace, place, resize, pick, highlight, get mode() { return mode; } };
}

// ---------------------------------------------------------------------------
// Dragging a handle.
//
// beginDrag captures what the gesture started against, and the returned read()
// answers, for any later ray, how far and which way the finger has moved since.
// ---------------------------------------------------------------------------

const _plane = new THREE.Plane();
const _hit = new THREE.Vector3();

function axisVector(name, quat) {
  return AXIS[name].clone().applyQuaternion(quat).normalize();
}

function planeThrough(point, normal) {
  return new THREE.Plane().setFromNormalAndCoplanarPoint(normal.clone().normalize(), point);
}

// Which side of the centre a handle was grabbed on. Pulling a handle away from
// the middle has to grow the prim whichever side it was grabbed on, so the faces
// and corners on the negative sides need their pull turned the right way round.
function sideOf(origin, point, dir) {
  return point.clone().sub(origin).dot(dir) < 0 ? -1 : 1;
}

function basisFor(axis) {
  const u = Math.abs(axis.y) > 0.9 ? new THREE.Vector3(1, 0, 0) : new THREE.Vector3(0, 1, 0);
  const v = new THREE.Vector3().crossVectors(axis, u).normalize();
  u.crossVectors(v, axis).normalize();
  return { u, v };
}

export function beginDrag({ handle, ray, camera, origin, spaceQuat, units, screen, rect }) {
  camera.getWorldDirection(_camDir);
  // Each handle has its own reach now, so a drag is read against the reach of
  // the axis it was grabbed on, not one number for all six directions.
  const reach = {
    x: units?.x ?? units ?? 1,
    y: units?.y ?? units ?? 1,
    z: units?.z ?? units ?? 1,
  };
  const unitOf = (...names) =>
    names.length ? names.reduce((sum, n) => sum + (reach[n] ?? 1), 0) / names.length : (reach.x + reach.y + reach.z) / 3;
  const drag = {
    kind: handle.kind,
    axes: handle.axes,
    axis: handle.axis,
    origin: origin.clone(),
    spaceQuat: spaceQuat.clone(),
    unit: unitOf(),
  };

  if (handle.kind === 'axis' || handle.kind === 'face') {
    drag.unit = unitOf(handle.axis || handle.axes[0]);
    const a = axisVector(handle.axis || handle.axes[0], spaceQuat);
    const n = new THREE.Vector3().crossVectors(a, new THREE.Vector3().crossVectors(_camDir, a));
    if (n.lengthSq() < 1e-6) n.copy(_camDir);
    drag.plane = planeThrough(origin, n);
    if (!ray.intersectPlane(drag.plane, _hit)) return null;
    drag.start = _hit.clone();
    drag.axisVec = a;
    if (handle.kind === 'face') drag.signs = [sideOf(origin, drag.start, a)];
  } else if (handle.kind === 'plane' || handle.kind === 'edge') {
    drag.unit = unitOf(...handle.axes);
    const [na, nb] = handle.axes;
    const a = axisVector(na, spaceQuat);
    const b = axisVector(nb, spaceQuat);
    const n = new THREE.Vector3().crossVectors(a, b).normalize();
    if (n.dot(_camDir) > 0) n.negate();
    drag.plane = planeThrough(origin, n);
    if (!ray.intersectPlane(drag.plane, _hit)) return null;
    drag.start = _hit.clone();
    drag.axisVecs = [a, b];
    if (handle.kind === 'edge') drag.signs = [sideOf(origin, drag.start, a), sideOf(origin, drag.start, b)];
  } else if (handle.kind === 'centre' || handle.kind === 'sphere') {
    drag.plane = planeThrough(origin, _camDir.clone());
    if (!ray.intersectPlane(drag.plane, _hit)) return null;
    drag.start = _hit.clone();
    drag.right = new THREE.Vector3().crossVectors(_camDir, new THREE.Vector3(0, 1, 0));
    if (drag.right.lengthSq() < 1e-6) drag.right.set(1, 0, 0);
    drag.right.normalize();
    drag.up = new THREE.Vector3().crossVectors(drag.right, _camDir).normalize();
  } else if (handle.kind === 'ring') {
    drag.unit = unitOf(handle.axis);
    const a = axisVector(handle.axis, spaceQuat);
    drag.axisVec = a;
    drag.plane = planeThrough(origin, a);
    drag.basis = basisFor(a);
    // A ring seen edge-on cannot be dragged by where it is hit: the ray lies in
    // its own plane and the maths falls apart. So a ring is turned by the angle
    // of the finger around the gizmo on screen, which works from every angle.
    const p = origin.clone().project(camera);
    const box = rect;
    drag.screenCentre = {
      x: box.left + (p.x * 0.5 + 0.5) * box.width,
      y: box.top + (-p.y * 0.5 + 0.5) * box.height,
    };
    const s = screen || drag.screenCentre;
    drag.screen0 = Math.atan2(-(s.y - drag.screenCentre.y), s.x - drag.screenCentre.x);
    // Which way round the axis is seen. A ring turned clockwise on the glass has
    // to turn the object clockwise; a positive turn about an axis is clockwise
    // seen from behind it and anti-clockwise seen from in front, so the finger's
    // screen angle is flipped when the axis points at the camera.
    drag.facing = a.dot(_camDir) < 0 ? -1 : 1;
    drag.angle0 = 0;
    if (ray.intersectPlane(drag.plane, _hit)) {
      const d = _hit.clone().sub(origin);
      drag.angle0 = Math.atan2(d.dot(drag.basis.v), d.dot(drag.basis.u));
    }
  } else if (handle.kind === 'corner') {
    drag.unit = unitOf('x', 'y', 'z');
    drag.plane = planeThrough(origin, _camDir.clone());
    if (!ray.intersectPlane(drag.plane, _hit)) return null;
    drag.start = _hit.clone();
    drag.axisVecs = ['x', 'y', 'z'].map((n) => axisVector(n, spaceQuat));
    drag.signs = drag.axisVecs.map((v) => sideOf(origin, drag.start, v));
  } else {
    return null;
  }

  drag.read = (nextRay, nextScreen) => {
    const out = {
      kind: drag.kind,
      axes: drag.axes,
      axis: drag.axis,
      delta: new THREE.Vector3(),
      angle: 0,
      axisVec: drag.axisVec,
      factor: 1,
      freeX: 0,
      freeY: 0,
    };
    if (!nextRay.intersectPlane(drag.plane, _hit)) return out;

    if (drag.kind === 'axis' || drag.kind === 'face') {
      const sign = drag.signs ? drag.signs[0] : 1;
      const t = _hit.clone().sub(drag.start).dot(drag.axisVec) * sign;
      out.delta.copy(drag.axisVec).multiplyScalar(t);
      out.factor = 1 + t / (0.85 * drag.unit);
    } else if (drag.kind === 'plane' || drag.kind === 'edge') {
      const d = _hit.clone().sub(drag.start);
      out.delta.copy(d);
      const t = drag.axisVecs.reduce((sum, v, i) => sum + d.dot(v) * (drag.signs ? drag.signs[i] : 1), 0) / drag.axisVecs.length;
      out.factor = 1 + t / (0.8 * drag.unit);
    } else if (drag.kind === 'centre') {
      out.delta.copy(_hit).sub(drag.start);
    } else if (drag.kind === 'ring') {
      if (nextScreen && drag.screenCentre) {
        const now = Math.atan2(
          -(nextScreen.y - drag.screenCentre.y),
          nextScreen.x - drag.screenCentre.x
        );
        const turn = drag.facing * (drag.screen0 - now);
        out.angle = Math.atan2(Math.sin(turn), Math.cos(turn));
      } else {
        const d = _hit.clone().sub(drag.origin);
        const angle = Math.atan2(d.dot(drag.basis.v), d.dot(drag.basis.u)) - drag.angle0;
        out.angle = Math.atan2(Math.sin(angle), Math.cos(angle));
      }
    } else if (drag.kind === 'sphere') {
      const d = _hit.clone().sub(drag.start);
      out.freeX = d.dot(drag.right) / drag.unit;
      out.freeY = d.dot(drag.up) / drag.unit;
      out.right = drag.right;
      out.up = drag.up;
    } else if (drag.kind === 'corner') {
      const d = _hit.clone().sub(drag.start);
      const t = drag.axisVecs.reduce((sum, v, i) => sum + d.dot(v) * drag.signs[i], 0) / 3;
      out.delta.copy(d);
      out.factor = 1 + t / (0.8 * drag.unit);
    }
    return out;
  };

  return drag;
}
