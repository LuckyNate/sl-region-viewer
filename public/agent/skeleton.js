import * as THREE from '/vendor/three.module.js';

// ---------------------------------------------------------------------------
// The rig, drawn.
//
// The bones in avatar.js are empty nodes; something has to give them thickness.
// body.js is one answer — a skinned surface, a stand-in for an avatar asset the
// region never sends. This is the other, and the plain one: a rod from each
// joint back to the one above it, and a ball where they meet. It is how a
// viewer's skeleton display looks, and it is the honest thing to look at while
// the skin is generated.
//
// Each rod and ball hangs on the bone it belongs to rather than on the root, so
// nothing here is animated separately: turn a hip and the thigh's rod comes round
// with it, because the bone it is parented to did. A rod is a unit cylinder
// scaled to the length of the bone it covers and turned to point back at the
// joint above, so the lengths stay in the rig where they were written.
// ---------------------------------------------------------------------------

const BONE_COLOUR = '#cdc7bb';
const ROD_RADIUS = 0.014;
const JOINT_RADIUS = 0.03;

const UP = new THREE.Vector3(0, 1, 0);

export function createSkeleton({ bones }) {
  const parts = [];
  const material = new THREE.MeshStandardMaterial({ color: BONE_COLOUR, roughness: 0.75, metalness: 0.05 });
  const rodGeometry = new THREE.CylinderGeometry(ROD_RADIUS, ROD_RADIUS, 1, 8, 1);
  const jointGeometry = new THREE.SphereGeometry(JOINT_RADIUS, 10, 8);

  for (const bone of bones) {
    // The joint itself, at the bone's own origin.
    const joint = new THREE.Mesh(jointGeometry, material);
    bone.add(joint);
    parts.push(joint);

    // The bone: from this joint back up to the one it hangs off, written in this
    // bone's own frame so it swings about the joint it belongs to. The root has
    // no bone above it — only the avatar's own group, at the floor — so it gets
    // the joint and no rod.
    if (!bone.parent || !bone.parent.isBone) continue;
    const back = bone.position.clone().negate();
    const length = back.length();
    if (length < 1e-6) continue;

    const rod = new THREE.Mesh(rodGeometry, material);
    rod.scale.y = length;
    rod.position.copy(back).multiplyScalar(0.5);
    rod.quaternion.setFromUnitVectors(UP, back.normalize());
    bone.add(rod);
    parts.push(rod);
  }

  function show(on) {
    for (const part of parts) part.visible = on;
  }

  return { parts, show };
}
