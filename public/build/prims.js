import * as THREE from '/vendor/three.module.js';

// ---------------------------------------------------------------------------
// The primitives a builder can place.
//
// Every one is a unit-sized shape centred on its own origin: one metre across
// each way, and the object's dimensions are the mesh's scale. That is what makes
// scaling a handle drag rather than a new geometry, and what lets one property
// panel mean the same thing for all eight.
// ---------------------------------------------------------------------------

export const PRIMS = [
  { id: 'box', label: 'Box' },
  { id: 'sphere', label: 'Sphere' },
  { id: 'cylinder', label: 'Cylinder' },
  { id: 'cone', label: 'Cone' },
  { id: 'torus', label: 'Torus' },
  { id: 'tube', label: 'Tube' },
  { id: 'pyramid', label: 'Pyramid' },
  { id: 'plane', label: 'Plane' },
];

// Geometries are shared between objects: two hundred boxes should not upload
// two hundred copies of the same twelve triangles.
const cache = new Map();

export function primGeometry(type) {
  const hit = cache.get(type);
  if (hit) return hit;

  let geometry;
  switch (type) {
    case 'sphere':
      geometry = new THREE.SphereGeometry(0.5, 24, 16);
      break;
    case 'cylinder':
      geometry = new THREE.CylinderGeometry(0.5, 0.5, 1, 24, 1, false);
      break;
    case 'cone':
      geometry = new THREE.ConeGeometry(0.5, 1, 24);
      break;
    case 'torus':
      // Lying flat, the way SL's torus is: the hole faces up.
      geometry = new THREE.TorusGeometry(0.35, 0.15, 14, 32);
      geometry.rotateX(Math.PI / 2);
      break;
    case 'tube':
      geometry = new THREE.CylinderGeometry(0.5, 0.5, 1, 24, 1, true);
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
    case 'box':
    default:
      geometry = new THREE.BoxGeometry(1, 1, 1);
      break;
  }

  geometry.computeBoundingBox();
  geometry.computeBoundingSphere();
  cache.set(type, geometry);
  return geometry;
}

export function primLabel(type) {
  return PRIMS.find((p) => p.id === type)?.label || type;
}

// One object's mesh. Each gets its own material, because colour and transparency
// are properties of the object, not of its shape.
export function createPrimMesh({ type, color = '#c9d6da' }) {
  const material = new THREE.MeshStandardMaterial({
    color,
    roughness: 0.62,
    metalness: 0.06,
    transparent: true,
    opacity: 1,
    side: THREE.DoubleSide,
  });
  const mesh = new THREE.Mesh(primGeometry(type), material);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  mesh.userData.prim = true;
  return mesh;
}

// Default dimensions in SL metres. A plane is thin; everything else is a cube.
export function defaultSize(type) {
  if (type === 'plane') return { x: 2, y: 2, z: 0.04 };
  if (type === 'tube') return { x: 1, y: 1, z: 1 };
  return { x: 1, y: 1, z: 1 };
}
