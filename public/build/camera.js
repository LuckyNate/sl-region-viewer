import * as THREE from '/vendor/three.module.js';
import { clamp } from '../world/coords.js';

// ---------------------------------------------------------------------------
// The builder's camera.
//
// Building is not walking: the camera has to hold still while your hand is on a
// handle, swing around the thing you are building, pan across it, frame it on
// demand, and get to the far side of it without losing it out of frame. So it
// orbits a focus point of its own rather than the avatar, and it is kept
// entirely apart from the walking rig in camera.js — the two never run in the
// same frame, and swapping between them cannot drag one's numbers into the other.
// ---------------------------------------------------------------------------

const MIN_DIST = 1.2;
const MAX_DIST = 180;
const ORBIT_RATE = 2.6;
const PITCH_RATE = 1.7;
const PITCH_MIN = -1.35;
const PITCH_MAX = 1.42;
// How fast the camera flies, as a share of its orbit distance per second. Being
// a share of the distance is what keeps a metre of travel looking the same on
// screen whether you are framing one prim or the whole region: a walking pace
// when you are close in, a brisk one when the region is all in frame.
const FLY_RATE = 0.35;

const _right = new THREE.Vector3();
const _up = new THREE.Vector3();
const _back = new THREE.Vector3();
const _offset = new THREE.Vector3();
const _forward = new THREE.Vector3();
const _worldUp = new THREE.Vector3(0, 1, 0);

export function createBuildCamera({ camera, heightAt, waterHeight }) {
  const state = {
    focus: new THREE.Vector3(128, 0, -128),
    yaw: 0,
    pitch: 0.5,
    dist: 16,
  };

  function focusOn(point, radius = 1) {
    state.focus.copy(point);
    state.dist = clamp(Math.max(radius, 0.5) * 3.4, MIN_DIST + 0.8, MAX_DIST);
  }

  // Two fingers: the world slides under them.
  function pan(dx, dy) {
    camera.matrixWorld.extractBasis(_right, _up, _offset);
    const scale = state.dist * 0.0017;
    state.focus.addScaledVector(_right, -dx * scale);
    state.focus.addScaledVector(_up, dy * scale);
  }

  // One finger on empty space: pixels straight into the swing, so the world
  // turns under the hand instead of accelerating away from it.
  function orbitBy(dx, dy) {
    state.yaw += dx * 0.006;
    state.pitch = clamp(state.pitch + dy * 0.005, PITCH_MIN, PITCH_MAX);
  }

  // One finger on empty space, or the right stick.
  //
  // The stick turns the same way it turns behind the avatar (agent/camera.js):
  // push right and the view swings right, push up and it lifts, at the same two
  // rates. A hand that has learned the walking camera does not have to learn
  // this one; only how far it may swing differs, because a builder looks at a
  // prim from underneath as well as from above.
  function orbit(x, y, dt) {
    if (x) state.yaw += x * ORBIT_RATE * dt;
    if (y) state.pitch = clamp(state.pitch - y * PITCH_RATE * dt, PITCH_MIN, PITCH_MAX);
  }

  function zoom(factor) {
    if (!Number.isFinite(factor) || factor <= 0 || factor === 1) return;
    state.dist = clamp(state.dist / factor, MIN_DIST, MAX_DIST);
  }

  // Flying the build camera.
  //
  // The focus point goes where the thumb points: forward is the way the camera
  // is facing with its tilt taken out, so pushing the stick walks you round the
  // build at the height you were at instead of diving at whatever you are
  // looking down at. Height is the arrows' job. The camera keeps looking at the
  // focus point, so the picture slides rather than turns and what you are
  // building stays in frame while you get to its far side.
  function fly(x, y, dt) {
    if (!x && !y) return;
    const step = state.dist * FLY_RATE * dt;
    camera.getWorldDirection(_forward);
    _forward.y = 0;
    if (_forward.lengthSq() < 1e-6) {
      // Straight down or straight up: there is no heading to flatten, so the
      // camera's own axes are the only ones left.
      camera.matrixWorld.extractBasis(_right, _up, _back);
      _forward.copy(_back).negate();
      _forward.y = 0;
      if (_forward.lengthSq() < 1e-6) _forward.set(0, 0, -1);
    }
    _forward.normalize();
    _right.crossVectors(_forward, _worldUp).normalize();
    state.focus.addScaledVector(_right, x * step);
    state.focus.addScaledVector(_forward, y * step);
  }

  // Up and down is the third axis a two-axis stick cannot give, so the arrows
  // climb and sink instead — straight up in the region's own z, not along the
  // camera's tilt, because a builder thinks in heights.
  function rise(dir, dt) {
    if (!dir) return;
    state.focus.y += dir * state.dist * FLY_RATE * dt;
  }

  // Start somewhere, looking one way.
  //
  // A camera that has just been handed the frame should open on the view that was
  // already there rather than on a default it has to be dragged out of, and the
  // way to do that is to read this one's own maths backwards: the offset from the
  // focus point is the negative of the look direction, so a look direction and a
  // distance give the focus point, the pitch and the yaw. The free camera
  // ([freecam.js](../agent/freecam.js)) is seeded this way, which is why taking
  // the frame does not move the picture.
  function place(position, direction, distance) {
    state.dist = clamp(distance, MIN_DIST, MAX_DIST);
    state.focus.copy(position).addScaledVector(direction, state.dist);
    state.pitch = clamp(Math.asin(clamp(-direction.y, -1, 1)), PITCH_MIN, PITCH_MAX);
    const cp = Math.cos(state.pitch);
    // Straight up or straight down there is no heading to read; the yaw it is
    // already at is as good as any, and {"update"} keeps it off the pole.
    if (Math.abs(cp) > 1e-4) state.yaw = Math.atan2(-direction.x, direction.z);
  }

  function update() {
    const cp = Math.cos(state.pitch);
    _offset.set(Math.sin(state.yaw) * cp, Math.sin(state.pitch), -Math.cos(state.yaw) * cp).multiplyScalar(state.dist);
    camera.position.copy(state.focus).add(_offset);

    // Never inside the hill or under the sea, however the camera is swung.
    const ground = Math.max(
      heightAt(state.focus.x, -state.focus.z),
      waterHeight + 0.3
    );
    if (camera.position.y < ground + 0.4) camera.position.y = ground + 0.4;
    camera.lookAt(state.focus);
  }

  function serialize() {
    return {
      focus: [state.focus.x, state.focus.y, state.focus.z],
      yaw: state.yaw,
      pitch: state.pitch,
      dist: state.dist,
    };
  }

  function restore(saved) {
    if (!saved) return;
    if (Array.isArray(saved.focus) && saved.focus.length === 3 && saved.focus.every(Number.isFinite)) {
      state.focus.fromArray(saved.focus);
    }
    if (Number.isFinite(saved.yaw)) state.yaw = saved.yaw;
    if (Number.isFinite(saved.pitch)) state.pitch = clamp(saved.pitch, PITCH_MIN, PITCH_MAX);
    if (Number.isFinite(saved.dist)) state.dist = clamp(saved.dist, MIN_DIST, MAX_DIST);
  }

  return { state, focusOn, place, pan, orbit, orbitBy, fly, rise, zoom, update, serialize, restore };
}
