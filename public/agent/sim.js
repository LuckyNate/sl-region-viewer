import { clamp } from '../world/coords.js';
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

// Second Life's own movement rates, in metres per second: walk 3.2, run 5.13,
// crouch walk 2.0, fly 16.0, and 22.87 straight down. These are quoted from the
// simulator's published numbers rather than tuned until they felt right, because
// a viewer that walks at a different pace from the region is drawing a different
// avatar — and every stride, and every animation's feet, is measured against
// these.
export const WALK_SPEED = 3.2;
export const RUN_SPEED = 5.13;
export const CROUCH_SPEED = 2.0;
export const FLY_SPEED = 16.0;
export const FLY_DOWN_SPEED = 22.87;
// Gravity is the simulator's 9.8. The jump impulse below is still a guess: it has
// not been checked against the height an avatar actually clears in world.
export const GRAVITY = 9.8;
export const JUMP_SPEED = 4.9;

// How long the up control has to be held, in the air, before it becomes flight.
const TAKEOFF_MS = 400;

export function createSim({ meta, heightAt, bounds, supportAt, blockedAt }) {
  // The sim runs across the whole ring, not one region: you are stopped at the
  // far side of the stand-ins, so walking over a region border is ordinary
  // movement and the seam is nothing to the simulation.
  const EDGE_MIN_X = bounds.minX + 0.4;
  const EDGE_MIN_Y = bounds.minY + 0.4;
  const EDGE_MAX_X = bounds.maxX - 0.4;
  const EDGE_MAX_Y = bounds.maxY - 0.4;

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
    // Set for one frame when a step was stopped by the edge of the ring.
    edgeHit: false,
    // The region you are in, and a flag for one frame when it changes, so the
    // map and the readouts can follow you across a border.
    tile: { gx: meta.handle.gridX, gy: meta.handle.gridY },
    tileChanged: false,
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
  // swimmer still has a floor rather than sinking for ever. Prim tops are floor
  // too, so what you build is something you can stand on; physics.js answers for
  // them and knows nothing about walking.
  function floorAt() {
    const base = Math.max(heightAt(agent.pos.x, agent.pos.y), meta.waterHeight - 0.6);
    return supportAt ? Math.max(base, supportAt(agent.pos.x, agent.pos.y, agent.pos.z)) : base;
  }

  function onEnterTile(gx, gy) {
    currentTile = { gx, gy };
    state.tile = { gx, gy };
    state.tileChanged = true;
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
    // A journal written before the ring existed can name a position outside it.
    agent.pos.x = clamp(a.x, EDGE_MIN_X, EDGE_MAX_X);
    agent.pos.y = clamp(a.y, EDGE_MIN_Y, EDGE_MAX_Y);
    agent.pos.z = a.z;
    agent.yaw = Number.isFinite(a.yaw) ? a.yaw : agent.yaw;
    agent.pitch = Number.isFinite(a.pitch) ? clamp(a.pitch, PITCH_MIN, PITCH_MAX) : agent.pitch;
    agent.fly = !!a.fly;
    return true;
  }

  // Fresh arrival: face the lowest ground, which is where the water is. The
  // ground is the seed, so this asks it rather than a file's samples — the whole
  // cell is sampled, however far the world now goes.
  function faceLowGround() {
    const size = meta.size;
    const gx = Math.floor(agent.pos.x / size);
    const gy = Math.floor(agent.pos.y / size);
    let lowX = agent.pos.x;
    let lowY = agent.pos.y;
    let lowH = Infinity;
    for (let j = 0; j <= 64; j++) {
      for (let i = 0; i <= 64; i++) {
        const x = gx * size + (i / 64) * size;
        const y = gy * size + (j / 64) * size;
        const h = heightAt(x, y);
        if (h < lowH) {
          lowH = h;
          lowX = x;
          lowY = y;
        }
      }
    }
    agent.yaw = Math.atan2(lowX - agent.pos.x, lowY - agent.pos.y);
  }

  // A place you go to rather than walk to: the same shape a launch restores,
  // applied now. The tile it lands in is announced instead of walked into, so the
  // map and the region's prims follow the one path a crossing already takes.
  function teleport(at) {
    if (!at) return false;
    agent.pos.x = clamp(at.x, EDGE_MIN_X, EDGE_MAX_X);
    agent.pos.y = clamp(at.y, EDGE_MIN_Y, EDGE_MAX_Y);
    agent.pos.z = Number.isFinite(at.z) ? at.z : floorAt();
    agent.yaw = Number.isFinite(at.yaw) ? at.yaw : agent.yaw;
    agent.pitch = Number.isFinite(at.pitch) ? clamp(at.pitch, PITCH_MIN, PITCH_MAX) : agent.pitch;
    agent.fly = !!at.fly;
    agent.vy = 0;
    state.grounded = !agent.fly;

    const gx = Math.floor(agent.pos.x / meta.size);
    const gy = Math.floor(agent.pos.y / meta.size);
    if (gx !== currentTile.gx || gy !== currentTile.gy) {
      onExitTile(currentTile.gx, currentTile.gy);
      onEnterTile(gx, gy);
    }
    return true;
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

  function step(dt, { movePad, keys, held, running, heading }) {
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

    // Forward is where the camera looks, so pushing the stick forward always
    // walks away from the camera, whichever way it has been swung.
    const sinY = Math.sin(heading);
    const cosY = Math.cos(heading);
    // SL yaw 0 faces +y (north); the right-hand vector is (cos, -sin).
    const vx = (sinY * fwd + cosY * str) * speed;
    const vy = (cosY * fwd - sinY * str) * speed;
    // The body turns to face the way it is going.
    if (mag > 0.01) agent.yaw = Math.atan2(vx, vy);

    let nx = clamp(agent.pos.x + vx * dt, EDGE_MIN_X, EDGE_MAX_X);
    let ny = clamp(agent.pos.y + vy * dt, EDGE_MIN_Y, EDGE_MAX_Y);
    if (nx !== agent.pos.x + vx * dt || ny !== agent.pos.y + vy * dt) state.edgeHit = true;
    // A solid prim stops that direction and only that one, so a wall is slid
    // along instead of sticking to.
    if (blockedAt && blockedAt(nx, agent.pos.y, agent.pos.z)) nx = agent.pos.x;
    if (blockedAt && blockedAt(agent.pos.x, ny, agent.pos.z)) ny = agent.pos.y;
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
      // Descending is its own rate in Second Life, and faster than climbing.
      const climb = up < 0 ? FLY_DOWN_SPEED : FLY_SPEED;
      const next = agent.pos.z + up * climb * dt;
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

  return { agent, state, restore, teleport, faceLowGround, step, jump, vertical };
}
