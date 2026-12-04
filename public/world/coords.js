import * as THREE from '/vendor/three.module.js';

// ---------------------------------------------------------------------------
// The one place Second Life space and three space meet.
//
// SL is metres, Z up, x east, y north, with the origin at a region corner.
// three is Y up. Rather than every module turning its own numbers, the world
// lives in a frame that is rotated once at the root (createSlFrame): inside it,
// coordinates are Second Life's, and nothing downstream has to know that three
// draws Y upwards.
//
// That leaves the crossings in one file, which is the point: converting a point
// or a direction for something drawn outside the frame — the camera, the sky,
// the sun, a handle — and turning an SL rotation into the three space one.
// ---------------------------------------------------------------------------

export const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);

// The turn that makes a group's own axes SL's: local x east, y north, z up.
export const SL_FRAME = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), -Math.PI / 2);

// The world's root. Everything with a position in the region is added to it and
// written in SL coordinates: a prim at (197, 43, 22) needs no conversion, which
// is what the protocol work will want when an ObjectUpdate arrives.
export function createSlFrame() {
  const frame = new THREE.Group();
  frame.name = 'sl-world';
  frame.quaternion.copy(SL_FRAME);
  frame.updateMatrixWorld(true);
  return frame;
}

const _out = new THREE.Vector3();

// An SL point or direction as three space draws it: (x, y, z) -> (x, z, -y).
export function toThree(p, out = _out) {
  return out.set(p.x, p.z, -p.y);
}

// The other way, for anything arriving from outside the frame.
export function toSl(v, out = _out) {
  return out.set(v.x, -v.z, v.y);
}

// An SL rotation as the three space rotation of the very same turn.
export function toThreeQuat(q, out = new THREE.Quaternion()) {
  return out.copy(SL_FRAME).multiply(q);
}
