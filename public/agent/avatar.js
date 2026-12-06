import * as THREE from '/vendor/three.module.js';
import { createBody } from './body.js';
import { createSkeleton } from './skeleton.js';

// ---------------------------------------------------------------------------
// The body on screen.
//
// Second Life's avatar skeleton: every joint of the standard rig, at the
// simulator's proportions, with a mesh skinned over it. The names are the
// simulator's own: mPelvis is the root, mTorso and mChest stack up to mNeck,
// mHead and mSkull; a collar runs out to a shoulder, then an elbow and a wrist;
// the legs hang from mHipLeft and mHipRight through knees and ankles to feet that
// point the way the body faces. The eyes are the last two bones, and they are
// what keeps the front of a symmetric figure readable from behind.
//
// This file is the rig: where each joint is, who hangs off whom, and where the
// body stands and faces. The surface over it — how thick a thigh is, what is a
// shirt and what is skin, which bones move which vertex — is body.js, which
// takes this rig and builds one mesh weighted to it. The plainer surface, the
// rig drawn as rods and joints, is skeleton.js.
//
// It is built in the world frame, so it is drawn in Second Life axes: z up, +y
// the way the body faces, and a yaw is a turn around z. Nothing here converts
// anything — the set at the root already did. The group's origin is the ground
// under the feet, which is where the simulation puts the agent.
//
// The joints are a hierarchy rather than a heap of parts, because a bone has to
// carry its children with it: turn the hip and the knee, the shin and the foot
// come along, exactly as the rig does in the simulator. Each joint is an empty
// bone at its own spot, and a child's offset is its parent's position taken
// away — so the table below can go on being read as the skeleton's own numbers,
// in metres above the ground.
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
// bones have to be made in: a child cannot be added to a joint that is not there.
// It is also the order the skin's bone indices are numbered in.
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

// A joint's offset from its parent, read out of the table: one skeleton, one set
// of numbers, whether they are being looked at as heights or as local offsets.
function offsetOf(name) {
  const [x, y, z] = JOINTS[name];
  const parent = PARENT[name];
  if (!parent) return new THREE.Vector3(x, y, z);
  const [px, py, pz] = JOINTS[parent];
  return new THREE.Vector3(x - px, y - py, z - pz);
}

export function createAvatar({ world }) {
  const group = new THREE.Group();
  group.name = 'body';

  // One bone per joint, at its own spot, hung off its parent. A bone is an empty
  // node with a name: the skin is what gives it thickness.
  const joints = {};
  const bones = [];
  for (const name of ORDER) {
    const bone = new THREE.Bone();
    bone.name = name;
    bone.position.copy(offsetOf(name));
    (PARENT[name] ? joints[PARENT[name]] : group).add(bone);
    joints[name] = bone;
    bones.push(bone);
  }

  // The surface over them, generated in the pose above and weighted to these
  // bones, then bound: binding takes the rest pose as the shape the weights are
  // measured from, so it has to happen with everything already where it stands.
  const { mesh, skeleton } = createBody({ bones });
  group.add(mesh);
  world.add(group);
  group.updateWorldMatrix(true, true);
  mesh.bind(skeleton);

  // The rig drawn: rods down the bones and balls at the joints, hung on the
  // bones themselves, so it needs no animation of its own. The viewer opens on
  // it — the skin is a generated stand-in for an avatar asset the region never
  // sends, while the skeleton under it is Second Life's own rig.
  const skeletonView = createSkeleton({ bones });
  let skeletonOn = true;

  function setSkeleton(on) {
    skeletonOn = !!on;
    skeletonView.show(skeletonOn);
    mesh.visible = !skeletonOn;
  }

  setSkeleton(true);

  // The body stands where the agent is and faces the way it is facing. What it is
  // doing — standing, walking, flying — is the animations' business, one joint
  // rotation at a time, and the skin follows the joints.
  function update(agent) {
    group.position.set(agent.pos.x, agent.pos.y, agent.pos.z);
    // A yaw turns the body round the region's up axis, which is z here.
    group.rotation.z = -agent.yaw;
  }

  return {
    group,
    joints,
    bones,
    mesh,
    setSkeleton,
    showingSkeleton: () => skeletonOn,
    // Where the pelvis sits with nothing playing, so a pose that drops the body
    // can put it back.
    pelvisZ: JOINTS.pelvis[2],
    update,
  };
}
