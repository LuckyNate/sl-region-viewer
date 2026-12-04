import * as THREE from '/vendor/three.module.js';
import { loadRing, buildScenery, RING } from './world.js';
import { createStage } from './stage.js';
import { createAvatar, EYE_HEIGHT, CROUCH_EYE_HEIGHT } from './avatar.js';
import { createSim } from './sim.js';
import { createCameraRig } from './camera.js';
import { createInput } from './input.js';
import { createHud } from './hud.js';
import { createSaver } from './save.js';
import { createChat } from './chat.js';
import { createMinimap } from './minimap.js';
import { createModes } from './modes.js';
import { createCrossTest } from './crosstest.js';
import { createIntents } from './intents.js';
import { createQuality } from './quality.js';
import { createBuild } from './build/editor.js';
import { createObjectStore } from './build/store.js';
import { createScripting } from './script/index.js';

// ---------------------------------------------------------------------------
// The viewer, assembled.
//
// Everything here is wiring: build the pieces, hand each one what it needs, then
// run one loop that asks the simulation to step and the picture to be drawn. No
// module below needs to know about any other, which is why this file reads as a
// list of what the app is made of rather than as an account of how each part
// works.
// ---------------------------------------------------------------------------

const REGIONS_ROOT = '/regions';
const $ = (id) => document.getElementById(id);

const canvas = $('view');

// Installable and offline-capable. The service worker keeps the shell and the
// region files cached, so the installed viewer opens with no browser chrome and
// still runs when the host is unreachable.
if ('serviceWorker' in navigator) {
  navigator.serviceWorker.register('/sw.js').catch((err) => console.warn('[sw] not registered', err));
}

// The ring first: the parent's metadata tells the stage what the light should
// be, and the stand-ins around it give the world somewhere to continue to.
const ring = await loadRing({ root: REGIONS_ROOT });
const region = ring.parent;

const stage = createStage({ canvas, meta: region.meta });
const scenery = buildScenery({ world: stage.world, ring });

const sim = createSim({
  meta: region.meta,
  T: region.T,
  heights: region.heights,
  rawToMetres: region.rawToMetres,
  heightAt: ring.heightAt,
  bounds: ring.bounds,
});
// Resume where the journal left you, or face the low ground on a fresh arrival.
if (!sim.restore(region.saved)) sim.faceLowGround();

const avatar = createAvatar({ world: stage.world });
const input = createInput({ canvas, startEl: $('start') });

const rig = createCameraRig({
  camera: stage.camera,
  avatar: avatar.group,
  frame: stage.world,
  agent: sim.agent,
  heightAt: ring.heightAt,
  waterHeight: region.meta.waterHeight,
});

const saver = createSaver({ agent: sim.agent, saveEl: $('mapsave') });
saver.start(region.saved);

const hud = createHud({
  metaEl: $('mapmeta'),
  statsEl: $('mapstats'),
  saveEl: $('mapsave'),
  edgeEl: $('edge-note'),
  toastEl: $('toast'),
  saver,
});

// The ring's contents, before the builder exists: what the regions hold is the
// scene the editor starts from — and so what undo starts from — leaving the
// device copy as what an install with no host has instead. Each region keeps its
// own file, so a prim belongs to the region it stands in.
const objects = createObjectStore({ root: REGIONS_ROOT, cells: RING, size: region.meta.size });
const regionObjects = await objects.load();
objects.seed(regionObjects);

const build = createBuild({
  canvas,
  camera: stage.camera,
  scene: stage.scene,
  world: stage.world,
  terrain: scenery.terrain,
  hud,
  agent: sim.agent,
  heightAt: ring.heightAt,
  waterHeight: region.meta.waterHeight,
});
// Only the region you are in shows its prims: the ground of the others is drawn,
// their contents wait until you are there.
build.model.setCell(sim.state.tile);
if (regionObjects && regionObjects.length) {
  hud.toast(`region: ${regionObjects.length} prim${regionObjects.length === 1 ? '' : 's'}`);
}
// What gets built reaches the region a moment after it is built, and once more as
// the page goes, so the last edit before closing is not the one that is lost.
objects.watch(() => build.model.serialize());
addEventListener('pagehide', () => objects.save(build.model.serialize(), { keepalive: true }));
$('tool-build').addEventListener('click', () => build.toggle());

// Scripting rides on the builder: it reads the selected prim's contents, writes
// them back through the same model, and owns its own editor and lists.
createScripting({ build, hud, saver });

const chat = createChat({
  input: $('chatinput'),
  bar: $('chatbar'),
  log: $('chatlog'),
  toolButton: $('tool-chat'),
  onSay: (text) => saver.save({ type: 'chat.say', by: 'you', text }),
});

const minimap = createMinimap({
  canvas: $('map'),
  panel: $('mappanel'),
  button: $('tool-map'),
  label: $('mapregion'),
  ring,
  agent: sim.agent,
});

const modes = createModes({
  agent: sim.agent,
  hud,
  chat,
  tool: {
    chat: $('tool-chat'),
    people: $('tool-people'),
    inv: $('tool-inv'),
    map: $('tool-map'),
  },
  invPanel: $('invpanel'),
  movePadEl: $('pad-move'),
  crouchEl: $('btn-down'),
});

// The border test drives the walk itself, so it needs the simulation, where the
// camera is pointing, and the switches it has to leave the way it found them.
const crossTest = createCrossTest({ sim, ring, modes, rig, hud });

const intents = createIntents({ modes, sim, scenery, chat, hud, rig });
const quality = createQuality({ renderer: stage.renderer, scene: stage.scene });

// ---------------------------------------------------------------------------
// The loop.
// ---------------------------------------------------------------------------

const clock = new THREE.Clock();
let frames = 0;
let fpsAt = performance.now();
let fps = 0;
// Eye height eases between standing and crouching instead of snapping.
let eye = EYE_HEIGHT;

function frame() {
  const dt = Math.min(clock.getDelta(), 0.1);

  for (const press of input.takeIntents()) intents(press);

  // The right stick swings the camera, and the turn arrows do the same thing a
  // held keyboard arrow does in a viewer. Walking goes where the camera looks.
  // Building has its own camera, so the stick drives whichever one is in use.
  const turnArrows =
    (input.held.has('right') ? 1 : 0) -
    (input.held.has('left') ? 1 : 0) +
    (input.keys.has('ArrowRight') ? 1 : 0) -
    (input.keys.has('ArrowLeft') ? 1 : 0;
  const pinch = input.takePinch();
  if (build.active) {
    build.look(input.look.x + turnArrows, input.look.y, dt);
    build.zoom(pinch);
  } else {
    rig.turn(input.look.x + turnArrows, input.look.y, dt);
    // Standing still, the body comes round with the view, so the turn arrows
    // turn you rather than just your eyes.
    if (turnArrows) sim.agent.yaw = rig.state.yaw;
    rig.zoom(pinch);
  }

  // While the border test runs, its walk is the input: the sticks are ignored so
  // what it measures is the crossing and nothing else.
  const walked = crossTest.update(dt);
  sim.step(
    dt,
    walked ?? {
      movePad: input.move,
      keys: input.keys,
      held: input.held,
      running: modes.runQueued,
      heading: rig.state.yaw,
    }
  );

  if (sim.state.edgeHit) {
    hud.edge();
    sim.state.edgeHit = false;
  }

  // Walking over a region border is not a special case for the sim, but the map
  // shows one region at a time, so it follows you across.
  if (sim.state.tileChanged) {
    sim.state.tileChanged = false;
    minimap.setCell(sim.state.tile);
    build.model.setCell(sim.state.tile);
    // The handles hang off prims that are no longer drawn, so they close with it.
    if (build.active) build.setActive(false);
  }

  // Holding the up arrow took you off the ground, or the down one put you back on
  // it: the mode and the toast keep up with the simulation.
  if (sim.state.tookOff) {
    sim.state.tookOff = false;
    modes.setFly(true);
  }
  if (sim.state.landed) {
    sim.state.landed = false;
    modes.setFly(false);
  }

  const eyeTarget = sim.agent.crouch && !sim.agent.fly ? CROUCH_EYE_HEIGHT : EYE_HEIGHT;
  eye += (eyeTarget - eye) * Math.min(1, dt * 12);
  avatar.update(sim.agent, eyeTarget);

  // One camera or the other: the build camera holds the frame while a handle is
  // being dragged, so the walking rig is not stepped at all while building.
  if (build.active) build.frame(dt);
  else rig.update(dt, eye);

  stage.sky.position.copy(stage.camera.position);
  stage.renderer.render(stage.scene, stage.camera);

  frames++;
  const now = performance.now();
  if (now - fpsAt > 500) {
    fps = Math.round((frames * 1000) / (now - fpsAt));
    frames = 0;
    fpsAt = now;
  }

  quality.update(fps, now);
  minimap.update(now);
  hud.update(now, { agent: sim.agent, fps, rig });

  requestAnimationFrame(frame);
}

// Prototype debug handle, so the scene can be inspected from the console.
window.__dbg = {
  THREE,
  scene: stage.scene,
  world: stage.world,
  camera: stage.camera,
  renderer: stage.renderer,
  agent: sim.agent,
  avatar: avatar.group,
  rig,
  input,
  heightAt: ring.heightAt,
  ring,
  meta: region.meta,
  movePad: input.move,
  lookPad: input.look,
  setMapOpen: minimap.setOpen,
  crossTest,
  drawMap: minimap.draw,
  toggleFly: modes.toggleFly,
  toggleCrouch: modes.toggleCrouch,
  build,
};

frame();
