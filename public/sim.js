import { clamp } from './coords.js';
import { PITCH_MIN, PITCH_MAX } from './camera.js';
import { EYE_HEIGHT } from './avatar.js';

// ---------------------------------------------------------------------------
// The simulation: where you are, how you move, and nothing about how it looks.
//
// It reads the sticks and the keys it is handed each frame and writes the agent's
// position and bearing. It never touches the camera, the DOM or the renderer, so
// movement can be reasoned about — and fixed — without any of them present.
// ---------------------------------------------------------------------------

export const WALK_SPEED = 3.2;
export const RUN_SPEED = 6.0;
export const CROUCH_SPEED = 1.6;
export const FLY_SPEED = 10.0;
export const GRAVITY = 9.8;
export const JUMP_SPEED = 4.9;
// How long the up control has to be held, in the air, before it becomes flight.
const TAKEOFF_MS = 400;

export function createSim({ meta, T, heights, rawToMetres, heightAt }) {
  const size = meta.size;
  const EDGE_MIN = 0.4;
  const EDGE_MAX = size - 0.4;

  const agent = {
    pos: { x: meta.spawn.x, y: meta.spawn.y, z: 0 },
    yaw: Math.PI,
    // Positive pitch lifts the camera above the avatar in the third person view,
    // and is read inverted as a look direction in mouselook. One number, so the
    // two views cannot drift apart.
    pitch: 0.22,
    vy: 0,
    fly: false,
    // Crouch is a mode you switch on and off, not a button you hold down.
    crouch: false,
  };

  agent.pos.z = Math.max(heightAt(agent.pos.x, agent.pos.y), meta.waterHeight) + 0.02;

  const state = {
    grounded: false,
    // How hard the sticks are pushing, so the camera knows when you are moving.
    moveMag: 0,
    // Set for one frame when a step was stopped by the region edge.
    edgeHit: false,
    // When the up control went down, so holding it can take you off the ground.
    upHeldAt: 0,
    // Set for one frame when a hold turned into flight, or a descent into a
    // landing; main.js turns the fly button on and off to match.
    tookOff: false,
    landed: false,
  };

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

  // A saved agent, if the host has one, is where you resume. Journal data is
  // input, not gospel: a restored view is kept inside sane limits.
  function restore(saved) {
    const a = saved && saved.agent;
    if (!a) return false;
    if (!(Number.isFinite(a.x) && Number.isFinite(a.y) && Number.isFinite(a.z))) return false;
    agent.pos.x = a.x;
    agent.pos.y = a.y;
    agent.pos.z = a.z;
    agent.yaw = Number.isFinite(a.yaw) ? a.yaw : agent.yaw;
    agent.pitch = Number.isFinite(a.pitch) ? clamp(a.pitch, PITCH_MIN, PITCH_MAX) : agent.pitch;
    agent.fly = !!a.fly;
    return true;
  }

  // Fresh arrival: face the lowest ground, which is where the water is.
  function faceLowGround() {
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

  // The right stick turns you, the way SL's arrow keys turn you in its default
  // view rather than orbiting the view.
  function look(dt, lookPad) {
    if (!lookPad.x && !lookPad.y) return;
    agent.yaw += lookPad.x * 2.6 * dt;
    // Push the right stick up to look up: the view drops toward the ground.
    agent.pitch = clamp(agent.pitch - lookPad.y * 1.7 * dt, PITCH_MIN, PITCH_MAX);
  }

  function jump() {
    if (agent.fly || !state.grounded) return false;
    agent.vy = JUMP_SPEED;
    state.grounded = false;
    return true;
  }

  // Straight up or down by a step, without needing a key held down. A press that
  // arrives and ends on its own has to be enough to move you, because on some
  // webviews a long press is ended by the system the moment it starts.
  function vertical(metres) {
    const ground = heightAt(agent.pos.x, agent.pos.y);
    const floor = Math.max(ground, meta.waterHeight - 0.6);
    const next = agent.pos.z + metres;
    if (next <= floor) {
      agent.pos.z = floor;
      agent.vy = 0;
      state.grounded = true;
      if (agent.fly) {
        agent.fly = false;
        state.landed = true;
      }
      return;
    }
    agent.pos.z = next;
    state.grounded = false;
  }

  function step(dt, { movePad, keys, held, running }) {
    // SL's jump key is also its fly key: hold it after you leave the ground and
    // you take off instead of dropping back down. The same is true of the up
    // arrow on the screen, which is why a tap and a hold mean different things.
    const upKey = keys.has('Space') || held.has('up');
    if (upKey && !state.upHeldAt) state.upHeldAt = performance.now();
    if (!upKey) state.upHeldAt = 0;
    if (upKey && !agent.fly && !state.grounded && performance.now() - state.upHeldAt > TAKEOFF_MS) {
      agent.fly = true;
      agent.vy = 0;
      state.tookOff = true;
    }

    const flying = agent.fly;
    const speed = flying ? FLY_SPEED : running ? RUN_SPEED : agent.crouch ? CROUCH_SPEED : WALK_SPEED;

    let fwd = (keys.has('KeyW') ? 1 : 0) - (keys.has('KeyS') ? 1 : 0) + movePad.y;
    let str = (keys.has('KeyD') ? 1 : 0) - (keys.has('KeyA') ? 1 : 0) + movePad.x;
    const mag = Math.hypot(fwd, str);
    state.moveMag = Math.min(1, mag);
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
    if (hitX || hitY) state.edgeHit = true;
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
      const next = agent.pos.z + up * speed * dt;
      if (up < 0 && next <= floor) {
        // Straight down onto the ground: that is a landing, not a hover a hand's
        // width above it, so flying ends where your feet do.
        agent.pos.z = floor;
        agent.fly = false;
        agent.vy = 0;
        state.grounded = true;
        state.landed = true;
      } else {
        agent.pos.z = Math.max(floor + EYE_HEIGHT * 0.1, next);
        agent.vy = 0;
        state.grounded = false;
      }
    } else {
      agent.vy -= GRAVITY * dt;
      agent.pos.z += agent.vy * dt;
      if (agent.pos.z <= floor) {
        agent.pos.z = floor;
        agent.vy = 0;
        state.grounded = true;
      } else {
        state.grounded = false;
      }
    }
  }

  onEnterTile(currentTile.gx, currentTile.gy);

  return { agent, state, restore, faceLowGround, look, step, jump, vertical };
}
