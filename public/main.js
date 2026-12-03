import * as THREE from '/vendor/three.module.js';

// ---------------------------------------------------------------------------
// Prototype region client.
//
// Everything simulates in Second Life coordinates: metres, Z up, x east,
// y north, region origin at a corner. Only the renderer converts to three's
// Y-up space, in one place, so the physics never gets confused.
// ---------------------------------------------------------------------------

const REGION_PATH = '/regions/0-0';
const EYE_HEIGHT = 1.72;
const CROUCH_EYE_HEIGHT = 1.15;
const CLICK_SENS = 0.0022;

const WALK_SPEED = 3.2;
const RUN_SPEED = 6.0;
const CROUCH_SPEED = 1.6;
const FLY_SPEED = 10.0;
const GRAVITY = 9.8;
const JUMP_SPEED = 4.9;

// Third person camera, the way SL's default view works: parked behind the
// avatar, orbitable by dragging, and pulled back there by movement.
const CAM_DISTANCE = 4.2;
const PITCH_MIN = -0.45;
const PITCH_MAX = 1.15;

const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);

// sl (x, y, z) -> three (x, z, -y)
const _out = new THREE.Vector3();
function toThree(p, out = _out) {
  return out.set(p.x, p.z, -p.y);
}

const $ = (id) => document.getElementById(id);
const canvas = $('view');
const startEl = $('start');
// Position, bearing, frame rate and save state all read out in the map chip, so
// nothing is printed twice.
const mapStatsEl = $('mapstats');
const saveEl = $('mapsave');
const edgeEl = $('edge-note');
const toastEl = $('toast');

// Installable and offline-capable. The service worker keeps the shell and the
// region files cached, so the installed viewer opens with no browser chrome and
// still runs when the host is unreachable.
if ('serviceWorker' in navigator) {
  navigator.serviceWorker.register('/sw.js').catch((err) => console.warn('[sw] not registered', err));
}

// ---------------------------------------------------------------------------
// Load region files from disk over HTTP.
// ---------------------------------------------------------------------------

const [meta, terrainBuf, saved] = await Promise.all([
  fetch(`${REGION_PATH}/region.json`).then((r) => {
    if (!r.ok) throw new Error(`region.json ${r.status}`);
    return r.json();
  }),
  fetch(`${REGION_PATH}/terrain.raw`).then((r) => {
    if (!r.ok) throw new Error(`terrain.raw ${r.status}`);
    return r.arrayBuffer();
  }),
  fetch('/api/state')
    .then((r) => (r.ok ? r.json() : { agent: null }))
    .catch(() => ({ agent: null })),
]);

const T = meta.terrain;
const heights = new Uint16Array(terrainBuf);
const size = meta.size;

function rawToMetres(v) {
  return T.minHeight + (v / 65535) * (T.maxHeight - T.minHeight);
}

// Bilinear terrain sample in SL metres.
function heightAt(x, y) {
  const gx = Math.min(T.width - 1.001, Math.max(0, x / T.sampleSpacing));
  const gy = Math.min(T.height - 1.001, Math.max(0, y / T.sampleSpacing));
  const x0 = Math.floor(gx);
  const y0 = Math.floor(gy);
  const tx = gx - x0;
  const ty = gy - y0;
  const i = y0 * T.width + x0;
  const h00 = rawToMetres(heights[i]);
  const h10 = rawToMetres(heights[i + 1]);
  const h01 = rawToMetres(heights[i + T.width]);
  const h11 = rawToMetres(heights[i + T.width + 1]);
  return (h00 * (1 - tx) + h10 * tx) * (1 - ty) + (h01 * (1 - tx) + h11 * tx) * ty;
}

// ---------------------------------------------------------------------------
// Scene
// ---------------------------------------------------------------------------

const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.setSize(window.innerWidth, window.innerHeight, false);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.05;

const scene = new THREE.Scene();
const env = meta.environment;
const horizon = new THREE.Color(env.skyHorizon);
scene.fog = new THREE.FogExp2(horizon, env.fogDensity);

const camera = new THREE.PerspectiveCamera(70, window.innerWidth / window.innerHeight, 0.1, 1200);

// Sky dome: cheap vertical gradient, untouched by fog.
const skyGeo = new THREE.SphereGeometry(900, 32, 16);
const skyMat = new THREE.ShaderMaterial({
  side: THREE.BackSide,
  depthWrite: false,
  fog: false,
  uniforms: {
    topColor: { value: new THREE.Color(env.skyTop) },
    horizonColor: { value: horizon.clone() },
  },
  vertexShader: /* glsl */ `
    varying vec3 vDir;
    void main() {
      vDir = normalize(position);
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `,
  fragmentShader: /* glsl */ `
    varying vec3 vDir;
    uniform vec3 topColor;
    uniform vec3 horizonColor;
    void main() {
      float t = clamp(vDir.y * 1.45 + 0.08, 0.0, 1.0);
      gl_FragColor = vec4(mix(horizonColor, topColor, t), 1.0);
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
    }
  `,
});
const sky = new THREE.Mesh(skyGeo, skyMat);
sky.frustumCulled = false;
scene.add(sky);

// Lights
const hemi = new THREE.HemisphereLight(new THREE.Color(env.skyHorizon), new THREE.Color('#4a4433'), 1.0);
scene.add(hemi);

// Keeps shadowed slopes readable instead of crushing to black.
scene.add(new THREE.AmbientLight(new THREE.Color('#b9cdd6'), 0.28));

const az = THREE.MathUtils.degToRad(env.sunAzimuth);
const el = THREE.MathUtils.degToRad(env.sunElevation);
const sunDirSl = {
  x: Math.cos(el) * Math.sin(az),
  y: Math.cos(el) * Math.cos(az),
  z: Math.sin(el),
};
const centerSl = { x: size / 2, y: size / 2, z: 0 };

const sun = new THREE.DirectionalLight(new THREE.Color('#fff2d8'), 2.5);
sun.position
  .copy(toThree(centerSl, new THREE.Vector3()))
  .add(new THREE.Vector3(sunDirSl.x, sunDirSl.z, -sunDirSl.y).multiplyScalar(420));
sun.target.position.copy(toThree(centerSl, new THREE.Vector3()));
sun.castShadow = true;
sun.shadow.mapSize.set(2048, 2048);
sun.shadow.camera.left = -190;
sun.shadow.camera.right = 190;
sun.shadow.camera.top = 190;
sun.shadow.camera.bottom = -190;
sun.shadow.camera.near = 1;
sun.shadow.camera.far = 900;
sun.shadow.bias = -0.0004;
sun.shadow.normalBias = 0.7;
scene.add(sun);
scene.add(sun.target);

// Terrain mesh, straight from the heightfield.
{
  const W = T.width;
  const H = T.height;
  const positions = new Float32Array(W * H * 3);
  const colors = new Float32Array(W * H * 3);

  const sand = new THREE.Color('#c9bd97');
  const grass = new THREE.Color('#6d8a4c');
  const rock = new THREE.Color('#8b8377');
  const wet = new THREE.Color('#7d8264');
  const tmp = new THREE.Color();

  for (let j = 0; j < H; j++) {
    for (let i = 0; i < W; i++) {
      const x = i * T.sampleSpacing;
      const y = j * T.sampleSpacing;
      const h = rawToMetres(heights[j * W + i]);
      const o = (j * W + i) * 3;
      positions[o] = x;
      positions[o + 1] = h;
      positions[o + 2] = -y;

      // Slope in metres per metre, from the heightfield neighbours, so steep
      // ground can show dirt and rock the way bare terrain does.
      const hl = rawToMetres(heights[j * W + Math.max(0, i - 1)]);
      const hr = rawToMetres(heights[j * W + Math.min(W - 1, i + 1)]);
      const hd = rawToMetres(heights[Math.max(0, j - 1) * W + i]);
      const hu = rawToMetres(heights[Math.min(H - 1, j + 1) * W + i]);
      const slope = Math.hypot((hr - hl) / 2, (hu - hd) / 2);

      const wet0 = meta.waterHeight;
      if (h < wet0 - 0.1) {
        tmp.copy(wet).lerp(sand, THREE.MathUtils.clamp((h - wet0 + 4) / 4, 0, 1));
      } else if (h < wet0 + 1.2) {
        tmp.copy(sand);
      } else if (h < 30) {
        tmp.copy(sand).lerp(grass, THREE.MathUtils.clamp((h - wet0 - 1.2) / 3.4, 0, 1));
      } else {
        tmp.copy(grass).lerp(rock, THREE.MathUtils.clamp((h - 30) / 9, 0, 1));
      }

      // Steep faces turn to rock, which is what gives the surface its shape.
      tmp.lerp(rock, THREE.MathUtils.clamp((slope - 0.5) / 0.55, 0, 1));

      // Fine per-vertex variation so flat lighting doesn't read as plastic.
      // Hash rather than a modulus, which lays out a visible diagonal lattice.
      const n = Math.sin(i * 12.9898 + j * 78.233) * 43758.5453;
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
      // Counter-clockwise seen from above, so normals point up.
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

  const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95, metalness: 0 });
  const terrain = new THREE.Mesh(geo, mat);
  terrain.receiveShadow = true;
  // Terrain doesn't cast: with nothing else in the scene yet it only produced
  // self-shadow banding on flat slopes.
  terrain.castShadow = false;
  scene.add(terrain);
}

// Water: one plane, larger than the region so the horizon reads as ocean.
{
  const waterGeo = new THREE.PlaneGeometry(size * 6, size * 6, 1, 1);
  waterGeo.rotateX(-Math.PI / 2);
  const waterMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color('#285f6e'),
    transparent: true,
    opacity: 0.86,
    roughness: 0.08,
    metalness: 0.15,
    depthWrite: false,
  });
  const water = new THREE.Mesh(waterGeo, waterMat);
  water.position.copy(toThree({ x: size / 2, y: size / 2, z: meta.waterHeight }, new THREE.Vector3()));
  water.receiveShadow = true;
  scene.add(water);
}

// Region bounds: a faint box, so the extent of the sim is visible.
const bounds = new THREE.LineSegments(
  new THREE.EdgesGeometry(new THREE.BoxGeometry(size, 90, size)),
  new THREE.LineBasicMaterial({ color: new THREE.Color('#d7f3ea'), transparent: true, opacity: 0.26 })
);
bounds.position.copy(toThree({ x: size / 2, y: size / 2, z: 45 }, new THREE.Vector3()));
scene.add(bounds);

// ---------------------------------------------------------------------------
// Avatar stand-in
//
// There is no avatar mesh yet, and a third person camera cannot be judged
// without a body to stand behind, so the agent is a capsule with a head and a
// nose showing which way it faces. Its height comes from the same numbers the
// camera and the crouch already use.
// ---------------------------------------------------------------------------

const _camTarget = new THREE.Vector3();
const avatar = new THREE.Group();
const cam = { orbit: 0 };
{
  const bodyMat = new THREE.MeshStandardMaterial({ color: new THREE.Color('#aadbd0'), roughness: 0.75, metalness: 0.05 });
  const headMat = new THREE.MeshStandardMaterial({ color: new THREE.Color('#f4fbf9'), roughness: 0.6 });
  const trimMat = new THREE.MeshStandardMaterial({ color: new THREE.Color('#2f5f59'), roughness: 0.85 });

  const body = new THREE.Mesh(new THREE.CapsuleGeometry(0.3, 0.95, 8, 20), bodyMat);
  body.position.y = 0.3 + 0.95 / 2;
  body.castShadow = true;
  avatar.add(body);

  const head = new THREE.Mesh(new THREE.SphereGeometry(0.16, 20, 14), headMat);
  head.position.y = 0.3 + 0.95 + 0.3 + 0.02;
  head.castShadow = true;
  avatar.add(head);

  // A nose and a chest panel, so the facing reads from every camera angle.
  // Without them a capsule looks the same from behind as from the front, and
  // orbiting the camera proves nothing.
  const nose = new THREE.Mesh(new THREE.ConeGeometry(0.07, 0.2, 12), bodyMat);
  nose.rotation.x = -Math.PI / 2;
  nose.position.set(0, 0.3 + 0.95 + 0.26, -0.22);
  avatar.add(nose);

  const chest = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.26, 0.08), trimMat);
  chest.position.set(0, 0.3 + 0.95 + 0.18, -0.27);
  chest.castShadow = true;
  avatar.add(chest);

  // A stripe down the back, so "behind the avatar" is its own view.
  const stripe = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.5, 0.06), trimMat);
  stripe.position.set(0, 0.3 + 0.95 - 0.1, 0.29);
  avatar.add(stripe);

  scene.add(avatar);
}

// ---------------------------------------------------------------------------
// Agent
// ---------------------------------------------------------------------------

const agent = {
  pos: { x: meta.spawn.x, y: meta.spawn.y, z: 0 },
  yaw: Math.PI,
  // Positive pitch lifts the camera above the avatar, so the default looks down
  // at it from just behind its shoulders.
  pitch: 0.22,
  vy: 0,
  fly: false,
  // Crouch is a mode you switch on and off, not a button you hold down.
  crouch: false,
};

agent.pos.z = Math.max(heightAt(agent.pos.x, agent.pos.y), meta.waterHeight) + 0.02;

let restored = false;
if (saved && saved.agent) {
  const a = saved.agent;
  if (Number.isFinite(a.x) && Number.isFinite(a.y) && Number.isFinite(a.z)) {
    agent.pos.x = a.x;
    agent.pos.y = a.y;
    agent.pos.z = a.z;
    agent.yaw = Number.isFinite(a.yaw) ? a.yaw : agent.yaw;
    // Journal data is input, not gospel: keep a restored view inside sane limits.
    agent.pitch = Number.isFinite(a.pitch) ? clamp(a.pitch, PITCH_MIN, PITCH_MAX) : agent.pitch;
    agent.fly = !!a.fly;
    restored = true;
  }
}

// Fresh arrival: face the lowest ground, which is where the water is.
if (!restored) {
  let lowX = 0;
  let lowY = 0;
  let lowH = Infinity;
  for (let j = 0; j < T.height; j += 4) {
    for (let i = 0; i < T.width; i += 4) {
      const h = rawToMetres(heights[j * T.width + i]);
      if (h < lowH) {
        lowH = h;
        lowX = i * T.sampleSpacing;
        lowY = j * T.sampleSpacing;
      }
    }
  }
  agent.yaw = Math.atan2(lowX - agent.pos.x, lowY - agent.pos.y);
}

let grounded = false;
let dragging = false;
// How hard the sticks are pushing, so the camera knows when you are moving.
let moveMag = 0;

const keys = new Set();

const EDGE_MIN = 0.4;
const EDGE_MAX = size - 0.4;

// ---------------------------------------------------------------------------
// Tile hooks. One region for now; these become the sim handoff later.
// ---------------------------------------------------------------------------

let currentTile = { gx: meta.handle.gridX, gy: meta.handle.gridY };

function tileAt(x, y) {
  return { gx: Math.floor(x / size), gy: Math.floor(y / size) };
}

function onEnterTile(gx, gy) {
  currentTile = { gx, gy };
  console.log(`[tile] enter ${gx},${gy}`);
}

function onExitTile(gx, gy) {
  console.log(`[tile] exit ${gx},${gy}`);
}

onEnterTile(currentTile.gx, currentTile.gy);

// ---------------------------------------------------------------------------
// Saving: journal an agent op at most once a second.
// ---------------------------------------------------------------------------

let lastSent = { x: NaN, y: NaN, z: NaN, yaw: NaN, fly: null };
let lastSavedAt = saved && saved.savedAt ? saved.savedAt : 0;
let saving = false;

function agentOp() {
  return {
    type: 'agent.move',
    agent: {
      x: +agent.pos.x.toFixed(3),
      y: +agent.pos.y.toFixed(3),
      z: +agent.pos.z.toFixed(3),
      yaw: +agent.yaw.toFixed(4),
      pitch: +agent.pitch.toFixed(4),
      fly: agent.fly,
    },
  };
}

async function save(op) {
  saving = true;
  saveEl.classList.add('writing');
  try {
    const res = await fetch('/api/journal', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(op),
    });
    if (!res.ok) throw new Error(`${res.status}`);
    lastSavedAt = Date.now();
  } catch (err) {
    console.warn('[save] failed', err);
  } finally {
    saving = false;
    saveEl.classList.remove('writing');
  }
}

setInterval(() => {
  const a = agent.pos;
  const moved =
    Math.abs(a.x - lastSent.x) > 0.05 ||
    Math.abs(a.y - lastSent.y) > 0.05 ||
    Math.abs(a.z - lastSent.z) > 0.05 ||
    Math.abs(agent.yaw - lastSent.yaw) > 0.01 ||
    agent.fly !== lastSent.fly;
  if (!moved || saving) return;
  lastSent = { x: a.x, y: a.y, z: a.z, yaw: agent.yaw, fly: agent.fly };
  save(agentOp());
}, 1000);

addEventListener('pagehide', () => {
  const op = agentOp();
  const blob = new Blob([JSON.stringify(op)], { type: 'application/json' });
  if (navigator.sendBeacon) navigator.sendBeacon('/api/journal', blob);
});

// ---------------------------------------------------------------------------
// Local chat. Lines are journalled like any other op, so the region keeps its
// own record of what was said. Typing must not drive the avatar, and the sticks
// stay live while the soft keyboard is up.
// ---------------------------------------------------------------------------

const chatInput = $('chatinput');
const chatLog = $('chatlog');

function addChatLine(who, text) {
  const line = document.createElement('div');
  line.className = 'line';
  const name = document.createElement('b');
  name.textContent = `${who}: `;
  line.append(name, document.createTextNode(text));
  chatLog.append(line);
  while (chatLog.children.length > 4) chatLog.firstElementChild.remove();
  // Lines expire on their own: the chat stays a glance, not a permanent panel.
  setTimeout(() => {
    line.classList.add('gone');
    setTimeout(() => line.remove(), 600);
  }, 20000);
}

$('chatbar').addEventListener('submit', (e) => {
  e.preventDefault();
  const text = chatInput.value.trim();
  if (!text) return;
  chatInput.value = '';
  addChatLine('you', text);
  save({ type: 'chat.say', by: 'you', text });
  // Keep the caret in the box: on Android that keeps the keyboard up, so a
  // second line costs one tap instead of two.
  chatInput.focus();
});

// ---------------------------------------------------------------------------
// The utility bar: the tools a viewer docks along the bottom edge. Each button
// is a stand-in for a full viewer tool, so the ones without a sim behind them
// still answer honestly rather than doing nothing.
// ---------------------------------------------------------------------------

const mapPanel = $('mappanel');
const mapCanvas = $('map');
const mapCtx = mapCanvas.getContext('2d');
const mapMetaEl = $('mapmeta');
$('mapregion').textContent = `region ${meta.handle.gridX}-${meta.handle.gridY} · ${size} m`;
const tool = {
  chat: $('tool-chat'),
  people: $('tool-people'),
  inv: $('tool-inv'),
  map: $('tool-map'),
  fly: $('tool-fly'),
};

function toggleFly() {
  agent.fly = !agent.fly;
  agent.vy = 0;
  tool.fly.classList.toggle('on', agent.fly);
  // There is no crouching in the air: up there the down arrow is the descent
  // control, so switch the crouch off on the way up.
  if (agent.fly) setCrouch(false);
  toast(agent.fly ? 'flying' : 'walking');
}

// Crouch switches on with one press and off with the next, and the down arrow
// stays lit while you are down, so the mode is readable at a glance.
function setCrouch(on) {
  const next = agent.fly ? false : !!on;
  if (next === agent.crouch) return;
  agent.crouch = next;
  $('btn-down')?.classList.toggle('on', next);
  toast(next ? 'crouched' : 'standing');
}

function toggleCrouch() {
  if (agent.fly) return;
  setCrouch(!agent.crouch);
}

// Running is latched on the pad rather than held: a tap on the left stick queues
// it, the ring lights up, and moving now runs. Another tap is back to walking.
let runQueued = false;

function setRun(on) {
  const next = !!on;
  if (next === runQueued) return;
  runQueued = next;
  $('pad-move').classList.toggle('run', next);
  toast(next ? 'run queued' : 'walking');
}

function toggleRun() {
  setRun(!runQueued);
}

tool.fly.classList.toggle('on', agent.fly);
tool.fly.addEventListener('click', toggleFly);

// Chat and the keyboard are one control: opening chat focuses the input, which
// is what raises the soft keyboard, and closing it puts both away.
function setChatOpen(open) {
  document.body.classList.toggle('chat-open', open);
  tool.chat.classList.toggle('on', open);
  if (open) chatInput.focus();
  else chatInput.blur();
}

tool.chat.addEventListener('click', () =>
  setChatOpen(!document.body.classList.contains('chat-open'))
);

tool.people.addEventListener('click', () => toast('1 in region: you'));

// Inventory: a compact panel, empty until there is a sim to hand it objects.
const invPanel = $('invpanel');
tool.inv.addEventListener('click', () => {
  invPanel.hidden = !invPanel.hidden;
  document.body.classList.toggle('inv-open', !invPanel.hidden);
  tool.inv.classList.toggle('on', !invPanel.hidden);
});

// Minimap: a straight top-down drawing of the heightfield that is already in
// memory, with the agent on top. Drawn once into an offscreen canvas, then
// copied per update with the dot on top.
let mapOpen = false;
let mapBase = null;
let mapAt = 0;

function buildMapBase() {
  const N = mapCanvas.width;
  const base = document.createElement('canvas');
  base.width = N;
  base.height = N;
  const bctx = base.getContext('2d');
  const img = bctx.createImageData(N, N);
  const water = meta.waterHeight;
  const land = Math.max(1, T.maxHeight - water);
  for (let py = 0; py < N; py++) {
    for (let px = 0; px < N; px++) {
      const sx = Math.min(T.width - 1, Math.round((px / (N - 1)) * (T.width - 1)));
      // canvas y runs down, north runs up
      const sy = Math.min(T.height - 1, Math.round(((N - 1 - py) / (N - 1)) * (T.height - 1)));
      const h = rawToMetres(heights[sy * T.width + sx]);
      const i = (py * N + px) * 4;
      let r;
      let g;
      let b;
      if (h < water) {
        const t = clamp((water - h) / 8, 0, 1);
        r = 44 - 20 * t;
        g = 98 - 42 * t;
        b = 110 - 32 * t;
      } else if (h < water + 0.8) {
        r = 186;
        g = 172;
        b = 126;
      } else {
        const t = clamp((h - water) / land, 0, 1);
        r = 74 + 62 * t;
        g = 106 + 24 * t;
        b = 52 + 46 * t;
      }
      img.data[i] = r;
      img.data[i + 1] = g;
      img.data[i + 2] = b;
      img.data[i + 3] = 255;
    }
  }
  bctx.putImageData(img, 0, 0);
  mapBase = base;
}

function drawMap() {
  if (!mapBase) buildMapBase();
  const N = mapCanvas.width;
  mapCtx.drawImage(mapBase, 0, 0);
  const x = (agent.pos.x / size) * N;
  const y = (1 - agent.pos.y / size) * N;
  mapCtx.fillStyle = '#eaf2f5';
  mapCtx.strokeStyle = '#eaf2f5';
  mapCtx.lineWidth = Math.max(2, N * 0.012);
  mapCtx.beginPath();
  mapCtx.arc(x, y, N * 0.018, 0, Math.PI * 2);
  mapCtx.fill();
  mapCtx.beginPath();
  mapCtx.moveTo(x, y);
  // yaw 0 faces +y (north), which is up on the map
  mapCtx.lineTo(x + Math.sin(agent.yaw) * N * 0.075, y - Math.cos(agent.yaw) * N * 0.075);
  mapCtx.stroke();
}

function setMapOpen(open) {
  mapOpen = open;
  mapPanel.classList.toggle('compact', !open);
  tool.map.classList.toggle('on', open);
  if (open) drawMap();
}

tool.map.addEventListener('click', () => setMapOpen(!mapOpen));
// Tapping the panel folds it back to the metadata chip, and opens it again.
mapPanel.addEventListener('click', () => setMapOpen(!mapOpen));

// ---------------------------------------------------------------------------
// Input
// ---------------------------------------------------------------------------

let toastTimer = 0;
function toast(text) {
  toastEl.textContent = text;
  toastEl.classList.add('on');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toastEl.classList.remove('on'), 1200);
}

// Drag to look. No pointer lock: the same code path drives a mouse drag and a
// finger drag, and lock's synthetic movement events are unreliable.
startEl.addEventListener('pointerdown', () => {
  startEl.classList.add('hidden');
});

// Browser gestures that would otherwise steal a drag from the view: long-press
// callouts, right-click menus, two-finger pinch and double-tap zoom.
addEventListener('contextmenu', (e) => e.preventDefault());
addEventListener('dblclick', (e) => e.preventDefault(), { passive: false });
document.addEventListener('gesturestart', (e) => e.preventDefault());

let lookPrev = null;

canvas.addEventListener('pointerdown', (e) => {
  dragging = true;
  lookPrev = { x: e.clientX, y: e.clientY };
  // Touching the world means you are done talking: put the input and its
  // keyboard away rather than leaving them over the view.
  if (document.body.classList.contains('chat-open')) setChatOpen(false);
});

addEventListener('pointerup', () => {
  dragging = false;
  lookPrev = null;
});

addEventListener('pointercancel', () => {
  dragging = false;
  lookPrev = null;
});

addEventListener('pointermove', (e) => {
  if (!dragging || !lookPrev) return;
  // A drag orbits the camera rather than turning the avatar, which is what SL's
  // mouse does in its default view; moving swings the view back behind you.
  cam.orbit += (e.clientX - lookPrev.x) * CLICK_SENS;
  agent.pitch = clamp(agent.pitch + (e.clientY - lookPrev.y) * CLICK_SENS, PITCH_MIN, PITCH_MAX);
  lookPrev = { x: e.clientX, y: e.clientY };
});

// ---------------------------------------------------------------------------
// Touch controls: left stick walks and strafes, right stick turns the head,
// buttons for jump/rise and crouch/descend. Two independent pointers, so a
// thumb on each side works at the same time the way it does on a gamepad.
// ---------------------------------------------------------------------------

const held = new Set();

// Full-deflection look speed in radians per second.
const LOOK_YAW_RATE = 2.6;
const LOOK_PITCH_RATE = 1.7;

// Android first: touch controls are the default on anything with a touchscreen,
// and a keyboard or mouse plugged in adds to them instead of replacing them.
// `pointer: coarse` only describes the primary pointer, so a tablet with a
// trackpad attached would be missed; maxTouchPoints catches that case.
function showTouchControls() {
  document.body.classList.add('touch');
}

if (
  navigator.maxTouchPoints > 0 ||
  'ontouchstart' in window ||
  matchMedia('(any-pointer: coarse)').matches ||
  matchMedia('(pointer: coarse)').matches
) {
  showTouchControls();
}

// Belt and braces: several Android browsers report no touch points at all until
// something is actually touched, and in-app webviews can hide even that. The
// first real contact turns the controls on, so a missed detection costs one tap
// rather than leaving the viewer with no sticks.
addEventListener('touchstart', showTouchControls, { once: true, passive: true });
addEventListener(
  'pointerdown',
  (e) => {
    if (e.pointerType === 'touch') showTouchControls();
  },
  { passive: true }
);

// One analogue pad. Writes normalised deflection into a shared object: x right,
// y forward, both in [-1, 1]. Captures its own pointer, so both pads can be
// held at once and each ignores the other's finger.
function makePad(id, { onTap } = {}) {
  const padEl = $(id);
  const knobEl = padEl.querySelector('.knob');
  const out = { x: 0, y: 0 };
  let touchId = null;
  let mouseId = null;

  // A tap is not a drag: down and up in nearly the same place, quickly. The
  // left pad turns that into a click so it can latch running, which means the
  // gesture has to be told apart from a short push of the stick.
  const TAP_MS = 280;
  const TAP_SLOP = 12;
  let tapAt = null;

  const beginTap = (x, y) => {
    tapAt = { x, y, t: performance.now() };
  };

  const endTap = (x, y) => {
    if (!tapAt) return;
    const still = Math.hypot(x - tapAt.x, y - tapAt.y) < TAP_SLOP;
    const quick = performance.now() - tapAt.t < TAP_MS;
    tapAt = null;
    if (still && quick) onTap?.();
  };

  const place = (dx, dy) => {
    const r = padEl.getBoundingClientRect();
    knobEl.style.transform = `translate(calc(-50% + ${dx * r.width * 0.3}px), calc(-50% + ${dy * r.height * 0.3}px))`;
  };

  const apply = (clientX, clientY) => {
    const r = padEl.getBoundingClientRect();
    if (!r.width) return;
    let dx = (clientX - (r.left + r.width / 2)) / (r.width / 2);
    let dy = (clientY - (r.top + r.height / 2)) / (r.height / 2);
    const len = Math.hypot(dx, dy);
    if (len > 1) {
      dx /= len;
      dy /= len;
    }
    out.x = dx;
    out.y = -dy;
    place(dx, dy);
  };

  const hold = () => padEl.classList.add('active');

  const release = () => {
    touchId = null;
    mouseId = null;
    out.x = 0;
    out.y = 0;
    padEl.classList.remove('active');
    place(0, 0);
  };

  // Touch goes through the Touch Events API, not pointer capture: it is the path
  // every Android browser gets right, it keeps tracking a thumb that slides off
  // the ring, and two thumbs are just two identifiers.
  padEl.addEventListener(
    'touchstart',
    (e) => {
      e.preventDefault();
      hold();
      const t = e.changedTouches[0];
      if (touchId === null) {
        touchId = t.identifier;
        beginTap(t.clientX, t.clientY);
      }
      apply(t.clientX, t.clientY);
    },
    { passive: false }
  );

  padEl.addEventListener(
    'touchmove',
    (e) => {
      if (touchId === null) return;
      e.preventDefault();
      for (const t of e.changedTouches) {
        if (t.identifier === touchId) apply(t.clientX, t.clientY);
      }
    },
    { passive: false }
  );

  const endTouch = (e) => {
    for (const t of e.changedTouches) {
      if (t.identifier !== touchId) continue;
      // A cancelled touch is never a tap.
      if (e.type === 'touchend') endTap(t.clientX, t.clientY);
      else tapAt = null;
      release();
    }
  };
  padEl.addEventListener('touchend', endTouch);
  padEl.addEventListener('touchcancel', endTouch);

  // A mouse (desktop testing) drives the same pad through pointer events.
  padEl.addEventListener('pointerdown', (e) => {
    if (e.pointerType === 'touch') return;
    e.preventDefault();
    hold();
    mouseId = e.pointerId;
    beginTap(e.clientX, e.clientY);
    apply(e.clientX, e.clientY);
  });
  addEventListener('pointermove', (e) => {
    if (e.pointerId !== mouseId) return;
    apply(e.clientX, e.clientY);
  });
  for (const type of ['pointerup', 'pointercancel']) {
    addEventListener(type, (e) => {
      if (e.pointerId !== mouseId) return;
      // Mouse testing gets the same tap-to-run as a thumb does.
      if (type === 'pointerup') endTap(e.clientX, e.clientY);
      else tapAt = null;
      release();
    });
  }

  return out;
}

const movePad = makePad('pad-move', { onTap: toggleRun });
const lookPad = makePad('pad-look');

{
  const holdButton = (id, name, onPress) => {
    const el = $(id);
    el.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      held.add(name);
      onPress?.();
    });
    const release = () => held.delete(name);
    el.addEventListener('pointerup', release);
    el.addEventListener('pointercancel', release);
    el.addEventListener('pointerleave', release);
  };

  holdButton('btn-up', 'up', () => {
    if (!agent.fly && grounded) {
      // Jumping stands you up first, the way a viewer does.
      setCrouch(false);
      agent.vy = JUMP_SPEED;
      grounded = false;
    }
  });

  // The down arrow is a crouch switch on the ground and the descent control in
  // the air, so it is wired by hand instead of through holdButton.
  const downBtn = $('btn-down');
  downBtn.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    if (agent.fly) {
      held.add('down');
      return;
    }
    toggleCrouch();
  });
  const endDown = () => held.delete('down');
  downBtn.addEventListener('pointerup', endDown);
  downBtn.addEventListener('pointercancel', endDown);
  downBtn.addEventListener('pointerleave', endDown);

  // The fly toggle lives in the utility bar now; see toggleFly below.
}

addEventListener('keydown', (e) => {
  // While the caret is in the chat bar, keys are text, not controls.
  if (e.target instanceof HTMLInputElement || e.target?.isContentEditable) {
    if (e.code === 'Escape') setChatOpen(false);
    return;
  }
  if (e.code === 'Enter' || e.code === 'NumpadEnter') {
    e.preventDefault();
    setChatOpen(true);
    return;
  }
  if (e.code === 'Space') e.preventDefault();
  if (e.repeat && e.code === 'Space') return;
  keys.add(e.code);

  if (e.code === 'KeyF') {
    toggleFly();
  }
  if (e.code === 'KeyB') {
    bounds.visible = !bounds.visible;
    toast(bounds.visible ? 'bounds shown' : 'bounds hidden');
  }
  if (e.code === 'KeyC' && !e.repeat) {
    // Walking this is the crouch switch; flying, KeyC is read as "descend" a
    // few times a second by the movement code.
    toggleCrouch();
  }
  if (e.code === 'Space' && !agent.fly && grounded) {
    agent.vy = JUMP_SPEED;
    grounded = false;
  }
});

addEventListener('keyup', (e) => {
  keys.delete(e.code);
});

addEventListener('blur', () => keys.clear());

addEventListener('resize', () => {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight, false);
});

// The soft keyboard shrinks the visual viewport instead of the layout viewport
// on Android, so everything that lives near the bottom lifts by its height and
// the view stays playable underneath. --kb is read by the sticks, buttons and
// chat bar in style.css.
const viewport = window.visualViewport;
function syncKeyboardInset() {
  const raw = viewport
    ? Math.round(window.innerHeight - viewport.height - viewport.offsetTop)
    : 0;
  // Never let a bad measurement shove the controls off the screen: anything over
  // half the viewport is nonsense, not a keyboard.
  const hidden = Number.isFinite(raw) ? clamp(raw, 0, Math.round(window.innerHeight * 0.5)) : 0;
  document.documentElement.style.setProperty('--kb', `${hidden}px`);
}
if (viewport) {
  viewport.addEventListener('resize', syncKeyboardInset);
  viewport.addEventListener('scroll', syncKeyboardInset);
}
addEventListener('resize', syncKeyboardInset);
addEventListener('orientationchange', syncKeyboardInset);
syncKeyboardInset();

// ---------------------------------------------------------------------------
// Browser chrome. Some mobile browsers — in-app viewers especially — float the
// back button, keyboard button, tab counter and address bar *over* the page
// instead of shrinking it, so they land across the viewer's own controls. Those
// buttons cannot be moved or drawn over from a page. What the page can do is
// hand them a strip of their own and make it look like part of the viewer: the
// space is reserved, painted near-black, and the tool bar sits immediately above
// it, so the browser's row reads as the bottom row of the same bar.
// Installed or fullscreen there is no browser, so both reservations are 0.
// ---------------------------------------------------------------------------

const CHROME_TOP = 54;
const CHROME_BOTTOM = 92;

function syncBrowserChrome() {
  const standalone =
    matchMedia('(display-mode: standalone)').matches ||
    matchMedia('(display-mode: fullscreen)').matches ||
    navigator.standalone === true;
  const screenHeight = window.screen?.height || 0;
  // A browser that made room for its own chrome leaves the page much shorter than
  // the screen. A page that is nearly screen-height is one being floated over.
  const floated = !standalone && screenHeight > 0 && screenHeight - window.innerHeight < 70;
  document.body.classList.toggle('chrome-overlay', floated);
  const root = document.documentElement.style;
  root.setProperty('--chrome-top', floated ? `${CHROME_TOP}px` : '0px');
  root.setProperty('--chrome-bottom', floated ? `${CHROME_BOTTOM}px` : '0px');
}

addEventListener('resize', syncBrowserChrome);
addEventListener('orientationchange', syncBrowserChrome);
syncBrowserChrome();

// ---------------------------------------------------------------------------
// Loop
// ---------------------------------------------------------------------------

let edgeTimer = 0;
function showEdge() {
  edgeEl.classList.add('on');
  clearTimeout(edgeTimer);
  edgeTimer = setTimeout(() => edgeEl.classList.remove('on'), 900);
}

function updateAgent(dt) {
  const flying = agent.fly;
  const running = keys.has('ShiftLeft') || keys.has('ShiftRight') || runQueued;
  const speed = flying ? FLY_SPEED : running ? RUN_SPEED : agent.crouch ? CROUCH_SPEED : WALK_SPEED;

  let fwd = (keys.has('KeyW') ? 1 : 0) - (keys.has('KeyS') ? 1 : 0) + movePad.y;
  let str = (keys.has('KeyD') ? 1 : 0) - (keys.has('KeyA') ? 1 : 0) + movePad.x;
  const mag = Math.hypot(fwd, str);
  moveMag = Math.min(1, mag);
  if (mag > 1) {
    fwd /= mag;
    str /= mag;
  }

  const sinY = Math.sin(agent.yaw);
  const cosY = Math.cos(agent.yaw);
  // SL yaw 0 faces +y (north); right-hand vector is (cos, -sin).
  const vx = (sinY * fwd + cosY * str) * speed;
  const vy = (cosY * fwd - sinY * str) * speed;

  let nx = agent.pos.x + vx * dt;
  let ny = agent.pos.y + vy * dt;

  const hitX = nx < EDGE_MIN || nx > EDGE_MAX;
  const hitY = ny < EDGE_MIN || ny > EDGE_MAX;
  if (hitX || hitY) showEdge();
  nx = clamp(nx, EDGE_MIN, EDGE_MAX);
  ny = clamp(ny, EDGE_MIN, EDGE_MAX);
  agent.pos.x = nx;
  agent.pos.y = ny;

  const t = tileAt(nx, ny);
  if (t.gx !== currentTile.gx || t.gy !== currentTile.gy) {
    onExitTile(currentTile.gx, currentTile.gy);
    onEnterTile(t.gx, t.gy);
  }

  const ground = heightAt(agent.pos.x, agent.pos.y);
  const floor = Math.max(ground, meta.waterHeight - 0.6);

  if (flying) {
    const up = (keys.has('Space') || held.has('up') ? 1 : 0) - (keys.has('KeyC') || held.has('down') ? 1 : 0);
    agent.pos.z = Math.max(floor + EYE_HEIGHT * 0.1, agent.pos.z + up * speed * dt);
    agent.vy = 0;
    grounded = false;
  } else {
    agent.vy -= GRAVITY * dt;
    agent.pos.z += agent.vy * dt;
    if (agent.pos.z <= floor) {
      agent.pos.z = floor;
      agent.vy = 0;
      grounded = true;
    } else {
      grounded = false;
    }
  }
}

const clock = new THREE.Clock();
let frames = 0;
let fpsAt = performance.now();
let fps = 0;
let hudAt = 0;
// Eye height eases between standing and crouching instead of snapping.
let eye = EYE_HEIGHT;

function updateLook(dt) {
  if (!lookPad.x && !lookPad.y) return;
  // The stick turns the avatar and the camera comes with it, the way SL's arrow
  // keys turn you in its default view rather than orbiting the view.
  agent.yaw += lookPad.x * LOOK_YAW_RATE * dt;
  // Push the right stick up to look up: the camera drops toward the ground.
  agent.pitch = clamp(agent.pitch - lookPad.y * LOOK_PITCH_RATE * dt, PITCH_MIN, PITCH_MAX);
}

function frame() {
  const dt = Math.min(clock.getDelta(), 0.1);
  updateLook(dt);
  updateAgent(dt);

  const eyeTarget = agent.crouch && !agent.fly ? CROUCH_EYE_HEIGHT : EYE_HEIGHT;
  eye += (eyeTarget - eye) * Math.min(1, dt * 12);

  // The body follows the agent, and squashes a little when crouched so the mode
  // is visible from outside, not just from the lower viewpoint.
  toThree(agent.pos, camera.position);
  avatar.position.copy(camera.position);
  avatar.rotation.y = -agent.yaw;
  avatar.scale.y = 0.55 + 0.45 * (eyeTarget / EYE_HEIGHT);

  // SL's default view: a third person camera behind the avatar that returns
  // there as soon as you move, so a drag to orbit is a look, not a turn.
  if (moveMag > 0.05) cam.orbit *= Math.max(0, 1 - dt * 6);
  const camYaw = agent.yaw + cam.orbit;
  const lookZ = agent.pos.z + eye - 0.12;
  const back = CAM_DISTANCE * Math.cos(agent.pitch);
  const cx = agent.pos.x - Math.sin(camYaw) * back;
  const cy = agent.pos.y - Math.cos(camYaw) * back;
  // The camera keeps itself off the ground and out of the water, the way SL's
  // camera is deflected by the world instead of clipping through it.
  const cz = Math.max(
    agent.pos.z + eye - 0.12 + CAM_DISTANCE * Math.sin(agent.pitch),
    heightAt(cx, cy) + 0.45,
    meta.waterHeight + 0.3
  );
  toThree({ x: cx, y: cy, z: cz }, camera.position);
  camera.lookAt(toThree({ x: agent.pos.x, y: agent.pos.y, z: lookZ }, _camTarget));

  sky.position.copy(camera.position);

  renderer.render(scene, camera);

  frames++;
  const now = performance.now();
  if (now - fpsAt > 500) {
    fps = Math.round((frames * 1000) / (now - fpsAt));
    frames = 0;
    fpsAt = now;
  }

  if (mapOpen && now - mapAt > 200) {
    mapAt = now;
    drawMap();
  }

  // One readout, in the map chip: where you are, which way you face, how the
  // frame rate is doing and whether your position has been written yet.
  if (now - hudAt > 120) {
    hudAt = now;
    const p = agent.pos;
    const ago = lastSavedAt ? `${Math.round((Date.now() - lastSavedAt) / 1000)}s ago` : 'not yet';
    const bearing = Math.round((((agent.yaw * 180) / Math.PI) % 360 + 360) % 360);
    mapMetaEl.textContent = `x ${p.x.toFixed(1)} · y ${p.y.toFixed(1)} · z ${p.z.toFixed(1)} · facing ${bearing}°`;
    mapStatsEl.textContent = `${fps} fps · ${agent.fly ? 'fly' : 'walk'}`;
    saveEl.textContent = saving ? 'saving…' : `saved ${ago}`;
  }

  requestAnimationFrame(frame);
}

// Prototype debug handle, so the scene can be inspected from the console.
window.__dbg = { THREE, scene, camera, renderer, agent, avatar, cam, heightAt, meta, movePad, lookPad, setMapOpen, drawMap, toggleFly, syncBrowserChrome };

frame();
