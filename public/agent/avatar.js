import * as THREE from '/vendor/three.module.js';

// ---------------------------------------------------------------------------
// The body on screen.
//
// A stand-in for an avatar: a capsule with a head, a nose and a chest panel, so
// facing and stance read from any camera angle. It is drawn from the agent's
// numbers and never changes them, which keeps the third person view trustworthy
// while there is still no real avatar mesh.
//
// It is built in the world frame, so it is drawn in Second Life axes: z up, +y
// the way the body faces, and a yaw is a turn around z. Nothing here converts
// anything — the set at the root already did.
// ---------------------------------------------------------------------------

export const EYE_HEIGHT = 1.72;
export const CROUCH_EYE_HEIGHT = 1.15;

export function createAvatar({ world }) {
  const group = new THREE.Group();

  const bodyMat = new THREE.MeshStandardMaterial({ color: '#aadbd0', roughness: 0.75, metalness: 0.05 });
  const headMat = new THREE.MeshStandardMaterial({ color: '#f4fbf9', roughness: 0.6 });
  const trimMat = new THREE.MeshStandardMaterial({ color: '#2f5f59', roughness: 0.85 });

  const BODY_BASE = 0.3;
  const BODY_LEN = 0.95;

  // A capsule is drawn along its own y; the body stands along z, so it lies down
  // into the standing axis once rather than every frame.
  const body = new THREE.Mesh(new THREE.CapsuleGeometry(0.3, BODY_LEN, 8, 20), bodyMat);
  body.rotation.x = Math.PI / 2;
  body.position.z = BODY_BASE + BODY_LEN / 2;
  body.castShadow = true;
  group.add(body);

  const head = new THREE.Mesh(new THREE.SphereGeometry(0.16, 20, 14), headMat);
  head.position.z = BODY_BASE + BODY_LEN + 0.3 + 0.02;
  head.castShadow = true;
  group.add(head);

  // A nose and a chest panel, so the facing reads from every camera angle.
  // Without them a capsule looks the same from behind as from the front, and
  // orbiting the camera proves nothing. Both sit on +y, the way the body faces.
  const nose = new THREE.Mesh(new THREE.ConeGeometry(0.07, 0.2, 12), bodyMat);
  nose.position.set(0, 0.22, BODY_BASE + BODY_LEN + 0.26);
  group.add(nose);

  const chest = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.08, 0.26), trimMat);
  chest.position.set(0, 0.27, BODY_BASE + BODY_LEN + 0.18);
  chest.castShadow = true;
  group.add(chest);

  // A stripe down the back, so "behind the avatar" is its own view.
  const stripe = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.06, 0.5), trimMat);
  stripe.position.set(0, -0.29, BODY_BASE + BODY_LEN - 0.1);
  group.add(stripe);

  world.add(group);

  // The body follows the agent, and squashes a little when crouched so the mode
  // is visible from outside, not just from the lower viewpoint.
  function update(agent, eyeTarget) {
    group.position.set(agent.pos.x, agent.pos.y, agent.pos.z);
    // A yaw turns the body round the region's up axis, which is z here.
    group.rotation.z = -agent.yaw;
    group.scale.z = 0.55 + 0.45 * (eyeTarget / EYE_HEIGHT);
  }

  return { group, update };
}
