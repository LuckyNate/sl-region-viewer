import * as THREE from '/vendor/three.module.js';
import { toThree } from './coords.js';

// ---------------------------------------------------------------------------
// The body on screen.
//
// A stand-in for an avatar: a capsule with a head, a nose and a chest panel, so
// facing and stance read from any camera angle. It is drawn from the agent's
// numbers and never changes them, which keeps the third person view trustworthy
// while there is still no real avatar mesh.
// ---------------------------------------------------------------------------

export const EYE_HEIGHT = 1.72;
export const CROUCH_EYE_HEIGHT = 1.15;

export function createAvatar({ scene }) {
  const group = new THREE.Group();

  const bodyMat = new THREE.MeshStandardMaterial({ color: '#aadbd0', roughness: 0.75, metalness: 0.05 });
  const headMat = new THREE.MeshStandardMaterial({ color: '#f4fbf9', roughness: 0.6 });
  const trimMat = new THREE.MeshStandardMaterial({ color: '#2f5f59', roughness: 0.85 });

  const BODY_BASE = 0.3;
  const BODY_LEN = 0.95;

  const body = new THREE.Mesh(new THREE.CapsuleGeometry(0.3, BODY_LEN, 8, 20), bodyMat);
  body.position.y = BODY_BASE + BODY_LEN / 2;
  body.castShadow = true;
  group.add(body);

  const head = new THREE.Mesh(new THREE.SphereGeometry(0.16, 20, 14), headMat);
  head.position.y = BODY_BASE + BODY_LEN + 0.3 + 0.02;
  head.castShadow = true;
  group.add(head);

  // A nose and a chest panel, so the facing reads from every camera angle.
  // Without them a capsule looks the same from behind as from the front, and
  // orbiting the camera proves nothing.
  const nose = new THREE.Mesh(new THREE.ConeGeometry(0.07, 0.2, 12), bodyMat);
  nose.rotation.x = -Math.PI / 2;
  nose.position.set(0, BODY_BASE + BODY_LEN + 0.26, -0.22);
  group.add(nose);

  const chest = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.26, 0.08), trimMat);
  chest.position.set(0, BODY_BASE + BODY_LEN + 0.18, -0.27);
  chest.castShadow = true;
  group.add(chest);

  // A stripe down the back, so "behind the avatar" is its own view.
  const stripe = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.5, 0.06), trimMat);
  stripe.position.set(0, BODY_BASE + BODY_LEN - 0.1, 0.29);
  group.add(stripe);

  scene.add(group);

  const _pos = new THREE.Vector3();

  // The body follows the agent, and squashes a little when crouched so the mode
  // is visible from outside, not just from the lower viewpoint.
  function update(agent, eyeTarget) {
    toThree(agent.pos, _pos);
    group.position.copy(_pos);
    group.rotation.y = -agent.yaw;
    group.scale.y = 0.55 + 0.45 * (eyeTarget / EYE_HEIGHT);
  }

  return { group, update };
}
