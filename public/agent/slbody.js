import * as THREE from '/vendor/three.module.js';
import { parseMesh, expandJoints, decodeWeight, rigName } from './llm.js';

// ---------------------------------------------------------------------------
// The surface over the bones, out of the viewer's own body meshes.
//
// [llm.js](llm.js) reads the files; this turns three of them into one body bound
// to the rig in [avatar.js](avatar.js). Two conversions happen here and nowhere
// else:
//
//   • the frame. Avatar space is Second Life's — x forward, y to the avatar's
//     left, z up — and the view is drawn with x to the left, y forward, z up.
//     That is a quarter turn about z: (x, y, z) becomes (−y, x, z). Normals turn
//     with the surface, or the shading would come out inside out.
//
//   • the bones. A vertex's two influences come out of the file as skeleton
//     joint names, and the rig carries fewer joints than the skeleton: a spine
//     bone the mesh never names still owns vertices, and a finger belongs to the
//     hand it hangs off. `rigName` walks up the skeleton until it finds a joint
//     the rig has, so every vertex is weighted to something that moves.
//
// The meshes arrive over the network (they are three files, ~3 MB, served from
// `meshes/` beside this module), so the rig exists before the skin does: a body
// that failed to load leaves the skeleton view, not a crash.
// ---------------------------------------------------------------------------

// The order the viewer's avatar appearance loads them in: the body first, the
// head last, so a partial load is still a body.
const FILES = ['avatar_lower_body.llm', 'avatar_upper_body.llm', 'avatar_head.llm'];

// The default body's skin, until the bakes come over with the region's textures.
const SKIN_COLOUR = '#c99c78';

// `mHead` is the rig's `head`; the rig names joints without the `m`.
function rigKey(joint) {
  const bare = joint.replace(/^m/, '');
  return bare.charAt(0).toLowerCase() + bare.slice(1);
}

function buildSurface(file, mesh, indexOf) {
  const expanded = expandJoints(mesh.joints);
  const has = (joint) => indexOf.has(rigKey(joint));
  const count = mesh.count;

  const position = new Float32Array(count * 3);
  const normal = new Float32Array(count * 3);
  for (let i = 0; i < count; i += 1) {
    const at = i * 3;
    const x = mesh.positions[at];
    const y = mesh.positions[at + 1];
    const z = mesh.positions[at + 2];
    position[at] = -y;
    position[at + 1] = x;
    position[at + 2] = z;

    const nx = mesh.normals[at];
    const ny = mesh.normals[at + 1];
    const nz = mesh.normals[at + 2];
    normal[at] = -ny;
    normal[at + 1] = nx;
    normal[at + 2] = nz;
  }

  // Two influences per vertex, in the four slots three.js skins with; the file
  // only ever holds two.
  const skinIndex = new Uint16Array(count * 4);
  const skinWeight = new Float32Array(count * 4);
  for (let i = 0; i < count; i += 1) {
    const influences = decodeWeight(mesh.compressed[i], expanded);
    for (let slot = 0; slot < influences.length; slot += 1) {
      const [joint, weight] = influences[slot];
      const bone = rigKey(rigName(joint, has));
      skinIndex[i * 4 + slot] = indexOf.get(bone) ?? indexOf.get('pelvis') ?? 0;
      skinWeight[i * 4 + slot] = weight;
    }
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(position, 3));
  geometry.setAttribute('normal', new THREE.BufferAttribute(normal, 3));
  geometry.setAttribute('uv', new THREE.BufferAttribute(mesh.uvs, 2));
  geometry.setAttribute('skinIndex', new THREE.BufferAttribute(skinIndex, 4));
  geometry.setAttribute('skinWeight', new THREE.BufferAttribute(skinWeight, 4));
  geometry.setIndex(new THREE.BufferAttribute(mesh.faces, 1));
  geometry.computeBoundingSphere();

  const material = new THREE.MeshStandardMaterial({ color: SKIN_COLOUR, roughness: 0.62, metalness: 0 });
  const surface = new THREE.SkinnedMesh(geometry, material);
  surface.name = file;
  // The skin is one body drawn in three pieces; culling the pieces by their own
  // bounding spheres would pop bits of it out at the edge of the screen while
  // the bones are posed.
  surface.frustumCulled = false;
  return surface;
}

export async function loadBody({ bones, base = new URL('./meshes/', import.meta.url) }) {
  const indexOf = new Map(bones.map((bone, index) => [bone.name, index]));
  const surfaces = [];

  for (const file of FILES) {
    const response = await fetch(new URL(file, base));
    if (!response.ok) throw new Error(`${file}: HTTP ${response.status}`);
    surfaces.push(buildSurface(file, parseMesh(await response.arrayBuffer()), indexOf));
  }

  return surfaces;
}
