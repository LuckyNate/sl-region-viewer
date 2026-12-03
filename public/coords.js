import * as THREE from '/vendor/three.module.js';

// ---------------------------------------------------------------------------
// The one place Second Life space becomes three space.
//
// SL: metres, Z up, x east, y north, region origin at a corner.
// three: Y up. So (x, y, z) -> (x, z, -y), and nothing else in the client has
// to think about which axis is which.
// ---------------------------------------------------------------------------

export const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);

const _out = new THREE.Vector3();

export function toThree(p, out = _out) {
  return out.set(p.x, p.z, -p.y);
}
