import * as THREE from '/vendor/three.module.js';
import { loadWorld } from './world/world.js';
import { createChunks } from './world/chunks.js';
import { loadProps } from './world/props.js';
import { createScatter } from './world/scatter.js';
import { createStage } from './world/stage.js';
import { createAvatar, EYE_HEIGHT, CROUCH_EYE_HEIGHT } from './agent/avatar.js';
import { createAnimations } from './agent/animations.js';
import { createSim } from './agent/sim.js';
import { createCameraRig } from './agent/camera.js';
import { createFreecam } from './agent/freecam.js';
import { createInput } from './controls/input.js';
import { createHud } from './hud/hud.js';
import { createSaver } from './agent/save.js';
import { createPlace } from './agent/place.js';
import { createLandmarks } from './agent/landmarks.js';
import { createOffers } from './agent/offers.js';
import { createChat } from './hud/chat.js';
import { createAsk } from './hud/ask.js';
import { createMinimap } from './hud/minimap.js';
import { createLocationControls } from './hud/location.js';
import { createModes } from './controls/modes.js';
import { createToolbelt } from './controls/toolbelt.js';
import { createDock } from './controls/dock.js';
import { createCrossTest } from './agent/crosstest.js';
import { createIntents } from './controls/intents.js';
import { createQuality } from './world/quality.js';
import { createBuild } from './build/editor.js';
import { createBuildCamera } from './build/camera.js';
import { createPhysics } from './physics/physics.js';
import { createObjectStore } from './build/store.js';
import { createScripting } from './script/index.js';
import { createScriptHost } from './script/host.js';
import { createInventoryTree } from './inventory/store.js';
import { createInventoryPane } from './inventory/pane.js';
import { loadMaterials } from './materials/materials.js';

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

// The world first: the region's own file tells the stage what the light should
// be and where you arrive. The ground is not in any file — it is the seeded
// heightfield, built in cells around you as you walk.
const ring = await loadWorld({ root: REGIONS_ROOT });
const region = ring.parent;

const stage = createStage({ canvas, meta: region.meta });
const chunks = createChunks({
  world: stage.world,
  heightAt: ring.heightAt,
  waterHeight: ring.waterHeight,
  size: ring.size,
});
// The ground under where you arrive, before the first frame: the rest of the
// ring around it builds over the next few frames, behind the start screen.
chunks.update(region.meta.spawn.x, region.meta.spawn.y);
// The viewer's own material library, before anything that can be made of one:
// the spec is read, its maps decoded, and every prim and prop that names a
// material asks this for a surface.
const materials = await loadMaterials();

// Authored models, after the ground they stand on: a prop with no height of its
// own asks the ring where the terrain is, so the terrain has to be built first.
// A missing prop is a warning, never a reason not to open the region.
const props = await loadProps({ world: stage.world, ring, materials });

// The seeded half of what stands on the ground: sticks and stones, placed from
// the biome table and the seed in cells around you, so they cost no file, no
// load and no memory where you are not. Authored props are the other half and
// stay as they are.
const scatter = createScatter({
  world: stage.world,
  heightAt: ring.heightAt,
  waterHeight: region.meta.waterHeight,
});

// The prims are built after the body that walks among them, so the sim is handed
// two questions rather than the boxes themselves: what holds the feet up here,
// and is this spot inside something. Until there is a physics module the answers
// are "nothing" and "no", which is the terrain-only walk.
let physics = null;
const sim = createSim({
  meta: region.meta,
  heightAt: ring.heightAt,
  bounds: ring.bounds,
  supportAt: (x, y, feet) => (physics ? physics.floorAt(x, y, feet) : -Infinity),
  blockedAt: (x, y, feet) => (physics ? physics.blockedAt(x, y, feet) : false),
});
// Where you arrive: the device's own setting first — home or the place you were
// last — then the host's journal, then the low ground on a fresh arrival.
const place = createPlace();
if (!sim.restore(place.startPoint()) && !sim.restore(region.saved)) sim.faceLowGround();
place.start(sim.agent);

// A landmark is a spot you go back to: saved from the map and kept on the
// device, the same way the place you were last and your home are. The region it
// is named for is asked of the ring rather than the map, because the map shows
// one region and the ring is what knows them all.
// A teleport offer waits only until it is answered, so it lives in memory
// rather than on the device: a landmark is a place you go back to, an offer is
// a moment.
const offers = createOffers();
const ask = createAsk();

const landmarks = createLandmarks({
  nameFor: ({ x, y }) => {
    const gx = Math.floor(x / region.meta.size);
    const gy = Math.floor(y / region.meta.size);
    return ring.tileAt(gx, gy)?.name || `region ${gx}-${gy}`;
  },
});

const avatar = createAvatar({ world: stage.world });
// The bones are the shape; the default animations are what they are doing. One
// clip per thing the simulation can be up to, blended rather than cut between.
const animations = createAnimations({ joints: avatar.joints, pelvisZ: avatar.pelvisZ });
const input = createInput({ canvas, startEl: $('start') });

const rig = createCameraRig({
  camera: stage.camera,
  avatar: avatar.group,
  frame: stage.world,
  agent: sim.agent,
  heightAt: ring.heightAt,
  waterHeight: region.meta.waterHeight,
});

// The free camera is the builder's camera with nothing to build: it orbits and
// flies a focus point of its own, so the body can be left standing while you look
// at the region from somewhere else. A second instance of it, because flying out
// here must not move the view build mode opens on.
const freecam = createFreecam({
  cam: createBuildCamera({
    camera: stage.camera,
    heightAt: ring.heightAt,
    waterHeight: region.meta.waterHeight,
  }),
  rig,
  camera: stage.camera,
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
  place,
});

// The region's contents, before the builder exists: what the region holds is the
// scene the editor starts from — and so what undo starts from — leaving the
// device copy as what an install with no host has instead.
const objects = createObjectStore();
const regionObjects = await objects.load();
objects.seed(regionObjects);

const build = createBuild({
  canvas,
  camera: stage.camera,
  scene: stage.scene,
  world: stage.world,
  terrain: chunks.group,
  hud,
  agent: sim.agent,
  heightAt: ring.heightAt,
  waterHeight: region.meta.waterHeight,
  materials,
});
// The prims are solid once they are here: the boxes, the floors and the fall of
// anything marked physical all belong to physics.js.
physics = createPhysics({
  model: build.model,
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

// Scripting rides on the builder: it reads the selected prim's contents, writes
// them back through the same model, and owns its own editor and lists. Starting
// one is no longer only a flag: the record says what was asked, and the host
// below compiles the source and actually runs it.
let scriptHost = null;
const scripting = createScripting({
  build,
  hud,
  saver,
  onRun: ({ objectId, itemId, running }) => scriptHost?.setRunning(objectId, itemId, running),
});

// What a running script may touch: the region's prims and the props standing in
// it, under the ids a script addresses them by, with chat as the way it speaks.
// Chat is late-bound because scripts start with the world and the panel comes
// after it.
scriptHost = createScriptHost({
  model: build.model,
  props: props.placed,
  assets: scripting.assets,
  hud,
  say: (name, text) => chat.addLine(name, text),
});

// The script editor is a workspace rather than a strip, but it is docked by the
// same rule: whatever sits at the bottom of the screen is taken out of the
// world. The builder measures it too, so build mode cuts its world above it.
const scriptEditor = $('script-editor');
build.ui.observeSheet?.(scriptEditor);

const chat = createChat({
  input: $('chatinput'),
  bar: $('chatbar'),
  log: $('chatlog'),
  onSay: (text) => saver.save({ type: 'chat.say', by: 'you', text }),
  // Chat takes the band above the tool bar; a sheet that was in it goes away.
  onOpen: () => modes.closeSheets(),
});

// Whatever the region says is running, runs now that there is something for it to
// talk to. A prim with its script left on keeps doing what it was doing.
scriptHost.runAll();

// The chip's settings ride on its own long press, the viewer's right click, so
// the map stays a map and the menu is where the choices are. The map is made
// first so that a press outside an open menu is the menu's to close and not also
// the map's to fold.
const minimap = createMinimap({
  canvas: $('map'),
  panel: $('mappanel'),
  label: $('mapregion'),
  ring,
  agent: sim.agent,
  onLongPress: () => placeControls.toggle(),
  menuOpen: () => placeControls.open,
});

const placeControls = createLocationControls({
  place,
  agent: sim.agent,
  hud,
  // Home is somewhere you can be, not only somewhere you can open at: the menu
  // asks, and the simulation does the moving, so the map, the region's prims and
  // the camera all follow the one path a border crossing takes.
  onGoHome: () => {
    if (!place.home) return;
    if (sim.teleport(place.home)) hud.toast('home');
  },
  // A request is not a move and not a setting: it is a question put to one
  // friend, and their yes is the offer. Both ends of that handshake are walked
  // on this one phone, with the card standing in for the friend.
  onRequestTeleport: async () => {
    const yes = await ask.ask('send a teleport request to your friend?');
    if (!yes) return;
    offers.send(sim.agent);
    hud.toast('teleport offer sent');
  },
  offerPending: () => !!offers.pending,
  // Accepted, the offer is the jump: the spot it leads to goes to
  // sim.teleport, so the map, the region's prims and the camera follow it.
  onAcceptTeleport: () => {
    const at = offers.take();
    if (at && sim.teleport(at)) hud.toast('teleport offer');
  },
  // Made from the map and kept in the inventory, so the sheet is where it
  // shows up rather than the menu that made it.
  onCreateLandmark: () => {
    landmarks.add(sim.agent);
    hud.toast('landmark saved');
  },
});

const invPanel = $('invpanel');
const peoplePanel = $('peoplepanel');
const friendsPanel = $('friendspanel');

// The inventory is one tree over everything the viewer carries, rather than a
// list each owner draws for itself: the scripts in personal inventory and the
// landmarks saved from the map, filed in folders the tree keeps. Each owner
// hands the pane what it holds and how to open, rename and delete one of them,
// so the pane never learns what a script is, and a new kind of item is one more
// source rather than a change to the tree.
const inventory = createInventoryPane({
  host: $('invtree'),
  tree: createInventoryTree(),
  sources: [
    scripting.inventorySource,
    {
      key: 'landmark',
      items: () =>
        landmarks.list.map((at) => ({ id: at.id, name: at.name, meta: 'landmark', raw: at })),
      watch: (fn) => landmarks.watch(fn),
      // A landmark is somewhere to go, so opening one is the jump the map's own
      // rows make: the simulation moves, the map and the region's prims follow.
      open: (item) => {
        if (sim.teleport(item.raw)) hud.toast('landmark');
      },
      rename: (item, name) => landmarks.rename(item.raw, name),
    },
  ],
});

const modes = createModes({
  agent: sim.agent,
  hud,
  invPanel,
  peoplePanel,
  friendsPanel,
  movePadEl: $('pad-move'),
  crouchEl: $('btn-down'),
  // And a sheet opening puts chat away, the same way round.
  closeChat: () => chat.setOpen(false),
});

// The tool bar is one row of switches under one rule (controls/toolbelt.js):
// every button latches, and is lit exactly while its thing is on. The light is
// read from the thing rather than remembered on the button, so a mode closed by
// any other door — a tap on the world, a border crossing, the builder's own Done
// — cannot leave a button glowing.
const toolbelt = createToolbelt({
  // The strip scrolls to hold as many switches as it is given, and the two
  // arrows at its ends step it one button at a time.
  strip: $('toolstrip'),
  prev: $('tools-prev'),
  next: $('tools-next'),
  switches: [
    {
      el: $('tool-build'),
      on: () => build.active,
      // Two cameras cannot have the frame, so each switch closes the other.
      flip: () => {
        if (freecam.active) freecam.setActive(false);
        build.toggle();
      },
    },
    {
      el: $('tool-freecam'),
      on: () => freecam.active,
      flip: () => {
        if (build.active) build.setActive(false);
        freecam.toggle();
      },
    },
    { el: $('tool-chat'), on: () => chat.isOpen(), flip: () => chat.toggle() },
    { el: $('tool-people'), on: () => modes.peopleOpen, flip: () => modes.togglePeople() },
    { el: $('tool-friends'), on: () => modes.friendsOpen, flip: () => modes.toggleFriends() },
    { el: $('tool-inv'), on: () => modes.inventoryOpen, flip: () => modes.toggleInventory() },
    { el: $('tool-map'), on: () => minimap.open, flip: () => minimap.setOpen(!minimap.open) },
    { el: $('tool-body'), on: () => avatar.showingSkeleton(), flip: () => avatar.setSkeleton(!avatar.showingSkeleton()) },
  ],
});

// The band above the tool bar: chat and the sheets are docked there, and the
// world's box is cut above them rather than running under them, the way build
// mode cuts its own bands. Close the last one and the world gets its edge back.
const dock = createDock({
  tools: $('tools'),
  pieces: [
    { el: $('chatbar'), open: () => chat.isOpen() },
    { el: invPanel, open: () => !invPanel.hidden },
    { el: peoplePanel, open: () => !peoplePanel.hidden },
    { el: friendsPanel, open: () => !friendsPanel.hidden },
    { el: scriptEditor, open: () => !scriptEditor.hidden },
  ],
});

// The border test drives the walk itself, so it needs the simulation, where the
// camera is pointing, and the switches it has to leave the way it found them.
const crossTest = createCrossTest({ sim, ring, modes, rig, hud });

const intents = createIntents({ modes, sim, scenery: chunks, chat, hud, rig });
const quality = createQuality({ renderer: stage.renderer, scene: stage.scene });

// ---------------------------------------------------------------------------
// The loop.
// ---------------------------------------------------------------------------

const clock = new THREE.Clock();
// While a camera of its own has the frame — building, or the free camera — the
// sticks and arrows fly that camera instead of walking the body, so the
// simulation is stepped with nothing pressed: the avatar stands where it was left
// rather than wandering off under the camera.
const STILL = { x: 0, y: 0 };
const NOTHING = new Set();
let frames = 0;
let fpsAt = performance.now();
let fps = 0;
// Eye height eases between standing and crouching instead of snapping.
let eye = EYE_HEIGHT;
// Whether the builder was open last frame, so opening it can put the sheets away
// once rather than every frame.
let wasBuilding = false;

function frame() {
  const dt = Math.min(clock.getDelta(), 0.1);

  for (const press of input.takeIntents()) {
    // Building has the arrows: a press climbs or sinks the build camera rather
    // than jumping the avatar, and the turn arrows swing that camera from the
    // stick code below. The free camera takes the same presses. Nothing here may
    // move the body out from under a camera that is flying.
    if (build.active || freecam.active) {
      if (press.type === 'up' || press.type === 'down') {
        if (build.active) build.nudge(press.type === 'up' ? 1 : -1);
        continue;
      }
      if (press.type === 'upTap' || press.type === 'left' || press.type === 'right') continue;
    }
    intents(press);
  }

  // The right stick swings the camera, and the turn arrows do the same thing a
  // held keyboard arrow does in a viewer. Walking goes where the camera looks.
  // Building has its own camera, so the stick drives whichever one is in use.
  const turnArrows =
    (input.held.has('right') ? 1 : 0) -
    (input.held.has('left') ? 1 : 0) +
    (input.keys.has('ArrowRight') ? 1 : 0) -
    (input.keys.has('ArrowLeft') ? 1 : 0);
  const pinch = input.takePinch();
  if (build.active) {
    build.look(input.look.x + turnArrows, input.look.y, dt);
    build.zoom(pinch);
    // The same sticks fly the build camera: the left one goes where you are
    // looking, the right one swings round what you are looking at, and holding
    // the up or down arrow climbs or sinks it.
    build.move(input.move.x, input.move.y, dt);
    build.rise((input.held.has('up') ? 1 : 0) - (input.held.has('down') ? 1 : 0), dt);
  } else if (freecam.active) {
    // The same sticks and the same camera, in the open world: the right stick
    // swings it round the point it is looking at, the left one flies it, and the
    // arrows climb and sink it.
    freecam.look(input.look.x + turnArrows, input.look.y, dt);
    freecam.zoom(pinch);
    freecam.move(input.move.x, input.move.y, dt);
    freecam.rise((input.held.has('up') ? 1 : 0) - (input.held.has('down') ? 1 : 0), dt);
  } else {
    rig.turn(input.look.x + turnArrows, input.look.y, dt);
    // Standing still, the body comes round with the view, so the turn arrows
    // turn you rather than just your eyes.
    if (turnArrows) sim.agent.yaw = rig.state.yaw;
    rig.zoom(pinch);
  }

  // Solid before the walk: the boxes are measured and anything physical falls,
  // so this frame's body meets this frame's picture.
  physics.step(dt);
  // Scripts get the frame's time before anything asks what they did with it, so
  // a timer that moves a prim is one frame old at most.
  scriptHost.tick(dt * 1000);

  // While the border test runs, its walk is the input: the sticks are ignored so
  // what it measures is the crossing and nothing else.
  const walked = crossTest.update(dt);
  sim.step(
    dt,
    walked ??
      (build.active || freecam.active
        ? { movePad: STILL, keys: NOTHING, held: NOTHING, running: false, heading: rig.state.yaw }
        : {
            movePad: input.move,
            keys: input.keys,
            held: input.held,
            running: modes.runQueued,
            heading: rig.state.yaw,
          })
  );

  // The ground follows you: the cell you stand in and the ring around it are
  // built from the seed, and the ones you have walked away from are dropped.
  chunks.update(sim.agent.pos.x, sim.agent.pos.y);
  // And the sticks and stones follow the biome under you, a cell at a time.
  scatter.update(sim.agent.pos.x, sim.agent.pos.y);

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
  avatar.update(sim.agent);
  animations.update(dt, {
    push: sim.state.moveMag,
    running: modes.runQueued,
    crouch: sim.agent.crouch && !sim.agent.fly,
    fly: sim.agent.fly,
  });

  // One camera or the other: a camera with a focus point of its own holds the
  // frame while it has it, so the walking rig is not stepped at all then.
  if (build.active) build.frame(dt);
  else if (freecam.active) freecam.frame(dt);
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

  // The builder covers the ground the sheets stand on, so it puts them away as
  // it opens; and the tool bar is then lit from what is actually on, so nothing
  // is ever glowing for a panel that cannot be seen.
  // One camera at a time, whichever door opened the builder.
  if (build.active && freecam.active) freecam.setActive(false);
  if (build.active && !wasBuilding) {
    modes.closeSheets();
    chat.setOpen(false);
    minimap.setOpen(false);
    placeControls.close();
  }
  wasBuilding = build.active;
  dock.sync();
  toolbelt.reflect();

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
  joints: avatar.joints,
  animations,
  rig,
  freecam,
  input,
  heightAt: ring.heightAt,
  ring,
  chunks,
  scatter,
  materials,
  meta: region.meta,
  movePad: input.move,
  lookPad: input.look,
  setMapOpen: minimap.setOpen,
  crossTest,
  drawMap: minimap.draw,
  toggleFly: modes.toggleFly,
  toggleCrouch: modes.toggleCrouch,
  build,
  physics,
  inventory,
  scripting,
  scripts: scriptHost,
  toolbelt,
  place,
  placeControls,
  offers,
  ask,
};

frame();
