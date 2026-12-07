import * as THREE from '/vendor/three.module.js';
import { toSl, toThree, toThreeQuat } from '../world/coords.js';
import { createBuildCamera } from './camera.js';
import { createGestures } from './gestures.js';
import { beginDrag, createGizmo } from './gizmo.js';
import { clampSize, linkRefusal } from './limits.js';
import { createModel } from './model.js';
import { createBuildUI } from './ui.js';

// ---------------------------------------------------------------------------
// Build mode.
//
// The whole editor: what is selected, which handle is being dragged, what a long
// press means, and what undo remembers. It is the only module that changes an
// object, and every way of changing one — handles, property panel, menu — comes
// through it, so the picture, the numbers and the history cannot drift apart.
//
// Gestures arrive already classified (gestures.js); this file decides what they
// mean. The camera is its own module (camera.js) and the handles are their own
// (gizmo.js), because both are worth reading without the editor in the way.
// ---------------------------------------------------------------------------

const SETTINGS_KEY = 'slviewer.build.settings.v1';
const MODE_CYCLE = ['translate', 'rotate', 'scale'];

const DEFAULT_STATE = {
  tool: 'select',
  mode: 'translate',
  modifiers: {
    multi: false,
    copy: false,
    snap: true,
    center: false,
    uniform: false,
    uv: false,
    linked: false,
    face: false,
  },
  space: 'world',
  snap: { translate: 0.25, rotate: 15, scale: 0.05 },
  prim: 'box',
  keep: false,
  propsTab: 'transform',
};

const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);
const snapTo = (v, step) => (step > 0 ? Math.round(v / step) * step : v);
const fmt = (v) => (Math.abs(v) < 0.005 ? '0.00' : v.toFixed(2));

const _center = new THREE.Vector3();
const _mat = new THREE.Matrix4();
const _identity = new THREE.Quaternion();
const _q = new THREE.Quaternion();
const _q2 = new THREE.Quaternion();
const _v = new THREE.Vector3();

export function createBuild({ canvas, camera, scene, world, terrain, hud, agent, heightAt, waterHeight, materials = null }) {
  const model = createModel({ frame: world || scene, heightAt, waterHeight, materials });
  model.load();

  const cam = createBuildCamera({ camera, heightAt, waterHeight });

  const saved = loadSettings();
  const state = {
    active: false,
    tool: saved.tool || DEFAULT_STATE.tool,
    mode: saved.mode || DEFAULT_STATE.mode,
    modifiers: { ...DEFAULT_STATE.modifiers, ...(saved.modifiers || {}) },
    space: saved.space || DEFAULT_STATE.space,
    snap: { ...DEFAULT_STATE.snap, ...(saved.snap || {}) },
    prim: saved.prim || DEFAULT_STATE.prim,
    keep: !!saved.keep,
    propsTab: saved.propsTab || DEFAULT_STATE.propsTab,
  };
  cam.restore(saved.cam);

  let propsOpen = false;
  // How far each handle reaches, in world units: set each frame from the
  // selection's own size, so one drag reads the same against any prim.
  let units = { x: 1, y: 1, z: 1 };
  let dragState = null;
  let orbitDrag = null;
  let marquee = null;
  let commitTimer = 0;
  let lastDragInfo = null;

  const helpers = new THREE.Group();
  helpers.name = 'selection';
  scene.add(helpers);

  // The world's box on the glass. Build mode docks its tools in bands the world
  // does not extend into, so this is what screen points and handle positions are
  // measured against — never the window.
  function viewRect() {
    return canvas.getBoundingClientRect();
  }

  const gizmo = createGizmo({ scene, viewRect });
  gizmo.setMode(state.mode);

  const raycaster = new THREE.Raycaster();
  const ndc = new THREE.Vector2();

  const selection = [];
  const undoStack = [];
  const redoStack = [];
  let current = JSON.stringify(model.serialize());

  // -------------------------------------------------------------------------
  // Settings and history.
  // -------------------------------------------------------------------------

  function loadSettings() {
    try {
      const raw = localStorage.getItem(SETTINGS_KEY);
      return raw ? JSON.parse(raw) : {};
    } catch {
      return {};
    }
  }

  function saveSettings() {
    try {
      localStorage.setItem(
        SETTINGS_KEY,
        JSON.stringify({
          tool: state.tool,
          mode: state.mode,
          modifiers: state.modifiers,
          space: state.space,
          snap: state.snap,
          prim: state.prim,
          keep: state.keep,
          propsTab: state.propsTab,
          cam: cam.serialize(),
        })
      );
    } catch (err) {
      console.warn('[build] could not save settings', err);
    }
  }

  function syncUI() {
    ui.sync({
      tool: state.tool,
      mode: state.mode,
      modifiers: state.modifiers,
      space: state.space,
      snap: state.snap,
      prim: state.prim,
      keep: state.keep,
      propsTab: state.propsTab,
      propsOpen,
      canUndo: undoStack.length > 0,
      canRedo: redoStack.length > 0,
    });
  }

  function commit() {
    const next = JSON.stringify(model.serialize());
    if (next === current) return;
    clearTimeout(commitTimer);
    commitTimer = 0;
    undoStack.push(current);
    if (undoStack.length > 40) undoStack.shift();
    redoStack.length = 0;
    current = next;
    model.save();
    syncUI();
  }

  // Colour and transparency arrive as a stream of input events; one history
  // entry for the whole drag of the slider, not fifty.
  function commitSoon() {
    clearTimeout(commitTimer);
    commitTimer = setTimeout(commit, 500);
  }

  function restoreSnapshot(data) {
    // Restoring rebuilds every mesh, so the records in the selection are new
    // objects: they are found again by id, not by identity.
    const ids = selection.map((o) => o.id);
    model.restore(JSON.parse(data));
    const kept = ids.map((id) => model.objects.find((o) => o.id === id)).filter(Boolean);
    selection.length = 0;
    selection.push(...kept);
    current = data;
    model.save();
    rebuildHelpers();
    refreshGizmo();
    if (propsOpen) ui.showProps(selection);
    syncUI();
  }

  function undo() {
    const prev = undoStack.pop();
    if (prev === undefined) return;
    redoStack.push(current);
    restoreSnapshot(prev);
    hud.toast('undo');
  }

  function redo() {
    const next = redoStack.pop();
    if (next === undefined) return;
    undoStack.push(current);
    restoreSnapshot(next);
    hud.toast('redo');
  }

  // -------------------------------------------------------------------------
  // Selection.
  // -------------------------------------------------------------------------

  function rebuildHelpers() {
    for (const h of [...helpers.children]) {
      helpers.remove(h);
      h.geometry.dispose();
      h.material.dispose();
    }
    if (!state.active) return;
    for (const o of selection) {
      const box = new THREE.BoxHelper(o.mesh, 0x9fd3c7);
      box.material.depthTest = false;
      box.renderOrder = 19;
      helpers.add(box);
    }
  }

  // A record holds its rotation in region axes, which is what the picture uses.
  // Handles are drawn in the scene's axes, so the turn is applied once here.
  const _spaceQuat = new THREE.Quaternion();
  const _axisSl = new THREE.Vector3();

  function spaceQuat() {
    if (state.space === 'world') return _identity;
    const ref = state.space === 'reference' ? state.reference || selection[selection.length - 1] : selection[0];
    return ref ? toThreeQuat(ref.quat, _spaceQuat) : _identity;
  }

  function refreshGizmo() {
    const show = state.active && selection.length > 0 && state.tool !== 'create';
    gizmo.group.visible = show;
    if (!show) return;
    const box = model.boxOf(selection);
    box.getCenter(_center);
    const quat = spaceQuat();
    gizmo.place(_center, quat, true);
    // The handles are drawn for the camera and sized for the selection: local
    // axes also stretch each handle to the prim's own proportions.
    units = gizmo.resize(camera, _center, box, quat, state.space !== 'world');
  }

  function setSelection(records) {
    selection.length = 0;
    selection.push(...records);
    rebuildHelpers();
    refreshGizmo();
    if (propsOpen) ui.showProps(selection);
    syncUI();
  }

  // A linked assembly is one thing to the hand unless Linked mode says otherwise.
  function expand(record) {
    if (state.modifiers.linked || !record.linkId) return [record];
    return model.objects.filter((o) => o.linkId === record.linkId);
  }

  // -------------------------------------------------------------------------
  // What a tap means.
  // -------------------------------------------------------------------------

  function setRay(x, y) {
    const box = viewRect();
    ndc.set(((x - box.left) / box.width) * 2 - 1, -((y - box.top) / box.height) * 2 + 1);
    raycaster.setFromCamera(ndc, camera);
  }

  function tap(x, y) {
    setRay(x, y);
    ui.hideMenu();

    if (state.tool === 'create') {
      place(x, y);
      return;
    }

    const hit = model.pick(raycaster);
    if (!hit) {
      if (!state.modifiers.multi) setSelection([]);
      return;
    }

    const group = expand(hit);

    if (state.modifiers.multi) {
      const all = group.every((o) => selection.includes(o));
      if (all) setSelection(selection.filter((o) => !group.includes(o)));
      else setSelection([...selection, ...group.filter((o) => !selection.includes(o))]);
      return;
    }

    // Already selected: leave it, because a second tap may be a double-tap and a
    // double-tap must not disturb the selection.
    if (group.every((o) => selection.includes(o))) return;
    setSelection(group);
  }

  function doubleTap(x, y) {
    setRay(x, y);
    const hit = model.pick(raycaster);
    if (!hit || !selection.includes(hit)) return;
    const next = MODE_CYCLE[(MODE_CYCLE.indexOf(state.mode) + 1) % MODE_CYCLE.length];
    setMode(next);
    state.tool = next;
    saveSettings();
    syncUI();
    hud.toast(next === 'translate' ? 'move' : next);
  }

  function longPress(x, y) {
    setRay(x, y);
    const hit = model.pick(raycaster);
    if (!hit) {
      // Empty space: the creation menu.
      setTool('create');
      return;
    }
    const group = expand(hit);
    if (!group.every((o) => selection.includes(o))) setSelection(group);
    openMenu();
  }

  // -------------------------------------------------------------------------
  // Modes.
  // -------------------------------------------------------------------------

  function setMode(mode) {
    state.mode = mode;
    gizmo.setMode(mode);
    saveSettings();
    refreshGizmo();
    syncUI();
  }

  function setTool(tool) {
    state.tool = tool;
    if (MODE_CYCLE.includes(tool)) {
      state.mode = tool;
      gizmo.setMode(tool);
    }
    if (tool === 'edit') {
      propsOpen = true;
      ui.showProps(selection);
    }
    if (tool === 'create') {
      propsOpen = false;
      ui.showProps([]);
      ui.toastPrim(state.prim);
    }
    saveSettings();
    refreshGizmo();
    syncUI();
  }

  function toggleModifier(id) {
    state.modifiers[id] = !state.modifiers[id];
    saveSettings();
    syncUI();
  }

  function cycleSpace() {
    state.space = state.space === 'world' ? 'local' : state.space === 'local' ? 'reference' : 'world';
    hud.toast(`${state.space} axes`);
    saveSettings();
    refreshGizmo();
    syncUI();
  }

  function toggleSnap() {
    state.modifiers.snap = !state.modifiers.snap;
    saveSettings();
    syncUI();
  }

  // -------------------------------------------------------------------------
  // Creating.
  // -------------------------------------------------------------------------

  function place(x, y) {
    setRay(x, y);
    let at = null;

    if (terrain) {
      // The ground is a group of chunks with more arriving as you walk, so the
      // ray goes through the group rather than at one mesh.
      const hits = raycaster.intersectObject(terrain, true);
      if (hits.length) {
        const p = toSl(hits[0].point, new THREE.Vector3());
        at = { x: p.x, y: p.y, z: p.z };
      }
    }
    if (!at) at = model.pointAt(raycaster);
    if (!at) return;

    const record = model.add({ type: state.prim, at });
    if (!state.keep) {
      state.tool = 'select';
      saveSettings();
    }
    setSelection([record]);
    commit();
    syncUI();
    hud.toast(`${record.name} placed`);
  }

  function duplicateOf(o) {
    return model.make({
      type: o.type,
      pos: { x: o.pos.x + 0.5, y: o.pos.y + 0.5, z: o.pos.z },
      size: { ...o.size },
      quat: o.quat.clone(),
      shape: { ...o.shape },
      name: `${o.name} copy`,
      color: o.color,
      alpha: o.alpha,
    });
  }

  // -------------------------------------------------------------------------
  // Multi + drag on empty space: a rectangle, and everything inside it joins the
  // selection. The rectangle is drawn as it is dragged, because a selection you
  // cannot see is a guess.
  // -------------------------------------------------------------------------

  function startMarquee(x, y) {
    const el = document.getElementById('build-marquee');
    if (!el) return;
    marquee = { x0: x, y0: y, x, y, el };
    el.hidden = false;
    drawMarquee();
  }

  function drawMarquee() {
    if (!marquee) return;
    const { x0, y0, x, y, el } = marquee;
    el.style.left = `${Math.min(x0, x)}px`;
    el.style.top = `${Math.min(y0, y)}px`;
    el.style.width = `${Math.abs(x - x0)}px`;
    el.style.height = `${Math.abs(y - y0)}px`;
  }

  function moveMarquee(x, y) {
    if (!marquee) return;
    marquee.x = x;
    marquee.y = y;
    drawMarquee();
  }

  function endMarquee() {
    if (!marquee) return;
    const { x0, y0, x, y, el } = marquee;
    const left = Math.min(x0, x);
    const right = Math.max(x0, x);
    const top = Math.min(y0, y);
    const bottom = Math.max(y0, y);
    el.hidden = true;
    marquee = null;
    if (right - left < 6 && bottom - top < 6) return;

    const inside = [];
    const box = viewRect();
    for (const o of model.objects) {
      o.mesh.getWorldPosition(_v).project(camera);
      const sx = box.left + (_v.x * 0.5 + 0.5) * box.width;
      const sy = box.top + (-_v.y * 0.5 + 0.5) * box.height;
      if (sx >= left && sx <= right && sy >= top && sy <= bottom) inside.push(o);
    }
    if (!inside.length) return;
    setSelection([...new Set([...selection, ...inside])]);
  }

  // -------------------------------------------------------------------------
  // Dragging a handle.
  // -------------------------------------------------------------------------

  function startTransform(handle, x, y) {
    setRay(x, y);
    const box = model.boxOf(selection);
    const origin = box.getCenter(new THREE.Vector3());
    const quat = spaceQuat().clone();
    // The world's box on the glass goes with the drag: a ring is turned by the
    // angle of the finger round the gizmo on screen, and that angle is measured
    // from the handle's own place in the same box.
    const drag = beginDrag({
      handle,
      ray: raycaster.ray,
      camera,
      origin,
      spaceQuat: quat,
      units,
      screen: { x, y },
      rect: viewRect(),
    });
    if (!drag) {
      lastDragInfo = { event: 'beginDrag-null', handle };
      return false;
    }
    lastDragInfo = { event: 'start', handle };

    const originals = selection.slice();
    let records = originals;
    let created = [];

    // Copy duplicates once, on the next translation, then switches itself off.
    if (state.modifiers.copy && (handle.kind === 'axis' || handle.kind === 'plane' || handle.kind === 'centre')) {
      created = originals.map(duplicateOf);
      records = created;
      state.modifiers.copy = false;
      setSelection(created);
      hud.toast('copied');
    }

    // A prim in the hand is not falling: physics.js leaves a held prim alone
    // until the handle is let go, so dragging a physical prim does not fight
    // with gravity for it.
    for (const o of records) o.held = true;

    dragState = {
      handle,
      drag,
      origin,
      screen: { x, y },
      created,
      originals,
      records: records.map((o) => ({ o, pos: { ...o.pos }, size: { ...o.size }, quat: o.quat.clone() })),
    };
    gizmo.highlight(handle);
    saveSettings();
    return true;
  }

  function applyTransform(screen) {
    const st = dragState;
    const d = st.drag.read(raycaster.ray, screen || st.screen);
    const snapping = state.modifiers.snap;
    lastDragInfo = { event: 'apply', kind: d.kind, axes: d.axes, axis: d.axis, factor: d.factor, angle: d.angle };

    if (state.mode === 'rotate') {
      let done = false;
      if (d.kind === 'ring' && d.axisVec) {
        let angle = d.angle;
        if (snapping) angle = THREE.MathUtils.degToRad(snapTo(THREE.MathUtils.radToDeg(angle), state.snap.rotate));
        // The ring turned about a handle's axis; the record turns about the
        // region axis in the same direction.
        _q.setFromAxisAngle(toSl(d.axisVec, _axisSl), angle);
        for (const s of st.records) {
          s.o.quat.copy(_q).multiply(s.quat);
          model.sync(s.o);
        }
        ui.showHint(`${snapTo(THREE.MathUtils.radToDeg(angle), snapping ? state.snap.rotate : 0.1).toFixed(0)}°`);
        done = true;
      } else if (d.kind === 'sphere' && d.right && d.up) {
        _q.setFromAxisAngle(toSl(d.right, _axisSl), d.freeX);
        _q2.setFromAxisAngle(toSl(d.up, _axisSl), d.freeY).multiply(_q);
        for (const s of st.records) {
          s.o.quat.copy(_q2).multiply(s.quat);
          model.sync(s.o);
        }
        ui.showHint('free rotate');
        done = true;
      }
      if (done) rebuildHelpers();
      return;
    }

    if (state.mode === 'scale') {
      const factor = d.factor;
      const axes =
        state.modifiers.uniform || d.kind === 'corner'
          ? ['x', 'y', 'z']
          : d.axes && d.axes.length
            ? d.axes
            : [d.axis];

      // Scaling around the selection's centre moves the members as well as their
      // sizes, which is what makes a group shrink towards one point.
      const centroid = new THREE.Vector3();
      if (st.records.length > 1) {
        for (const s of st.records) centroid.add(_v.set(s.pos.x, s.pos.y, s.pos.z));
        centroid.divideScalar(st.records.length);
      }

      for (const s of st.records) {
        for (const axis of axes) {
          let next = s.size[axis] * factor;
          if (snapping) next = snapTo(next, state.snap.scale);
          // A handle dragged past the limit stops at it, the way a slider does.
          s.o.size[axis] = clampSize(next);
        }
        if (state.modifiers.center && st.records.length > 1) {
          const base = _v.set(s.pos.x, s.pos.y, s.pos.z).sub(centroid);
          const scaled = base.clone();
          if (axes.includes('x')) scaled.x *= factor;
          if (axes.includes('y')) scaled.y *= factor;
          if (axes.includes('z')) scaled.z *= factor;
          s.o.pos.x = centroid.x + scaled.x;
          s.o.pos.y = centroid.y + scaled.y;
          s.o.pos.z = centroid.z + scaled.z;
        }
        model.sync(s.o);
      }
      ui.showHint(`${axes.join('')} × ${factor.toFixed(2)}`);
      rebuildHelpers();
      return;
    }

    // Translate.
    let dx = d.delta.x;
    let dy = -d.delta.z;
    let dz = d.delta.y;
    if (snapping) {
      dx = snapTo(dx, state.snap.translate);
      dy = snapTo(dy, state.snap.translate);
      dz = snapTo(dz, state.snap.translate);
    }
    for (const s of st.records) {
      s.o.pos.x = s.pos.x + dx;
      s.o.pos.y = s.pos.y + dy;
      s.o.pos.z = s.pos.z + dz;
      model.sync(s.o);
    }
    ui.showHint(`x ${fmt(dx)}  y ${fmt(dy)}  z ${fmt(dz)}`);
    rebuildHelpers();
  }

  function finishTransform(cancelled) {
    if (!dragState) return;
    const st = dragState;
    dragState = null;
    for (const s of st.records) s.o.held = false;
    gizmo.highlight(null);
    ui.showHint('');

    if (cancelled) {
      for (const s of st.records) {
        if (st.created.includes(s.o)) continue;
        Object.assign(s.o.pos, s.pos);
        Object.assign(s.o.size, s.size);
        s.o.quat.copy(s.quat);
        model.sync(s.o);
      }
      if (st.created.length) {
        for (const o of st.created) model.remove(o);
        setSelection(st.originals);
      }
    } else {
      commit();
    }

    rebuildHelpers();
    refreshGizmo();
    syncUI();
  }

  // -------------------------------------------------------------------------
  // The context menu and its actions.
  // -------------------------------------------------------------------------

  function focusSelection() {
    if (!selection.length) return;
    const box = model.boxOf(selection);
    const centre = box.getCenter(new THREE.Vector3());
    const radius = box.getSize(new THREE.Vector3()).length() / 2;
    cam.focusOn(centre, Math.max(radius, 0.6));
  }

  function duplicateSelection() {
    if (!selection.length) return;
    const copies = selection.map(duplicateOf);
    setSelection(copies);
    commit();
    hud.toast(`${copies.length} copied`);
  }

  function linkSelection() {
    if (selection.length < 2) return;
    // The region's own rules, answered before the link is made rather than
    // discovered afterwards: how many prims one linkset holds and how far apart
    // their centres may be. A refusal says what was measured.
    const refusal = linkRefusal(selection);
    if (refusal) {
      // The toast sits under the tool rows, where build mode cannot be read, so
      // the refusal goes in the hint line over the world as well.
      hud.toast(refusal);
      ui.showHint(refusal);
      return;
    }
    const id = `link-${Date.now().toString(36)}`;
    for (const o of selection) o.linkId = id;
    commit();
    hud.toast(`linked ${selection.length}`);
  }

  function unlinkSelection() {
    const ids = new Set(selection.map((o) => o.linkId).filter(Boolean));
    if (!ids.size) return;
    for (const o of model.objects) if (ids.has(o.linkId)) delete o.linkId;
    commit();
    hud.toast('unlinked');
  }

  function deleteSelection() {
    if (!selection.length) return;
    const n = selection.length;
    for (const o of selection) model.remove(o);
    setSelection([]);
    commit();
    hud.toast(`${n} deleted`);
  }

  function openMenu() {
    ui.showMenu([
      {
        label: 'Edit properties',
        action: () => {
          propsOpen = true;
          setTool('edit');
          ui.showProps(selection);
        },
      },
      { label: 'Focus camera', action: focusSelection },
      { label: 'Duplicate', action: duplicateSelection },
      { label: 'Link selection', action: linkSelection, disabled: selection.length < 2 },
      { label: 'Unlink', action: unlinkSelection, disabled: !selection.some((o) => o.linkId) },
      { label: 'Take into inventory', action: () => hud.toast('inventory is not wired to the region yet') },
      { label: 'Delete', action: deleteSelection },
    ]);
  }

  // -------------------------------------------------------------------------
  // The property panel.
  // -------------------------------------------------------------------------

  function onField({ tab, key, axis, value, live }) {
    if (!selection.length) return;
    for (const o of selection) {
      if (key === 'name') model.patch(o, { name: String(value) });
      else if (key === 'type') model.patch(o, { type: String(value) });
      else if (key === 'color') model.patch(o, { color: String(value) });
      else if (key === 'alpha') model.patch(o, { alpha: Number(value) });
      else if (key === 'material') model.patch(o, { material: value || null });
      else if (key === 'roughness') model.patch(o, { roughness: Number(value) });
      else if (key === 'metalness') model.patch(o, { metalness: Number(value) });
      else if (key === 'physical') model.patch(o, { physical: !!value });
      else if (key === 'shape') model.patch(o, { shape: { [axis]: Number(value) } });
      else if (key === 'pos') model.patch(o, { pos: { [axis]: Number(value) } });
      else if (key === 'rot') model.patch(o, { rot: { [axis]: Number(value) } });
      else if (key === 'size') model.patch(o, { size: { [axis]: clampSize(value) } });
    }
    rebuildHelpers();
    refreshGizmo();
    // A slider being dragged reports live: the picture follows the thumb, and the
    // panel is left alone so the control is not rebuilt under the finger.
    if (key === 'color' || key === 'alpha' || key === 'roughness' || key === 'metalness' || live) commitSoon();
    else commit();
    if (!live) ui.showProps(selection);
  }

  // -------------------------------------------------------------------------
  // Furniture callbacks.
  // -------------------------------------------------------------------------

  // An image picked on the phone becomes a material of the viewer's own and the
  // selection is made of it. The library's list is what the panel draws, so the
  // new material appears there without another plumbing step.
  async function onTexture(file) {
    if (!materials?.fromFile) return;
    try {
      const name = await materials.fromFile(file);
      for (const o of selection) model.patch(o, { material: name });
      commit();
      ui.showProps(selection);
      hud?.toast?.(`material from ${file.name}`);
    } catch (err) {
      hud?.toast?.(err.message || 'could not read that image');
    }
  }

  const ui = createBuildUI({
    materials,
    onTexture,
    onTool: setTool,
    onModifier: toggleModifier,
    onSpace: cycleSpace,
    onSnap: toggleSnap,
    onUndo: undo,
    onRedo: redo,
    onFocus: focusSelection,
    onReset: () => {
      cam.state.yaw = 0;
      cam.state.pitch = 0.5;
      cam.focusOn(toThree(agent.pos, new THREE.Vector3()), 4);
      hud.toast('camera reset');
    },
    onClose: () => setActive(false),
    onPrimitive: (id) => {
      state.prim = id;
      if (state.tool !== 'create') setTool('create');
      saveSettings();
      syncUI();
      ui.toastPrim(id);
    },
    onKeep: () => {
      state.keep = !state.keep;
      saveSettings();
      syncUI();
    },
    onPropsTab: (id) => {
      state.propsTab = id;
      propsOpen = true;
      saveSettings();
      ui.showProps(selection);
      syncUI();
    },
    onPropsClose: () => {
      propsOpen = false;
      ui.hideProps();
      syncUI();
    },
    onField,
  });

  // -------------------------------------------------------------------------
  // Gestures: one finger selects and drags, two always move the camera.
  // -------------------------------------------------------------------------

  const gestures = createGestures({
    el: canvas,
    enabled: () => state.active,
    onTap: tap,
    onDouble: doubleTap,
    onLongPress: longPress,
    onDragStart: (x, y) => {
      setRay(x, y);
      if (selection.length && state.tool !== 'create') {
        const hit = gizmo.pick(raycaster);
        if (hit && startTransform(hit.handle, x, y)) return;
      }
      if (state.modifiers.multi) {
        startMarquee(x, y);
        return;
      }
      orbitDrag = { x, y };
      lastDragInfo = { event: 'orbit' };
      gizmo.highlight(null);
    },
    onDrag: (x, y) => {
      if (dragState) {
        setRay(x, y);
        dragState.screen = { x, y };
        applyTransform({ x, y });
        return;
      }
      if (marquee) {
        moveMarquee(x, y);
        return;
      }
      if (orbitDrag) {
        cam.orbitBy(x - orbitDrag.x, y - orbitDrag.y);
        orbitDrag = { x, y };
      }
    },
    onDragEnd: () => {
      if (dragState) finishTransform(false);
      endMarquee();
      orbitDrag = null;
    },
    onAbort: () => {
      if (dragState) finishTransform(true);
      if (marquee) {
        marquee.el.hidden = true;
        marquee = null;
      }
      orbitDrag = null;
      ui.hideHint();
    },
    onPan: (dx, dy) => cam.pan(dx, dy),
    onPinch: (factor) => cam.zoom(factor),
  });

  // -------------------------------------------------------------------------
  // Mode switching.
  // -------------------------------------------------------------------------

  function setActive(on) {
    state.active = !!on;
    document.body.classList.toggle('build-mode', state.active);
    ui.setActive(state.active);
    helpers.visible = state.active;

    if (state.active) {
      cam.update();
      rebuildHelpers();
      refreshGizmo();
      if (!selection.length) cam.focusOn(toThree(agent.pos, new THREE.Vector3()), 3);
      hud.toast('build mode');
    } else {
      gizmo.group.visible = false;
      ui.hideMenu();
      ui.hideHint();
      ui.hideProps();
      orbitDrag = null;
      if (dragState) finishTransform(true);
      rebuildHelpers();
      saveSettings();
      model.save();
      hud.toast('walking');
    }
    syncUI();
  }

  function toggle() {
    setActive(!state.active);
  }

  // Once a frame while building: the handles follow the camera they are drawn for.
  function frame() {
    if (!state.active) return;
    cam.update();
    refreshGizmo();
    for (const h of helpers.children) h.update();
  }

  // Keyboard: what a viewer's builder expects, for phones with a keyboard.
  addEventListener('keydown', (e) => {
    if (!state.active) return;
    if (e.target instanceof HTMLInputElement || e.target.tagName === 'SELECT') return;
    if (e.code === 'Escape') {
      if (state.active) setActive(false);
      return;
    }
    if ((e.code === 'Delete' || e.code === 'Backspace') && selection.length) {
      e.preventDefault();
      deleteSelection();
      return;
    }
    if ((e.ctrlKey || e.metaKey) && e.code === 'KeyZ') {
      e.preventDefault();
      if (e.shiftKey) redo();
      else undo();
      return;
    }
    if ((e.ctrlKey || e.metaKey) && e.code === 'KeyY') {
      e.preventDefault();
      redo();
    }
  });

  addEventListener('pagehide', () => {
    saveSettings();
    model.save();
  });

  syncUI();

  return {
    toggle,
    setActive,
    frame,
    look: (x, y, dt) => cam.orbit(x, y, dt),
    zoom: (factor) => cam.zoom(factor),
    pan: (dx, dy) => cam.pan(dx, dy),
    // Free flight for the build camera: the sticks move it, the arrows climb and
    // sink it. Everything moves the focus point the handles hang off, so what
    // you are building stays in frame while you get round to its far side.
    move: (x, y, dt) => cam.fly(x, y, dt),
    rise: (dir, dt) => cam.rise(dir, dt),
    nudge: (dir) => cam.rise(dir, 0.22),
    get active() {
      return state.active;
    },
    get state() {
      return state;
    },
    get selection() {
      return selection;
    },
    gestures,
    ui,
    model,
    _debug: {
      undo,
      redo,
      linkSelection,
      unlinkSelection,
      setTool,
      setMode,
      selection,
      cam,
      startTransform,
      applyTransform,
      finishTransform,
      drag: () => dragState,
      last: () => lastDragInfo,
      pickAt: (x, y) => {
        setRay(x, y);
        const hit = gizmo.pick(raycaster);
        return hit ? hit.handle : null;
      },
    },
  };
}
