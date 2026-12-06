import * as THREE from '/vendor/three.module.js';
import { createSkeleton } from './skeleton.js';
import { loadBody } from './slbody.js';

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
// body stands and faces. The surface over it is the viewer's own avatar mesh —
// `slbody.js` reads the body files and weights them to these bones. The plainer
// surface, the rig drawn as rods and joints, is skeleton.js.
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
// are the numbers of the viewer's own avatar_skeleton.xml — the rest pose the
// body meshes in `meshes/` are skinned in — turned into this frame: the skeleton
// has x forward and y to the avatar's left, and the view has x to the left and y
// forward, so (x, y) becomes (−y, x). The arms are out to the sides, which is how
// the default avatar stands before an animation poses it.
const JOINTS = {
  pelvis: [0, 0, 1.067],
  torso: [0, 0, 1.151],
  chest: [0, -0.015, 1.356],
  neck: [0, -0.025, 1.607],
  head: [0, -0.025, 1.683],
  skull: [0, -0.025, 1.762],
  collarLeft: [-0.085, -0.036, 1.521],
  collarRight: [0.085, -0.036, 1.521],
  shoulderLeft: [-0.164, -0.036, 1.521],
  shoulderRight: [0.164, -0.036, 1.521],
  elbowLeft: [-0.412, -0.036, 1.521],
  elbowRight: [0.412, -0.036, 1.521],
  wristLeft: [-0.617, -0.036, 1.521],
  wristRight: [0.617, -0.036, 1.521],
  handLeft: [-0.718, -0.023, 1.536],
  handRight: [0.718, -0.023, 1.536],
  hipLeft: [-0.127, 0.034, 1.026],
  hipRight: [0.127, 0.034, 1.026],
  kneeLeft: [-0.081, 0.033, 0.535],
  kneeRight: [0.081, 0.033, 0.535],
  ankleLeft: [-0.082, 0.004, 0.067],
  ankleRight: [0.082, 0.004, 0.067],
  footLeft: [-0.082, 0.116, 0.006],
  footRight: [0.082, 0.116, 0.006],
  eyeLeft: [-0.036, 0.073, 1.762],
  eyeRight: [0.036, 0.073, 1.762],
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

  // The surface over them, read from the viewer's own body meshes and weighted
  // to these bones. Binding takes the rest pose as the shape the weights are
  // measured from, so it happens here, with everything already where it stands.
  group.updateWorldMatrix(true, true);
  const skeleton = new THREE.Skeleton(bones);

  // The rig drawn: rods down the bones and balls at the joints, hung on the
  // bones themselves, so it needs no animation of its own. The viewer opens on
  // it while the body files are on their way — three megabytes of mesh — and
  // switches to the skin the moment they land, unless the rig was asked for.
  const skeletonView = createSkeleton({ bones });
  let skeletonOn = true;
  let chosen = false;
  const surfaces = [];

  function paint() {
    skeletonView.show(skeletonOn);
    for (const surface of surfaces) surface.visible = !skeletonOn;
  }

  function setSkeleton(on) {
    chosen = true;
    skeletonOn = !!on;
    paint();
  }

  paint();
  world.add(group);

  loadBody({ bones })
    .then((loaded) => {
      // Bound against an identity matrix: the vertices and the bones are both in
      // the group's own frame, so whatever the group is doing in the world must
      // not be baked into the bind.
      for (const surface of loaded) {
        surface.bind(skeleton, new THREE.Matrix4());
        group.add(surface);
        surfaces.push(surface);
      }
      if (!chosen) skeletonOn = false;
      paint();
    })
    .catch((error) => {
      console.warn('[agent] the body meshes did not load', error);
    });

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
    skeleton,
    surfaces,
    setSkeleton,
    showingSkeleton: () => skeletonOn,
    // Where the pelvis sits with nothing playing, so a pose that drops the body
    // can put it back.
    pelvisZ: JOINTS.pelvis[2],
    update,
  };
}
