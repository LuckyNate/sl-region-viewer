// ---------------------------------------------------------------------------
// Linden Binary Mesh: the files the viewer's avatar body is drawn from.
//
// Second Life does not send an avatar's body over the wire. The region sends the
// 218 slider weights and the baked textures; the shape they are applied to is
// shipped with the viewer — `indra/newview/character/avatar_{head,upper_body,
// lower_body}.llm`, named by avatar_lad.xml — and those files are copied into
// this viewer beside this module (`meshes/`).
//
// The layout is the one on the Second Life wiki, under *Avatar Appearance* →
// *Linden binary mesh file*, and it matches libopenmetaverse's
// `OpenMetaverse/Rendering/LindenMesh.cs` field for field:
//
//   24 bytes  "Linden Binary Mesh 1.0"
//   u8        hasWeights
//   u8        hasDetailTexCoords
//   vec3      position        (where the mesh sits in avatar space)
//   vec3      rotationAngles  (and a u8 rotation order, which nobody reads)
//   vec3      scale
//   u16       numVertices
//   vec3[]    positions, normals, binormals     · vec2[] texture coordinates
//   vec2[]    detail texture coordinates, if hasDetailTexCoords
//   f32[]     one compressed skin weight per vertex, if hasWeights
//   u16       numFaces  ·  i16[3][] faces
//   u16       numSkinJoints · char[64][] joint names, if hasWeights
//   ...       named morphs, until the 64-byte string "End Morphs"
//   i32       numRemaps · i32[2][] remaps        (absent at end of file)
//
// Everything is little endian, and the fixed-width strings are NUL padded.
//
// The skin weights are the awkward part. One float per vertex holds two things:
// the whole part is an index into an *expanded* joint list, and the fraction is
// how much of the vertex follows the joint after it. The expanded list is not
// the skeleton: it is the skeleton walked in the file's own order, and every
// joint on the way to one the mesh names gets an entry — which is why a spine
// bone the mesh never mentions still occupies a place in the numbering
// (`expandJoints`, and libopenmetaverse's `BuildExpandedJointList`).
//
// Avatar space is Second Life's: x forward, y to the avatar's left, z up, metres
// above the ground. Nothing here turns that into the viewer's frame; the body
// does that once, when it builds the geometry (`slbody.js`), so the numbers in
// this file can go on being read as the files' own.
// ---------------------------------------------------------------------------

const HEADER = 'Linden Binary Mesh 1.0';
const FOOTER = 'End Morphs';

// Every joint of avatar_skeleton.xml, in the file's order, as name and parent.
// The order matters: it is what the expanded skin weight list is built from.
export const SKELETON = [
  ['mPelvis', null], ['mSpine1', 'mPelvis'], ['mSpine2', 'mSpine1'], ['mTorso', 'mSpine2'],
  ['mSpine3', 'mTorso'], ['mSpine4', 'mSpine3'], ['mChest', 'mSpine4'], ['mNeck', 'mChest'],
  ['mHead', 'mNeck'], ['mSkull', 'mHead'], ['mEyeRight', 'mHead'], ['mEyeLeft', 'mHead'],
  ['mFaceRoot', 'mHead'], ['mFaceEyeAltRight', 'mFaceRoot'], ['mFaceEyeAltLeft', 'mFaceRoot'],
  ['mFaceForeheadLeft', 'mFaceRoot'], ['mFaceForeheadRight', 'mFaceRoot'],
  ['mFaceEyebrowOuterLeft', 'mFaceRoot'], ['mFaceEyebrowCenterLeft', 'mFaceRoot'],
  ['mFaceEyebrowInnerLeft', 'mFaceRoot'], ['mFaceEyebrowOuterRight', 'mFaceRoot'],
  ['mFaceEyebrowCenterRight', 'mFaceRoot'], ['mFaceEyebrowInnerRight', 'mFaceRoot'],
  ['mFaceEyeLidUpperLeft', 'mFaceRoot'], ['mFaceEyeLidLowerLeft', 'mFaceRoot'],
  ['mFaceEyeLidUpperRight', 'mFaceRoot'], ['mFaceEyeLidLowerRight', 'mFaceRoot'],
  ['mFaceEar1Left', 'mFaceRoot'], ['mFaceEar2Left', 'mFaceEar1Left'], ['mFaceEar1Right', 'mFaceRoot'],
  ['mFaceEar2Right', 'mFaceEar1Right'], ['mFaceNoseLeft', 'mFaceRoot'],
  ['mFaceNoseCenter', 'mFaceRoot'], ['mFaceNoseRight', 'mFaceRoot'],
  ['mFaceCheekLowerLeft', 'mFaceRoot'], ['mFaceCheekUpperLeft', 'mFaceRoot'],
  ['mFaceCheekLowerRight', 'mFaceRoot'], ['mFaceCheekUpperRight', 'mFaceRoot'],
  ['mFaceJaw', 'mFaceRoot'], ['mFaceChin', 'mFaceJaw'], ['mFaceTeethLower', 'mFaceJaw'],
  ['mFaceLipLowerLeft', 'mFaceTeethLower'], ['mFaceLipLowerRight', 'mFaceTeethLower'],
  ['mFaceLipLowerCenter', 'mFaceTeethLower'], ['mFaceTongueBase', 'mFaceTeethLower'],
  ['mFaceTongueTip', 'mFaceTongueBase'], ['mFaceJawShaper', 'mFaceRoot'],
  ['mFaceForeheadCenter', 'mFaceRoot'], ['mFaceNoseBase', 'mFaceRoot'],
  ['mFaceTeethUpper', 'mFaceRoot'], ['mFaceLipUpperLeft', 'mFaceTeethUpper'],
  ['mFaceLipUpperRight', 'mFaceTeethUpper'], ['mFaceLipCornerLeft', 'mFaceTeethUpper'],
  ['mFaceLipCornerRight', 'mFaceTeethUpper'], ['mFaceLipUpperCenter', 'mFaceTeethUpper'],
  ['mFaceEyecornerInnerLeft', 'mFaceRoot'], ['mFaceEyecornerInnerRight', 'mFaceRoot'],
  ['mFaceNoseBridge', 'mFaceRoot'], ['mCollarLeft', 'mChest'], ['mShoulderLeft', 'mCollarLeft'],
  ['mElbowLeft', 'mShoulderLeft'], ['mWristLeft', 'mElbowLeft'], ['mHandMiddle1Left', 'mWristLeft'],
  ['mHandMiddle2Left', 'mHandMiddle1Left'], ['mHandMiddle3Left', 'mHandMiddle2Left'],
  ['mHandIndex1Left', 'mWristLeft'], ['mHandIndex2Left', 'mHandIndex1Left'],
  ['mHandIndex3Left', 'mHandIndex2Left'], ['mHandRing1Left', 'mWristLeft'],
  ['mHandRing2Left', 'mHandRing1Left'], ['mHandRing3Left', 'mHandRing2Left'],
  ['mHandPinky1Left', 'mWristLeft'], ['mHandPinky2Left', 'mHandPinky1Left'],
  ['mHandPinky3Left', 'mHandPinky2Left'], ['mHandThumb1Left', 'mWristLeft'],
  ['mHandThumb2Left', 'mHandThumb1Left'], ['mHandThumb3Left', 'mHandThumb2Left'],
  ['mCollarRight', 'mChest'], ['mShoulderRight', 'mCollarRight'], ['mElbowRight', 'mShoulderRight'],
  ['mWristRight', 'mElbowRight'], ['mHandMiddle1Right', 'mWristRight'],
  ['mHandMiddle2Right', 'mHandMiddle1Right'], ['mHandMiddle3Right', 'mHandMiddle2Right'],
  ['mHandIndex1Right', 'mWristRight'], ['mHandIndex2Right', 'mHandIndex1Right'],
  ['mHandIndex3Right', 'mHandIndex2Right'], ['mHandRing1Right', 'mWristRight'],
  ['mHandRing2Right', 'mHandRing1Right'], ['mHandRing3Right', 'mHandRing2Right'],
  ['mHandPinky1Right', 'mWristRight'], ['mHandPinky2Right', 'mHandPinky1Right'],
  ['mHandPinky3Right', 'mHandPinky2Right'], ['mHandThumb1Right', 'mWristRight'],
  ['mHandThumb2Right', 'mHandThumb1Right'], ['mHandThumb3Right', 'mHandThumb2Right'],
  ['mWingsRoot', 'mChest'], ['mWing1Left', 'mWingsRoot'], ['mWing2Left', 'mWing1Left'],
  ['mWing3Left', 'mWing2Left'], ['mWing4Left', 'mWing3Left'], ['mWing4FanLeft', 'mWing3Left'],
  ['mWing1Right', 'mWingsRoot'], ['mWing2Right', 'mWing1Right'], ['mWing3Right', 'mWing2Right'],
  ['mWing4Right', 'mWing3Right'], ['mWing4FanRight', 'mWing3Right'], ['mHipRight', 'mPelvis'],
  ['mKneeRight', 'mHipRight'], ['mAnkleRight', 'mKneeRight'], ['mFootRight', 'mAnkleRight'],
  ['mToeRight', 'mFootRight'], ['mHipLeft', 'mPelvis'], ['mKneeLeft', 'mHipLeft'],
  ['mAnkleLeft', 'mKneeLeft'], ['mFootLeft', 'mAnkleLeft'], ['mToeLeft', 'mFootLeft'],
  ['mTail1', 'mPelvis'], ['mTail2', 'mTail1'], ['mTail3', 'mTail2'], ['mTail4', 'mTail3'],
  ['mTail5', 'mTail4'], ['mTail6', 'mTail5'], ['mGroin', 'mPelvis'], ['mHindLimbsRoot', 'mPelvis'],
  ['mHindLimb1Left', 'mHindLimbsRoot'], ['mHindLimb2Left', 'mHindLimb1Left'],
  ['mHindLimb3Left', 'mHindLimb2Left'], ['mHindLimb4Left', 'mHindLimb3Left'],
  ['mHindLimb1Right', 'mHindLimbsRoot'], ['mHindLimb2Right', 'mHindLimb1Right'],
  ['mHindLimb3Right', 'mHindLimb2Right'], ['mHindLimb4Right', 'mHindLimb3Right'],
];

const PARENT_OF = new Map(SKELETON);
const CHILDREN_OF = new Map();
for (const [name, parent] of SKELETON) {
  if (!parent) continue;
  if (!CHILDREN_OF.has(parent)) CHILDREN_OF.set(parent, []);
  CHILDREN_OF.get(parent).push(name);
}

// A cursor over the bytes, through a DataView so the same reader works in node
// and in the browser (there is no Buffer on the other side of the wire).
class Reader {
  constructor(bytes) {
    this.bytes = bytes;
    this.view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    this.at = 0;
  }

  need(bytes) {
    if (this.at + bytes > this.bytes.length) {
      throw new Error(`wanted ${bytes} bytes at offset ${this.at}, but the mesh ends at ${this.bytes.length}`);
    }
  }

  u8() {
    this.need(1);
    return this.view.getUint8(this.at++);
  }

  u16() {
    this.need(2);
    const value = this.view.getUint16(this.at, true);
    this.at += 2;
    return value;
  }

  i16() {
    this.need(2);
    const value = this.view.getInt16(this.at, true);
    this.at += 2;
    return value;
  }

  u32() {
    this.need(4);
    const value = this.view.getUint32(this.at, true);
    this.at += 4;
    return value;
  }

  i32() {
    this.need(4);
    const value = this.view.getInt32(this.at, true);
    this.at += 4;
    return value;
  }

  f32() {
    this.need(4);
    const value = this.view.getFloat32(this.at, true);
    this.at += 4;
    return value;
  }

  text(width) {
    this.need(width);
    const field = this.bytes.subarray(this.at, this.at + width);
    this.at += width;
    const end = field.indexOf(0);
    return new TextDecoder().decode(field.subarray(0, end === -1 ? width : end));
  }

  get left() {
    return this.bytes.length - this.at;
  }
}

// One mesh file, read into typed arrays the geometry can take directly.
export function parseMesh(input) {
  const bytes =
    input instanceof ArrayBuffer
      ? new Uint8Array(input)
      : input instanceof Uint8Array
        ? input
        : new Uint8Array(input.buffer ?? input);
  const r = new Reader(bytes);

  const header = r.text(24);
  if (header !== HEADER) throw new Error(`not a Linden binary mesh (header "${header}")`);

  const hasWeights = r.u8() !== 0;
  const hasDetailUV = r.u8() !== 0;
  const origin = [r.f32(), r.f32(), r.f32()];
  const rotation = [r.f32(), r.f32(), r.f32()];
  r.u8(); // rotation order: the viewer ignores it, and so does this
  const scale = [r.f32(), r.f32(), r.f32()];

  const count = r.u16();
  const positions = new Float32Array(count * 3);
  const normals = new Float32Array(count * 3);
  const binormals = new Float32Array(count * 3);
  const uvs = new Float32Array(count * 2);

  for (let i = 0; i < count * 3; i += 3) {
    positions[i] = r.f32();
    positions[i + 1] = r.f32();
    positions[i + 2] = r.f32();
  }
  for (let i = 0; i < count * 3; i += 3) {
    normals[i] = r.f32();
    normals[i + 1] = r.f32();
    normals[i + 2] = r.f32();
  }
  for (let i = 0; i < count * 3; i += 3) {
    binormals[i] = r.f32();
    binormals[i + 1] = r.f32();
    binormals[i + 2] = r.f32();
  }
  for (let i = 0; i < count * 2; i += 2) {
    uvs[i] = r.f32();
    uvs[i + 1] = r.f32();
  }
  if (hasDetailUV) for (let i = 0; i < count * 2; i += 1) r.f32();

  const compressed = new Float32Array(count);
  if (hasWeights) for (let i = 0; i < count; i += 1) compressed[i] = r.f32();

  const faceCount = r.u16();
  const faces = new Uint16Array(faceCount * 3);
  for (let i = 0; i < faceCount * 3; i += 1) faces[i] = r.i16();

  const joints = [];
  if (hasWeights) {
    const jointCount = r.u16();
    for (let i = 0; i < jointCount; i += 1) joints.push(r.text(64));
  }

  const morphs = [];
  let name = r.text(64);
  while (name !== FOOTER) {
    const vertices = r.i32();
    if (vertices < 0 || vertices * 48 > r.left) {
      throw new Error(`morph "${name}" claims ${vertices} vertices, which the file does not hold`);
    }
    const deltas = new Float32Array(vertices * 12);
    for (let i = 0; i < vertices; i += 1) {
      deltas[i * 12] = r.u32();
      for (let f = 1; f < 12; f += 1) deltas[i * 12 + f] = r.f32();
    }
    morphs.push({ name, vertices, deltas });
    name = r.text(64);
  }

  const remaps = r.left >= 4 ? r.i32() : 0;
  for (let i = 0; i < remaps * 2; i += 1) r.i32();

  return {
    header,
    hasWeights,
    hasDetailUV,
    origin,
    rotation,
    scale,
    count,
    positions,
    normals,
    binormals,
    uvs,
    compressed,
    faces,
    faceCount,
    joints,
    morphs,
    remaps,
    read: r.at,
    bytes: bytes.length,
  };
}

// The expanded joint list the compressed weights are numbered in: the joints the
// mesh names, walked in the skeleton's own order, with a joint repeated each time
// the walk leaves it by a different child.
//
// Only joints the mesh names can appear. A joint it does not name is not a bone
// the mesh is skinned to, so it cannot be one of the two the weights blend
// between — which is what the files show: the head names mNeck and mHead and its
// list is exactly those two, not the chest above them. A parent is put back in
// front of a child when the walk has moved on to another branch, because the
// pair a weight blends between is the earlier and the later entry, and the head
// of a chain is where a chain begins.
export function expandJoints(skinJoints) {
  const wanted = new Set(skinJoints);
  const expanded = [];

  function walk(parent, joint) {
    if (wanted.has(joint)) {
      if (!expanded.length) {
        expanded.push(joint);
      } else if (parent && expanded[expanded.length - 1] === parent) {
        expanded.push(joint);
      } else {
        if (parent && wanted.has(parent)) expanded.push(parent);
        expanded.push(joint);
      }
    }
    for (const child of CHILDREN_OF.get(joint) || []) walk(joint, child);
  }

  walk(null, 'mPelvis');
  return expanded;
}

// One vertex's two influences, out of its single compressed float: the whole
// part picks the joint and the one after it in the expanded list, the fraction
// says how much of the vertex goes to the second.
export function decodeWeight(value, expanded) {
  const index = Math.floor(value);
  const fraction = value - index;
  if (!expanded.length) return [['mPelvis', 1], ['mPelvis', 0]];
  if (index === 0) return [[expanded[0], 1], [expanded[1] ?? expanded[0], 0]];
  if (index < expanded.length) {
    return [
      [expanded[index - 1], 1 - fraction],
      [expanded[index], fraction],
    ];
  }
  // Past the end of the list: the joint before it owns the vertex, and the rest
  // is given to the root, so the mesh still moves with the body.
  return [
    [expanded[index - 1], 1 - fraction],
    ['mPelvis', fraction],
  ];
}

// The rig's own name for a skeleton joint: `mPelvis` is `pelvis`, and a joint
// the rig does not carry (`mSpine3`, `mHandThumb1Left`) belongs to the nearest
// ancestor it does.
export function rigName(joint, has) {
  let name = joint;
  while (name) {
    if (has(name)) return name;
    name = PARENT_OF.get(name);
  }
  return 'mPelvis';
}

export { PARENT_OF, CHILDREN_OF };
