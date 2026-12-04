import * as THREE from '/vendor/three.module.js';
import { clamp } from '../world/coords.js';

// ---------------------------------------------------------------------------
// The builder's camera.
//
// Building is not walking: the camera has to hold still while your hand is on a
// handle, swing around the thing you are building, pan across it, and frame it on
// demand. So it orbits a focus point of its own rather than the avatar, and it is
// kept entirely apart from the walking rig in camera.js — the two never run in the
// same frame, and swapping between them cannot drag one's numbers into the other.
// ---------------------------------------------------------------------------

const MIN_DIST = 1.2;
const MAX_DIST = 180;
const ORBIT_RATE = 2.6;
const PITCH_RATE = 1.7;
const PITCH_MIN = -1.35;
const PITCH_MAX = 1.42;

const _right = new THREE.Vector3();
const _up = new THREE.Vector3();
const _offset = new THREE.Vector3();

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
  function orbit(x, y, dt) {
    if (x) state.yaw -= x * ORBIT_RATE * dt;
    if (y) state.pitch = clamp(state.pitch - y * PITCH_RATE * dt, PITCH_MIN, PITCH_MAX);
  }

  function zoom(factor) {
    if (!Number.isFinite(factor) || factor <= 0 || factor === 1) return;
    state.dist = clamp(state.dist / factor, MIN_DIST, MAX_DIST);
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

  return { state, focusOn, pan, orbit, orbitBy, zoom, update, serialize, restore };
}
