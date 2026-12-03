import { clamp } from './coords.js';
import { PITCH_MIN, PITCH_MAX } from './camera.js';
import { EYE_HEIGHT } from './avatar.js';

// ---------------------------------------------------------------------------
// The simulation: where you are, how you move, and nothing about how it looks.
//
// It reads the stick and the controls it is handed each frame and writes the
// agent's position and bearing. It never touches the camera, the DOM or the
// renderer, so movement can be reasoned about — and fixed — without any of them
// present.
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
  const EDGE_MIN = 0.4;
  const EDGE_MAX = meta.size - 0.4;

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

  const state = {
    grounded: true,
    // How hard the stick is pushing, so the camera knows when you are moving.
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

  agent.pos.z = floorAt() + 0.02;

  let currentTile = { gx: meta.handle.gridX, gy: meta.handle.gridY };

  // The surface you stand on: terrain, or the water's edge over deep water, so a
  // swimmer still has a floor rather than sinking for ever.
  function floorAt() {
    return Math.max(heightAt(agent.pos.x, agent.pos.y), meta.waterHeight - 0.6);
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

  // Straight up or down by a step, without needing a control held down: a press
  // that arrives and ends on its own has to be enough to move you.
  function vertical(metres) {
    const floor = floorAt();
    const next = agent.pos.z + metres;
    if (next <= floor) {
      // Down onto the ground is a landing, not a hover a hand's width above it.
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
    const upHeld = keys.has('Space') || held.has('up');
    const downHeld = keys.has('KeyC') || held.has('down');

    // SL's jump control is also its fly control: hold it after you leave the
    // ground and you take off instead of dropping back down. The same is true of
    // the up arrow on the screen, which is why a tap and a hold differ.
    if (upHeld && !state.upHeldAt) state.upHeldAt = performance.now();
    if (!upHeld) state.upHeldAt = 0;
    if (upHeld && !agent.fly && !state.grounded && performance.now() - state.upHeldAt > TAKEOFF_MS) {
      agent.fly = true;
      agent.vy = 0;
      state.tookOff = true;
    }

    const speed = agent.fly ? FLY_SPEED : running ? RUN_SPEED : agent.crouch ? CROUCH_SPEED : WALK_SPEED;

    // Walking is horizontal only: on the ground the terrain sets your height, and
    // in the air the climb control does.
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
    // SL yaw 0 faces +y (north); the right-hand vector is (cos, -sin).
    const vx = (sinY * fwd + cosY * str) * speed;
    const vy = (cosY * fwd - sinY * str) * speed;

    let nx = clamp(agent.pos.x + vx * dt, EDGE_MIN, EDGE_MAX);
    let ny = clamp(agent.pos.y + vy * dt, EDGE_MIN, EDGE_MAX);
    if (nx !== agent.pos.x + vx * dt || ny !== agent.pos.y + vy * dt) state.edgeHit = true;
    agent.pos.x = nx;
    agent.pos.y = ny;

    const tile = { gx: Math.floor(nx / meta.size), gy: Math.floor(ny / meta.size) };
    if (tile.gx !== currentTile.gx || tile.gy !== currentTile.gy) {
      onExitTile(currentTile.gx, currentTile.gy);
      onEnterTile(tile.gx, tile.gy);
    }

    const floor = floorAt();

    if (agent.fly) {
      const up = (upHeld ? 1 : 0) - (downHeld ? 1 : 0);
      const next = agent.pos.z + up * speed * dt;
      if (up < 0 && next <= floor) {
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
