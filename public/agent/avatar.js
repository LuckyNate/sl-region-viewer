import * as THREE from '/vendor/three.module.js';

// ---------------------------------------------------------------------------
// The body on screen.
//
// Second Life's avatar skeleton, drawn as the bones themselves: every joint of
// the standard rig, joined by a thin bone, with a knob at each joint so the
// figure reads at a glance. The capsule this replaces was a stand-in for a mesh
// we do not have; the bones are a stand-in for the thing a mesh is skinned to,
// which is the part a viewer can honestly claim — the bone set and the
// proportions are Second Life's, the skin over them is not drawn at all.
//
// The names are the simulator's own: mPelvis is the root, mTorso and mChest
// stack up to mNeck, mHead and mSkull; a collar runs out to a shoulder, then an
// elbow and a wrist; the legs hang from mHipLeft and mHipRight through knees and
// ankles to feet that point the way the body faces. The eyes are the last two
// bones, and they are what keeps the front of a symmetric figure readable from
// behind.
//
// It is built in the world frame, so it is drawn in Second Life axes: z up, +y
// the way the body faces, and a yaw is a turn around z. Nothing here converts
// anything — the set at the root already did. The group's origin is the ground
// under the feet, which is where the simulation puts the agent.
//
// The joints are a hierarchy rather than a heap of parts, because a bone has to
// carry its children with it: turn the hip and the knee, the shin and the foot
// come along, exactly as the rig does in the simulator. Each joint is an empty
// node at its own spot, with its bones and its knob hanging off it, and a child's
// offset is its parent's position taken away — so the table below can go on
// being read as the skeleton's own numbers, in metres above the ground.
// ---------------------------------------------------------------------------

export const EYE_HEIGHT = 1.72;
export const CROUCH_EYE_HEIGHT = 1.15;

// Every joint, in metres above the ground and metres to the avatar's left. These
// are the proportions of the default Second Life avatar: 1.72 m to the eyes, a
// shoulder at 0.18 m out, and knees halfway to the feet.
const JOINTS = {
  pelvis: [0, 0, 0.95],
  torso: [0, 0.01, 1.05],
  chest: [0, 0, 1.3],
  neck: [0, 0, 1.48],
  head: [0, 0, 1.62],
  skull: [0, 0.01, 1.72],
  collarLeft: [-0.05, 0, 1.43],
  collarRight: [0.05, 0, 1.43],
  shoulderLeft: [-0.18, 0, 1.42],
  shoulderRight: [0.18, 0, 1.42],
  elbowLeft: [-0.23, 0.03, 1.17],
  elbowRight: [0.23, 0.03, 1.17],
  wristLeft: [-0.25, 0.05, 0.93],
  wristRight: [0.25, 0.05, 0.93],
  handLeft: [-0.26, 0.06, 0.84],
  handRight: [0.26, 0.06, 0.84],
  hipLeft: [-0.1, 0, 0.92],
  hipRight: [0.1, 0, 0.92],
  kneeLeft: [-0.11, 0.02, 0.5],
  kneeRight: [0.11, 0.02, 0.5],
  ankleLeft: [-0.11, 0, 0.09],
  ankleRight: [0.11, 0, 0.09],
  footLeft: [-0.11, 0.16, 0.04],
  footRight: [0.11, 0.16, 0.04],
  eyeLeft: [-0.045, 0.12, 1.66],
  eyeRight: [0.045, 0.12, 1.66],
};

// Who hangs off whom. The order below is parents-first, which is the order the
// nodes have to be made in: a child cannot be added to a joint that is not there.
const PARENT = {
  pelvis: null,
  torso: 'pelvis',
  chest: 'torso',
  neck: 'chest',
  head: 'neck',
  skull: 'head',
  collarLeft: 'chest',
  collarRight: 'chest',
  shoulderLeft: 'collarLeft',
  shoulderRight: 'collarRight',
  elbowLeft: 'shoulderLeft',
  elbowRight: 'shoulderRight',
  wristLeft: 'elbowLeft',
  wristRight: 'elbowRight',
  handLeft: 'wristLeft',
  handRight: 'wristRight',
  hipLeft: 'pelvis',
  hipRight: 'pelvis',
  kneeLeft: 'hipLeft',
  kneeRight: 'hipRight',
  ankleLeft: 'kneeLeft',
  ankleRight: 'kneeRight',
  footLeft: 'ankleLeft',
  footRight: 'ankleRight',
  eyeLeft: 'head',
  eyeRight: 'head',
};

const ORDER = Object.keys(PARENT);

// The bones, in the order the simulator names them: [bone, from, to].
const BONES = [
  ['mPelvis', 'pelvis', 'torso'],
  ['mTorso', 'torso', 'chest'],
  ['mChest', 'chest', 'neck'],
  ['mNeck', 'neck', 'head'],
  ['mHead', 'head', 'skull'],
  ['mCollarLeft', 'collarLeft', 'shoulderLeft'],
  ['mCollarRight', 'collarRight', 'shoulderRight'],
  ['mShoulderLeft', 'shoulderLeft', 'elbowLeft'],
  ['mShoulderRight', 'shoulderRight', 'elbowRight'],
  ['mElbowLeft', 'elbowLeft', 'wristLeft'],
  ['mElbowRight', 'elbowRight', 'wristRight'],
  ['mWristLeft', 'wristLeft', 'handLeft'],
  ['mWristRight', 'wristRight', 'handRight'],
  ['mHipLeft', 'hipLeft', 'kneeLeft'],
  ['mHipRight', 'hipRight', 'kneeRight'],
  ['mKneeLeft', 'kneeLeft', 'ankleLeft'],
  ['mKneeRight', 'kneeRight', 'ankleRight'],
  ['mAnkleLeft', 'ankleLeft', 'footLeft'],
  ['mAnkleRight', 'ankleRight', 'footRight'],
  ['mEyeLeft', 'head', 'eyeLeft'],
  ['mEyeRight', 'head', 'eyeRight'],
];

const UP = new THREE.Vector3(0, 1, 0);
const BONE_RADIUS = 0.022;
const KNOB_RADIUS = 0.032;

// A joint's offset from its parent, read out of the table: one skeleton, one set
// of numbers, whether they are being looked at as heights or as local offsets.
function offsetOf(name) {
  const [x, y, z] = JOINTS[name];
  const parent = PARENT[name];
  if (!parent) return new THREE.Vector3(x, y, z);
  const [px, py, pz] = JOINTS[parent];
  return new THREE.Vector3(x - px, y - py, z - pz);
}

// A cylinder is drawn along its own y, so each bone is laid from its joint to the
// next one's offset once, at build time, and then never touched again: turning
// the joint turns the bone, because the bone hangs off it.
function boneTo(offset, radius, material) {
  const length = offset.length();
  const bone = new THREE.Mesh(new THREE.CylinderGeometry(radius, radius, length, 8, 1), material);
  bone.position.copy(offset).multiplyScalar(0.5);
  bone.quaternion.setFromUnitVectors(UP, offset.clone().normalize());
  return bone;
}

export function createAvatar({ world }) {
  const group = new THREE.Group();
  group.name = 'skeleton';

  const boneMat = new THREE.MeshStandardMaterial({ color: '#efe9d6', roughness: 0.7, metalness: 0.02 });
  const knobMat = new THREE.MeshStandardMaterial({ color: '#c3b99f', roughness: 0.85 });

  // One empty node per joint, at its own spot, hung off its parent.
  const joints = {};
  for (const name of ORDER) {
    const node = new THREE.Object3D();
    node.name = name;
    node.position.copy(offsetOf(name));
    (PARENT[name] ? joints[PARENT[name]] : group).add(node);
    joints[name] = node;
  }

  // Every bone is the link to a child joint, so it is drawn in the parent's space
  // from the origin to where that child sits.
  for (const [boneName, from, to] of BONES) {
    const bone = boneTo(offsetOf(to), BONE_RADIUS, boneMat);
    bone.castShadow = true;
    bone.name = boneName;
    joints[from].add(bone);
  }

  // A knob at every joint: the bones alone are thin enough to disappear against
  // a bright sky, and a joint is where the eye expects a skeleton to be thickest.
  // The eye tips get none — they are already the two dark points of the face.
  for (const name of ORDER) {
    if (name === 'eyeLeft' || name === 'eyeRight') continue;
    const knob = new THREE.Mesh(new THREE.SphereGeometry(KNOB_RADIUS, 10, 8), knobMat);
    knob.castShadow = true;
    joints[name].add(knob);
  }

  // The skull, so the head is a head rather than a crossing of bones. It sits on
  // the head joint, and the eye bones come out through its front, which is what
  // tells front from back at a glance.
  const skull = new THREE.Mesh(new THREE.SphereGeometry(0.105, 16, 12), boneMat);
  skull.castShadow = true;
  joints.head.add(skull);

  world.add(group);

  // The body stands where the agent is and faces the way it is facing. What it is
  // doing — standing, walking, flying — is the animations' business, one joint
  // rotation at a time.
  function update(agent) {
    group.position.set(agent.pos.x, agent.pos.y, agent.pos.z);
    // A yaw turns the body round the region's up axis, which is z here.
    group.rotation.z = -agent.yaw;
  }

  return {
    group,
    joints,
    // Where the pelvis sits with nothing playing, so a pose that drops the body
    // can put it back.
    pelvisZ: JOINTS.pelvis[2],
    update,
  };
}
