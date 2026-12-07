import * as THREE from '/vendor/three.module.js';
import { SHAPE_OF, defaultShape, shapeKey, volumeGeometry } from './volume.js';

// ---------------------------------------------------------------------------
// The primitives a builder can place.
//
// The seven shapes are Second Life's own: each is a profile swept along a path
// (volume.js), so hollow, twist, taper and the two cuts are properties of the
// shape rather than of a model file. Every one is a unit-sized shape centred on
// its own origin, and the object's dimensions are the mesh's scale, which is what
// makes scaling a handle drag rather than a new geometry.
// ---------------------------------------------------------------------------

export const PRIMS = [
  { id: 'box', label: 'Box' },
  { id: 'cylinder', label: 'Cylinder' },
  { id: 'prism', label: 'Prism' },
  { id: 'sphere', label: 'Sphere' },
  { id: 'torus', label: 'Torus' },
  { id: 'tube', label: 'Tube' },
  { id: 'ring', label: 'Ring' },
];

// Shapes the palette no longer offers but that an older journal may still name.
// They keep rendering so a region built before the prim work does not fall apart.
const LEGACY = new Set(['cone', 'pyramid', 'plane']);

// Geometries are shared between objects: two hundred boxes should not upload two
// hundred copies of the same twelve triangles. The key carries the shape
// parameters, so two prims that differ only in twist get their own.
const cache = new Map();
const CACHE_MAX = 160;

function legacyGeometry(type) {
  const hit = cache.get(type);
  if (hit) return hit;

  let geometry;
  switch (type) {
    case 'cone':
      geometry = new THREE.ConeGeometry(0.5, 1, 24);
      break;
    case 'pyramid':
      geometry = new THREE.ConeGeometry(0.7, 1, 4);
      geometry.rotateY(Math.PI / 4);
      break;
    case 'plane':
      // Horizontal, so a plane placed on the ground reads as a floor.
      geometry = new THREE.PlaneGeometry(1, 1);
      geometry.rotateX(-Math.PI / 2);
      break;
    default:
      geometry = new THREE.BoxGeometry(1, 1, 1);
      break;
  }

  geometry.computeBoundingBox();
  geometry.computeBoundingSphere();
  cache.set(type, geometry);
  return geometry;
}

export function primGeometry(type, shape) {
  if (LEGACY.has(type) || !SHAPE_OF[type]) return legacyGeometry(type);

  const key = shapeKey(type, shape);
  const hit = cache.get(key);
  if (hit) {
    // Keep recently used shapes at the front, so a region of similar prims keeps
    // hitting the cache while a stale one falls out.
    cache.delete(key);
    cache.set(key, hit);
    return hit;
  }

  const geometry = volumeGeometry(type, shape || defaultShape(type));
  cache.set(key, geometry);
  if (cache.size > CACHE_MAX) cache.delete(cache.keys().next().value);
  return geometry;
}

export function primLabel(type) {
  return PRIMS.find((p) => p.id === type)?.label || type;
}

// The surface a prim gets when no material from the library is on it: colour
// only, slightly rough, a little metallic so it catches the sun.
export function createPrimMaterial({ color = '#c9d6da' } = {}) {
  return new THREE.MeshStandardMaterial({
    color,
    roughness: 0.62,
    metalness: 0.06,
    transparent: true,
    opacity: 1,
    side: THREE.DoubleSide,
  });
}

// One object's mesh. Each gets its own material, because colour and transparency
// are properties of the object, not of its shape.
export function createPrimMesh({ type, color = '#c9d6da', shape }) {
  const material = createPrimMaterial({ color });
  const mesh = new THREE.Mesh(primGeometry(type, shape), material);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  mesh.userData.prim = true;
  return mesh;
}

// Default dimensions in SL metres. A plane is thin; everything else is a cube.
export function defaultSize(type) {
  if (type === 'plane') return { x: 2, y: 2, z: 0.04 };
  return { x: 1, y: 1, z: 1 };
}
