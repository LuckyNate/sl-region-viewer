import * as THREE from '/vendor/three.module.js';
import { clamp } from '../world/coords.js';

// ---------------------------------------------------------------------------
// The camera rig.
//
// Second Life's default view is a third person camera behind the avatar, which
// orbits it. The right stick is the only thing that moves it: sideways swings it
// around the avatar, up and down raises and lowers it. Nothing else on the screen
// turns it, so there is one way to look and no gesture fighting another.
//
// The camera owns its heading, and walking goes where the camera looks: the
// simulation reads this heading, not the body's, so pushing forward always takes
// you away from the camera. The body then turns to face the way it is going,
// which is what keeps it from walking backwards from the viewer's point of view.
//
// Pinching in walks that camera forward until it reaches the avatar's eyes, and
// there it becomes mouselook: the camera sits at eye height, the body is hidden,
// and the stick turns you. Pinch back out and it is third person again.
// ---------------------------------------------------------------------------

const DIST_MAX = 4.2; // parked behind the avatar
const DIST_MIN = 0.28; // fully pinched in; above zero so a pinch back out can grow it
const MOUSELOOK_AT = 0.55; // closer than this and you are inside your head

// Radians per second at full deflection of the right stick.
const TURN_RATE = 2.6;
const PITCH_RATE = 1.7;

export const PITCH_MIN = -0.45;
export const PITCH_MAX = 1.15;

export function createCameraRig({ camera, avatar, frame, agent, heightAt, waterHeight }) {
  const state = {
    // The heading the camera looks along, around the avatar. It starts pointing
    // the way the body does, so the first view is the one you arrived in.
    yaw: agent.yaw,
    // Positive pitch lifts the camera above the avatar and looks down on it; it
    // is read inverted as a look direction in mouselook. One number, so the two
    // views cannot drift apart.
    pitch: clamp(agent.pitch, PITCH_MIN, PITCH_MAX),
    dist: DIST_MAX,
    mouselook: false,
  };

  const lookTarget = new THREE.Vector3();
  const eyePoint = new THREE.Vector3();

  // The rig reasons in region coordinates, like the rest of the world, and steps
  // into the scene's axes only to stand the camera somewhere.
  function toWorld(p, out) {
    return frame.localToWorld(out.set(p.x, p.y, p.z));
  }

  function setDist(d) {
    state.dist = clamp(d, DIST_MIN, DIST_MAX);
    state.mouselook = state.dist <= MOUSELOOK_AT;
  }

  // factor > 1 pulls the camera in, because a pinch out is a zoom in.
  function zoom(factor) {
    if (!Number.isFinite(factor) || factor <= 0 || factor === 1) return;
    setDist(state.dist / factor);
  }

  // The right stick, and only the right stick: x swings the camera around the
  // avatar, y raises and lowers it.
  function turn(x, y, dt) {
    if (x) state.yaw += x * TURN_RATE * dt;
    if (y) state.pitch = clamp(state.pitch - y * PITCH_RATE * dt, PITCH_MIN, PITCH_MAX);
    // The journal keeps the camera's pitch with the agent's, so a resumed
    // session looks the way it did when it was saved.
    agent.pitch = state.pitch;
  }

  // One step of turning, for the arrow that swings you where you stand: the
  // same yaw the stick drives, applied once instead of held.
  function turnBy(radians) {
    state.yaw += radians;
  }

  // Another camera has the frame: the body is drawn again, whichever view this
  // one was left in. A mouselook head hides it, and a camera standing outside the
  // body should not inherit that.
  function release() {
    avatar.visible = true;
  }

  function update(dt, eye) {
    const eyeZ = agent.pos.z + eye;

    if (state.mouselook) {
      // At the eyes, looking where you look. View pitch is the negative of the
      // orbit pitch, so one stored pitch drives both views without a second
      // number to keep in step.
      toWorld({ x: agent.pos.x, y: agent.pos.y, z: eyeZ }, camera.position);
      const p = -state.pitch;
      const cp = Math.cos(p);
      // Where you look, in region terms: yaw round the vertical, pitch up and
      // down, measured in the same axes the sim walks in.
      toWorld(
        {
          x: agent.pos.x + Math.sin(state.yaw) * cp,
          y: agent.pos.y + Math.cos(state.yaw) * cp,
          z: eyeZ + Math.sin(p),
        },
        lookTarget
      );
      camera.lookAt(lookTarget);
      // You are inside the head; the body drawn there would fill the screen.
      avatar.visible = false;
      return;
    }

    avatar.visible = true;

    const camYaw = state.yaw;
    const lookZ = eyeZ - 0.12;
    const back = state.dist * Math.cos(state.pitch);
    const cx = agent.pos.x - Math.sin(camYaw) * back;
    const cy = agent.pos.y - Math.cos(camYaw) * back;
    // The camera keeps itself off the ground and out of the water, the way SL's
    // camera is deflected by the world instead of clipping through it.
    const cz = Math.max(lookZ + state.dist * Math.sin(state.pitch), heightAt(cx, cy) + 0.45, waterHeight + 0.3);

    toWorld({ x: cx, y: cy, z: cz }, camera.position);
    toWorld({ x: agent.pos.x, y: agent.pos.y, z: lookZ }, eyePoint);
    camera.lookAt(eyePoint);
  }

  return { state, update, turn, turnBy, zoom, setDist, release };
}
