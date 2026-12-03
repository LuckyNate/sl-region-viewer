import * as THREE from '/vendor/three.module.js';
import { loadRegion, buildScenery } from './world.js';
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
import { createIntents } from './intents.js';
import { createQuality } from './quality.js';
import { createLoop } from './loop.js';

// ---------------------------------------------------------------------------
// The viewer, assembled.
//
// Everything here is wiring: build the pieces, hand each one what it needs, then
// run one loop that asks the simulation to step and the picture to be drawn. No
// module below needs to know about any other, which is why this file reads as a
// list of what the app is made of rather than as an account of how each part
// works.
// ---------------------------------------------------------------------------

const REGION_PATH = '/regions/0-0';
const $ = (id) => document.getElementById(id);

const canvas = $('view');

// Installable and offline-capable. The service worker keeps the shell and the
// region files cached, so the installed viewer opens with no browser chrome and
// still runs when the host is unreachable.
if ('serviceWorker' in navigator) {
  navigator.serviceWorker.register('/sw.js').catch((err) => console.warn('[sw] not registered', err));
}

// The region first: its metadata tells the stage what the light should be.
const region = await loadRegion({ regionPath: REGION_PATH });

const stage = createStage({ canvas, meta: region.meta });
const scenery = buildScenery({ scene: stage.scene, region });

const sim = createSim({
  meta: region.meta,
  T: region.T,
  heights: region.heights,
  rawToMetres: region.rawToMetres,
  heightAt: region.heightAt,
});
// Resume where the journal left you, or face the low ground on a fresh arrival.
if (!sim.restore(region.saved)) sim.faceLowGround();

const avatar = createAvatar({ scene: stage.scene });
const input = createInput({ canvas, startEl: $('start') });

const rig = createCameraRig({
  camera: stage.camera,
  avatar: avatar.group,
  agent: sim.agent,
  heightAt: region.heightAt,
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
  meta: region.meta,
  T: region.T,
  heights: region.heights,
  rawToMetres: region.rawToMetres,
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
    fly: $('tool-fly'),
  },
  invPanel: $('invpanel'),
  movePadEl: $('pad-move'),
  crouchEl: $('btn-down'),
});

const intents = createIntents({ modes, sim, scenery, chat, hud });
const quality = createQuality({ renderer: stage.renderer, scene: stage.scene });

// ---------------------------------------------------------------------------
// The loop.
//
// The simulation advances in fixed steps handed to it by loop.js, and the
// picture is drawn once per step, so the same input moves you the same distance
// on every phone and in every tab. What is left here is what happens inside one
// step, and what happens when a step is drawn.
// ---------------------------------------------------------------------------

// Eye height eases between standing and crouching instead of snapping.
let eye = EYE_HEIGHT;

// One step of the world. dt is always the same number: 1/60 s.
function tick(dt) {
  for (const press of input.takeIntents()) intents(press);

  sim.look(dt, input.look);
  sim.step(dt, {
    movePad: input.move,
    keys: input.keys,
    held: input.held,
    running: modes.runQueued,
  });

  if (sim.state.edgeHit) {
    hud.edge();
    sim.state.edgeHit = false;
  }

  // Holding the up arrow took you off the ground, or the down one put you back on
  // it: the fly button and the toast keep up with the simulation.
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

  // Pinch is the zoom, and zooming all the way in is how you get to mouselook.
  rig.zoom(input.takePinch());
  const look = input.takeDrag();
  if (look.dx || look.dy) rig.drag(look.dx, look.dy);
  rig.update(dt, eye, sim.state.moveMag);
}

// One picture, of the step that was just taken.
function paint(now, fps) {
  stage.sky.position.copy(stage.camera.position);
  stage.renderer.render(stage.scene, stage.camera);

  quality.update(fps, now);
  minimap.update(now);
  hud.update(now, { agent: sim.agent, fps, rig });
}

const loop = createLoop({ tick, paint });

// Prototype debug handle, so the scene can be inspected from the console.
window.__dbg = {
  THREE,
  loop,
  scene: stage.scene,
  camera: stage.camera,
  renderer: stage.renderer,
  agent: sim.agent,
  avatar: avatar.group,
  rig,
  input,
  heightAt: region.heightAt,
  meta: region.meta,
  movePad: input.move,
  lookPad: input.look,
  setMapOpen: minimap.setOpen,
  drawMap: minimap.draw,
  toggleFly: modes.toggleFly,
  toggleCrouch: modes.toggleCrouch,
};

loop.start();
