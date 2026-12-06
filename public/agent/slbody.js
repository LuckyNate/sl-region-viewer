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
// The skin is the default avatar's own: three 512² bakes out of OpenSim's
// `assets/Avatar/Newruth` set — the texture the region's default avatar is drawn
// with — decoded to PNG in `textures/`. The meshes' texture coordinates are the
// files' own and land on those bakes unaltered, so nothing is remapped here: the
// UVs are copied across exactly as they are read.
//
// Two of the three are drawn dressed. Second Life's clothes are a layer on that
// same texture rather than geometry, so the default shirt and trousers are
// composited into the upper and lower bakes — `*_dressed.png`, baked by
// [`tools/dress.mjs`](../../tools/dress.mjs) out of the library's own wearables
// and the viewer's garment masks, and read here exactly like a skin. The head has
// no clothes on it and is the skin alone.
//
// The meshes arrive over the network (they are three files, ~3 MB, served from
// `meshes/` beside this module), so the rig exists before the skin does: a body
// that failed to load leaves the skeleton view, not a crash.
// ---------------------------------------------------------------------------

// The order the viewer's avatar appearance loads them in: the body first, the
// head last, so a partial load is still a body. Each part carries the bake that
// covers it: the lower body's trousers, legs and bare feet, the upper body's
// shirt over the torso and arms, and the head's face, ears and mouth.
const FILES = [
  { mesh: 'avatar_lower_body.llm', skin: 'avatar_lower_dressed.png' },
  { mesh: 'avatar_upper_body.llm', skin: 'avatar_upper_dressed.png' },
  { mesh: 'avatar_head.llm', skin: 'avatar_head.png' },
];

// What a part is drawn in before its skin has decoded, and what it keeps if the
// skin never arrives: the colour the default avatar's bakes average out to.
const SKIN_COLOUR = '#c99c78';

// `mHead` is the rig's `head`; the rig names joints without the `m`.
function rigKey(joint) {
  const bare = joint.replace(/^m/, '');
  return bare.charAt(0).toLowerCase() + bare.slice(1);
}

function buildSurface(part, mesh, indexOf) {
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
  surface.name = part.mesh;
  // The skin is one body drawn in three pieces; culling the pieces by their own
  // bounding spheres would pop bits of it out at the edge of the screen while
  // the bones are posed.
  surface.frustumCulled = false;
  return surface;
}

// The skin is fetched, decoded and uploaded on its own: the part shows in its
// flat colour the moment its mesh is there, and takes the bake when it lands. A
// skin that fails leaves that one part flat rather than taking the body down.
function paint(surface, url) {
  new THREE.TextureLoader().load(
    url.href,
    (map) => {
      // The bakes are authored in sRGB, and drawn over a white material so the
      // texture is what shows; three.js needs to be told both.
      map.colorSpace = THREE.SRGBColorSpace;
      map.anisotropy = 4;
      surface.material.map = map;
      surface.material.color.set(0xffffff);
      surface.material.needsUpdate = true;
    },
    undefined,
    (error) => console.warn(`[agent] the skin ${url.pathname} did not load`, error),
  );
}

export async function loadBody({
  bones,
  base = new URL('./meshes/', import.meta.url),
  skins = new URL('./textures/', import.meta.url),
}) {
  const indexOf = new Map(bones.map((bone, index) => [bone.name, index]));
  const surfaces = [];

  for (const part of FILES) {
    const response = await fetch(new URL(part.mesh, base));
    if (!response.ok) throw new Error(`${part.mesh}: HTTP ${response.status}`);
    const surface = buildSurface(part, parseMesh(await response.arrayBuffer()), indexOf);
    paint(surface, new URL(part.skin, skins));
    surfaces.push(surface);
  }

  return surfaces;
}
