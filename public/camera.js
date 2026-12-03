import * as THREE from '/vendor/three.module.js';
import { clamp, toThree } from './coords.js';

// ---------------------------------------------------------------------------
// The camera rig.
//
// Second Life's default view is a third person camera behind the avatar, which
// a drag orbits and which movement pulls back into line. Pinching in walks that
// camera forward until it reaches the avatar's eyes, and there it becomes
// mouselook: the camera sits at eye height, the body is hidden, and dragging
// turns you instead of orbiting around you. Pinch back out and it is the third
// person camera again.
//
// The rig only reads the agent (position, yaw, pitch); it never moves it except
// for the drag that mouselook turns into a turn, which is a look by definition.
// ---------------------------------------------------------------------------

const DIST_MAX = 4.2; // parked behind the avatar
const DIST_MIN = 0.28; // fully pinched in; above zero so a pinch back out can grow it
const MOUSELOOK_AT = 0.55; // closer than this and you are inside your head
const CLICK_SENS = 0.0022; // radians per pixel of drag

export const PITCH_MIN = -0.45;
export const PITCH_MAX = 1.15;

export function createCameraRig({ camera, avatar, agent, heightAt, waterHeight }) {
  const state = {
    orbit: 0, // yaw offset from the avatar, added by dragging and eased away by moving
    dist: DIST_MAX,
    mouselook: false,
  };

  const lookTarget = new THREE.Vector3();
  const eyePoint = new THREE.Vector3();

  function setDist(d) {
    state.dist = clamp(d, DIST_MIN, DIST_MAX);
    state.mouselook = state.dist <= MOUSELOOK_AT;
  }

  // factor > 1 pulls the camera in, because a pinch out is a zoom in.
  function zoom(factor) {
    if (!Number.isFinite(factor) || factor <= 0 || factor === 1) return;
    setDist(state.dist / factor);
  }

  // A drag is a look. In the third person camera there is an orbit to move; in
  // mouselook there is not, so the same drag turns the avatar, which is what
  // SL's mouse does once you are behind your own eyes.
  function drag(dx, dy) {
    if (state.mouselook) agent.yaw += dx * CLICK_SENS;
    else state.orbit += dx * CLICK_SENS;
    agent.pitch = clamp(agent.pitch + dy * CLICK_SENS, PITCH_MIN, PITCH_MAX);
  }

  function update(dt, eye, moveMag) {
    const eyeZ = agent.pos.z + eye;

    if (state.mouselook) {
      // At the eyes, looking where you look. View pitch is the negative of the
      // orbit pitch, so one stored pitch drives both views without a second
      // number to keep in step.
      toThree({ x: agent.pos.x, y: agent.pos.y, z: eyeZ }, camera.position);
      const p = -agent.pitch;
      const cp = Math.cos(p);
      lookTarget.set(
        camera.position.x + Math.sin(agent.yaw) * cp,
        camera.position.y + Math.sin(p),
        camera.position.z - Math.cos(agent.yaw) * cp
      );
      camera.lookAt(lookTarget);
      // You are inside the head; a body drawn there would be a screen of capsule.
      avatar.visible = false;
      return;
    }

    avatar.visible = true;
    // Moving pulls the view back behind you, so an orbit is a look, not a turn.
    if (moveMag > 0.05) state.orbit *= Math.max(0, 1 - dt * 6);

    const camYaw = agent.yaw + state.orbit;
    const lookZ = eyeZ - 0.12;
    const back = state.dist * Math.cos(agent.pitch);
    const cx = agent.pos.x - Math.sin(camYaw) * back;
    const cy = agent.pos.y - Math.cos(camYaw) * back;
    // The camera keeps itself off the ground and out of the water, the way SL's
    // camera is deflected by the world instead of clipping through it.
    const cz = Math.max(lookZ + state.dist * Math.sin(agent.pitch), heightAt(cx, cy) + 0.45, waterHeight + 0.3);

    toThree({ x: cx, y: cy, z: cz }, camera.position);
    toThree({ x: agent.pos.x, y: agent.pos.y, z: lookZ }, eyePoint);
    camera.lookAt(eyePoint);
  }

  return { state, update, drag, zoom, setDist, DIST_MAX, DIST_MIN };
}
