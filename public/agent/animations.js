import * as THREE from '/vendor/three.module.js';
import { clamp } from '../world/coords.js';
import { WALK_SPEED, RUN_SPEED, CROUCH_SPEED } from './sim.js';

// ---------------------------------------------------------------------------
// The default animations.
//
// The skeleton is the shape; this is what it is doing. A viewer's default set is
// the one it plays when nobody has asked for anything else: a stand with a little
// breath in it, a walk and a run that go with the ground you cover, a crouch and
// a fly. There is no avatar mesh and no animation files here, so each clip is a
// handful of joint angles rather than a keyframed curve — the same bones SL moves,
// moved by arithmetic.
//
// Every joint turns about the region's axes, which is what makes the signs easy
// to read: +x swings a hanging limb forward, a knee bends backwards, an arm
// spreads out with +y on the left and -y on the right, and leaning forward is a
// negative x on the pelvis. The numbers below are degrees in disguise: a walk
// swings a thigh by about 24 degrees, a run by 40.
//
// The legs hang, so their angles are put straight on the bone. The arms do not:
// the rig stands in the skeleton's own rest pose, straight out to the sides, and
// these clips are written for an arm by the body. Turning the shoulder by the
// clip's own angle would spin the arm about its length instead of swinging it —
// a windmill rather than a walk — so the arms go through `poseArms`, which drops
// them first and then turns the drop's result about the world's own axes.
//
// The clips never cut from one to another. Each carries a weight that is eased
// towards what the simulation is doing — standing, walking, running, crouched,
// flying — and the pose is the weighted sum, so a stop at the end of a walk is
// the walk straightening into the stand over about a fifth of a second.
// ---------------------------------------------------------------------------

const TAU = Math.PI * 2;

// How quickly a clip fades in or out, per second of weight. Seven reaches a new
// clip in a little over a fifth of a second, which is the short blend a default
// animation is.
const BLEND = 7;

// Metres of ground per full stride, which is what turns walking into a cadence:
// a walk at 3.2 m/s is about 1.7 strides a second, and a run is capped just
// below flailing.
const STRIDE = 1.9;

// Arms and legs are the same chain with different lengths, so a stride is one
// function of the phase with its own amounts. The phase is one number for the
// whole body: the left side reads it and the right side reads it half a turn on.
function gait(p, { hip, knee, arm, elbow, lean, bob, sway }) {
  const left = Math.sin(p);
  const right = Math.sin(p + Math.PI);
  const bendLeft = 0.5 + 0.5 * Math.cos(p);
  const bendRight = 0.5 + 0.5 * Math.cos(p + Math.PI);

  return {
    // Twice a step: the body rises over each straight leg.
    pelvisDz: bob * Math.cos(p * 2) - 0.012,
    angles: {
      pelvis: [0.02, 0, sway * left],
      torso: [lean, 0, -sway * 1.4 * left],
      chest: [lean * 0.4, 0, sway * 0.5 * left],
      neck: [-lean * 0.7, 0, 0],
      head: [-lean * 0.3, 0, -sway * 0.4 * left],
      hipLeft: [hip * left, 0.02, 0],
      hipRight: [hip * right, -0.02, 0],
      kneeLeft: [-knee * bendLeft, 0, 0],
      kneeRight: [-knee * bendRight, 0, 0],
      ankleLeft: [0.16 * left, 0, 0],
      ankleRight: [0.16 * right, 0, 0],
      shoulderLeft: [-arm * left, 0.1, 0],
      shoulderRight: [-arm * right, -0.1, 0],
      elbowLeft: [elbow + 0.12 * left, 0, 0],
      elbowRight: [elbow + 0.12 * right, 0, 0],
    },
  };
}

const WALK = { hip: 0.42, knee: 0.55, arm: 0.32, elbow: 0.28, lean: -0.04, bob: 0.012, sway: 0.05 };
const RUN = { hip: 0.72, knee: 1.1, arm: 0.7, elbow: 0.95, lean: -0.14, bob: 0.03, sway: 0.07 };

// Standing still is not a frozen frame: a default stand breathes and shifts its
// weight, which is what stops the figure reading as a dropped model.
function stand(t) {
  const breath = Math.sin(t * 1.5);
  const shift = Math.sin(t * 0.42);
  return {
    pelvisDz: 0.004 * breath,
    angles: {
      pelvis: [0, 0, 0.012 * shift],
      torso: [0.02 * breath, 0, 0.01 * shift],
      chest: [0.03 * breath, 0, -0.008 * shift],
      neck: [-0.015 * breath, 0, 0],
      head: [0.01 * Math.sin(t * 0.9), 0.02 * shift, 0.008 * Math.sin(t * 0.6)],
      shoulderLeft: [0.02 * breath, 0.08, 0],
      shoulderRight: [0.02 * breath, -0.08, 0],
      elbowLeft: [0.14, 0, 0],
      elbowRight: [0.14, 0, 0],
      hipLeft: [0.02, 0.02, 0],
      hipRight: [0.02, -0.02, 0],
      kneeLeft: [-0.05, 0, 0],
      kneeRight: [-0.05, 0, 0],
      ankleLeft: [0.03, 0, 0],
      ankleRight: [0.03, 0, 0],
    },
  };
}

// The squat. The pelvis drops by what folded legs shorten them by — a thigh just
// past horizontal and a shin folded under it — so the feet stay on the ground
// rather than sinking into it or leaving it.
function crouch(t, p, { speed }) {
  const breath = Math.sin(t * 1.8);
  const shuffle = Math.sin(p) * clamp(speed / CROUCH_SPEED, 0, 1);
  return {
    pelvisDz: -0.42 + 0.008 * breath,
    angles: {
      pelvis: [0.15, 0, 0],
      torso: [-0.3 + 0.01 * breath, 0, 0.03 * shuffle],
      chest: [-0.1, 0, 0],
      neck: [0.2, 0, 0],
      head: [0.15, 0.03 * shuffle, 0],
      hipLeft: [1.15 + 0.12 * shuffle, 0.05, 0],
      hipRight: [1.15 - 0.12 * shuffle, -0.05, 0],
      kneeLeft: [-2.15, 0, 0],
      kneeRight: [-2.15, 0, 0],
      ankleLeft: [1.0, 0, 0],
      ankleRight: [1.0, 0, 0],
      shoulderLeft: [0.3, 0.18, 0],
      shoulderRight: [0.3, -0.18, 0],
      elbowLeft: [0.6 + 0.15 * shuffle, 0, 0],
      elbowRight: [0.6 - 0.15 * shuffle, 0, 0],
    },
  };
}

// Flying is the default hover: the body pitched forward and held up by the
// hands, arms swept back and out, legs trailing and folded a little, and a slow
// float so a still body still reads as held up rather than parked. The head
// comes back up so you are looking where you are going rather than at the ground.
function fly(t) {
  const float = Math.sin(t * 1.1);
  const drift = Math.sin(t * 0.7);
  return {
    pelvisDz: 0.02 * float,
    angles: {
      pelvis: [-0.5 + 0.02 * float, 0, 0.02 * drift],
      torso: [-0.18, 0, 0.02 * drift],
      chest: [-0.06, 0, 0],
      neck: [0.5, 0, 0],
      head: [0.2, 0.02 * drift, 0],
      shoulderLeft: [-0.3, 0.85, 0.2],
      shoulderRight: [-0.3, -0.85, -0.2],
      elbowLeft: [0.55, 0, 0],
      elbowRight: [0.55, 0, 0],
      wristLeft: [0.15, 0, 0],
      wristRight: [0.15, 0, 0],
      hipLeft: [-0.35, 0.07, 0],
      hipRight: [-0.35, -0.07, 0],
      kneeLeft: [-0.6, 0, 0],
      kneeRight: [-0.6, 0, 0],
      ankleLeft: [0.35, 0, 0],
      ankleRight: [0.35, 0, 0],
    },
  };
}

// Straight out to hanging by the body's side, in radians: about 75 degrees.
const ARM_DROP = 1.31;

// The world's left-right axis, which a hanging arm swings about, and the axis the
// arm is dropped about — the way the body faces.
const LATERAL = new THREE.Vector3(1, 0, 0);
const FORWARD = new THREE.Vector3(0, 1, 0);

export function createAnimations({ joints, pelvisZ }) {
  const weights = { stand: 1, walk: 0, run: 0, crouch: 0, fly: 0 };
  const target = { stand: 0, walk: 0, run: 0, crouch: 0, fly: 0 };
  const pose = new Map();
  const clips = [
    ['stand', stand],
    ['walk', (t, p) => gait(p, WALK)],
    ['run', (t, p) => gait(p, RUN)],
    ['crouch', crouch],
    ['fly', fly],
  ];

  // The stride's own clock: it keeps running while the weights change, so
  // straightening out of a walk does not snap the legs back to the start of it.
  let phase = 0;
  let clock = 0;

  // What the hand and the mode are asking for, as a speed the animation can keep
  // up with. Flight is its own clip; on the ground the pace follows the mode.
  function speedOf({ push, running, crouch: down, fly: inAir }) {
    // Flight has no stride to keep up with, so it is not given a ground speed.
    if (inAir) return 0;
    const pace = running ? RUN_SPEED : down ? CROUCH_SPEED : WALK_SPEED;
    return clamp(push, 0, 1) * pace;
  }

  function update(dt, state) {
    clock += dt;
    const speed = speedOf(state);

    // Stand, walk and run are one run of the same stride, split by pace: a walk
    // that is pushed past the walk speed becomes the run, and letting go becomes
    // the stand. Crouch and fly take the pose over whole.
    for (const key of Object.keys(target)) target[key] = 0;
    if (state.fly) {
      target.fly = 1;
    } else if (state.crouch) {
      target.crouch = 1;
    } else {
      const pace = clamp(speed / WALK_SPEED, 0, 1);
      const sprint = clamp((speed - WALK_SPEED) / (RUN_SPEED - WALK_SPEED), 0, 1);
      target.stand = 1 - pace;
      target.walk = pace * (1 - sprint);
      target.run = pace * sprint;
    }

    let sum = 0;
    for (const key of Object.keys(weights)) {
      weights[key] += (target[key] - weights[key]) * Math.min(1, dt * BLEND);
      sum += weights[key];
    }
    if (sum < 1e-4) {
      weights.stand = 1;
      sum = 1;
    }

    // A stride a second and a bit at a walk, faster at a run, and never so fast
    // that the legs blur.
    phase += dt * TAU * clamp(speed / STRIDE, 0.85, 2.3);

    // Each joint is put back to rest and then given the blend of the clips that
    // are playing, so a joint a clip does not mention is straight rather than
    // held in the last pose that did.
    pose.clear();
    let pelvisDz = 0;
    for (const [name, clip] of clips) {
      const weight = weights[name] / sum;
      if (weight < 0.003) continue;
      const { angles, pelvisDz: dz } = clip(clock, phase, { speed, ...state });
      pelvisDz += (dz || 0) * weight;
      for (const [joint, turn] of Object.entries(angles)) {
        const angled = pose.get(joint) || [0, 0, 0];
        angled[0] += turn[0] * weight;
        angled[1] += (turn[1] || 0) * weight;
        angled[2] += (turn[2] || 0) * weight;
        pose.set(joint, angled);
      }
    }

    for (const name of Object.keys(joints)) joints[name].rotation.set(0, 0, 0);
    for (const [name, [x, y, z]] of pose) joints[name].rotation.set(x, y, z);
    poseArms();
    joints.pelvis.position.z = pelvisZ + pelvisDz;
  }

  // The arms, out of the clips' hanging-arm angles. The shoulder is turned down
  // by ARM_DROP about the forward axis — less so when a clip asks for the arm to
  // be held out — and then swung about the world's left-right axis, which is
  // applied in front of that drop so a swing stays a swing however far the arm
  // has come down. The elbow and the wrist bend about the same world axis,
  // carried back into their own frames through the shoulder above them, so the
  // forearm folds forward instead of twisting.
  const dropTurn = new THREE.Quaternion();
  const swingTurn = new THREE.Quaternion();
  const carried = new THREE.Quaternion();
  const axis = new THREE.Vector3();

  function poseArms() {
    for (const side of ['Left', 'Right']) {
      const sign = side === 'Left' ? -1 : 1;
      const shoulder = joints[`shoulder${side}`];
      const elbow = joints[`elbow${side}`];
      const wrist = joints[`wrist${side}`];
      if (!shoulder || !elbow || !wrist) continue;

      const shoulderAngle = pose.get(`shoulder${side}`) || [0, 0, 0];
      const swing = shoulderAngle[0] || 0;
      const spread = Math.abs(shoulderAngle[1] || 0);
      const bend = (pose.get(`elbow${side}`) || [0])[0] || 0;
      const curl = (pose.get(`wrist${side}`) || [0])[0] || 0;

      dropTurn.setFromAxisAngle(FORWARD, sign * (ARM_DROP - spread));
      swingTurn.setFromAxisAngle(LATERAL, swing);
      shoulder.quaternion.copy(dropTurn).premultiply(swingTurn);

      carried.copy(shoulder.quaternion).invert();
      elbow.quaternion.setFromAxisAngle(axis.copy(LATERAL).applyQuaternion(carried), bend);

      carried.multiply(elbow.quaternion).invert();
      wrist.quaternion.setFromAxisAngle(axis.copy(LATERAL).applyQuaternion(carried), curl);
    }
  }

  return { update, weights };
}
