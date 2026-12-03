import * as THREE from '/vendor/three.module.js';
import { toThree } from './coords.js';

// ---------------------------------------------------------------------------
// The region: its files, its heightfield, and the ground you can see.
//
// Loading, decoding and the terrain mesh all live here, so the rest of the app
// asks for a height in metres and never touches a raw sample or a buffer.
// ---------------------------------------------------------------------------

// Load region.json, the raw heightfield and whatever the host last journalled.
export async function loadRegion({ regionPath }) {
  const [meta, terrainBuf, saved] = await Promise.all([
    fetch(`${regionPath}/region.json`).then((r) => {
      if (!r.ok) throw new Error(`region.json ${r.status}`);
      return r.json();
    }),
    fetch(`${regionPath}/terrain.raw`).then((r) => {
      if (!r.ok) throw new Error(`terrain.raw ${r.status}`);
      return r.arrayBuffer();
    }),
    fetch('/api/state')
      .then((r) => (r.ok ? r.json() : { agent: null }))
      .catch(() => ({ agent: null })),
  ]);

  const T = meta.terrain;
  const heights = new Uint16Array(terrainBuf);

  const rawToMetres = (v) => T.minHeight + (v / 65535) * (T.maxHeight - T.minHeight);

  // Bilinear terrain sample in SL metres.
  function heightAt(x, y) {
    const gx = Math.min(T.width - 1.001, Math.max(0, x / T.sampleSpacing));
    const gy = Math.min(T.height - 1.001, Math.max(0, y / T.sampleSpacing));
    const x0 = Math.floor(gx);
    const y0 = Math.floor(gy);
    const tx = gx - x0;
    const ty = gy - y0;
    const i = y0 * T.width + x0;
    const h00 = rawToMetres(heights[i]);
    const h10 = rawToMetres(heights[i + 1]);
    const h01 = rawToMetres(heights[i + T.width]);
    const h11 = rawToMetres(heights[i + T.width + 1]);
    return (h00 * (1 - tx) + h10 * tx) * (1 - ty) + (h01 * (1 - tx) + h11 * tx) * ty;
  }

  return { meta, T, heights, size: meta.size, rawToMetres, heightAt, saved };
}

// The region as geometry: the terrain, the sea around it and the bounds box.
export function buildScenery({ scene, region }) {
  const { meta, T, heights, size, rawToMetres } = region;

  // Terrain mesh, straight from the heightfield.
  const terrain = (() => {
    const W = T.width;
    const H = T.height;
    const positions = new Float32Array(W * H * 3);
    const colors = new Float32Array(W * H * 3);

    const sand = new THREE.Color('#c9bd97');
    const grass = new THREE.Color('#6d8a4c');
    const rock = new THREE.Color('#8b8377');
    const wet = new THREE.Color('#7d8264');
    const tmp = new THREE.Color();

    for (let j = 0; j < H; j++) {
      for (let i = 0; i < W; i++) {
        const x = i * T.sampleSpacing;
        const y = j * T.sampleSpacing;
        const h = rawToMetres(heights[j * W + i]);
        const o = (j * W + i) * 3;
        positions[o] = x;
        positions[o + 1] = h;
        positions[o + 2] = -y;

        // Slope in metres per metre, from the heightfield neighbours, so steep
        // ground can show dirt and rock the way bare terrain does.
        const hl = rawToMetres(heights[j * W + Math.max(0, i - 1)]);
        const hr = rawToMetres(heights[j * W + Math.min(W - 1, i + 1)]);
        const hd = rawToMetres(heights[Math.max(0, j - 1) * W + i]);
        const hu = rawToMetres(heights[Math.min(H - 1, j + 1) * W + i]);
        const slope = Math.hypot((hr - hl) / 2, (hu - hd) / 2);

        const wet0 = meta.waterHeight;
        if (h < wet0 - 0.1) {
          tmp.copy(wet).lerp(sand, THREE.MathUtils.clamp((h - wet0 + 4) / 4, 0, 1));
        } else if (h < wet0 + 1.2) {
          tmp.copy(sand);
        } else if (h < 30) {
          tmp.copy(sand).lerp(grass, THREE.MathUtils.clamp((h - wet0 - 1.2) / 3.4, 0, 1));
        } else {
          tmp.copy(grass).lerp(rock, THREE.MathUtils.clamp((h - 30) / 9, 0, 1));
        }

        // Steep faces turn to rock, which is what gives the surface its shape.
        tmp.lerp(rock, THREE.MathUtils.clamp((slope - 0.5) / 0.55, 0, 1));

        // Fine per-vertex variation so flat lighting doesn't read as plastic.
        // Hash rather than a modulus, which lays out a visible diagonal lattice.
        const n = Math.sin(i * 12.9898 + j * 78.233) * 43758.5453;
        const dither = n - Math.floor(n) - 0.5;
        tmp.offsetHSL(0, 0.015 * dither, 0.03 * dither);

        colors[o] = tmp.r;
        colors[o + 1] = tmp.g;
        colors[o + 2] = tmp.b;
      }
    }

    const index = new Uint32Array((W - 1) * (H - 1) * 6);
    let p = 0;
    for (let j = 0; j < H - 1; j++) {
      for (let i = 0; i < W - 1; i++) {
        const a = j * W + i;
        const b = a + 1;
        const c = a + W;
        const d = c + 1;
        // Counter-clockwise seen from above, so normals point up.
        index[p++] = a;
        index[p++] = b;
        index[p++] = c;
        index[p++] = b;
        index[p++] = d;
        index[p++] = c;
      }
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    geo.setIndex(new THREE.BufferAttribute(index, 1));
    geo.computeVertexNormals();
    geo.computeBoundingSphere();

    // Lambert rather than Standard: the terrain is matte and vertex-coloured, so
    // physically based shading buys no visible difference and costs a much
    // heavier fragment shader over every pixel of the screen.
    const mat = new THREE.MeshLambertMaterial({ vertexColors: true });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.receiveShadow = true;
    // Terrain doesn't cast: with nothing else in the scene yet it only produced
    // self-shadow banding on flat slopes.
    mesh.castShadow = false;
    scene.add(mesh);
    return mesh;
  })();

  // Water: one plane, larger than the region so the horizon reads as ocean.
  const water = (() => {
    const waterGeo = new THREE.PlaneGeometry(size * 6, size * 6, 1, 1);
    waterGeo.rotateX(-Math.PI / 2);
    // The water plane covers most of the screen whenever the camera looks out to
    // sea, so its material has to be cheap per pixel; it does not receive
    // shadows because nothing is above it to cast onto it.
    const waterMat = new THREE.MeshLambertMaterial({
      color: new THREE.Color('#285f6e'),
      transparent: true,
      opacity: 0.86,
      depthWrite: false,
    });
    const mesh = new THREE.Mesh(waterGeo, waterMat);
    mesh.position.copy(toThree({ x: size / 2, y: size / 2, z: meta.waterHeight }, new THREE.Vector3()));
    mesh.receiveShadow = false;
    scene.add(mesh);
    return mesh;
  })();

  // Region bounds: a faint box, so the extent of the sim is visible.
  const bounds = new THREE.LineSegments(
    new THREE.EdgesGeometry(new THREE.BoxGeometry(size, 90, size)),
    new THREE.LineBasicMaterial({ color: new THREE.Color('#d7f3ea'), transparent: true, opacity: 0.26 })
  );
  bounds.position.copy(toThree({ x: size / 2, y: size / 2, z: 45 }, new THREE.Vector3()));
  scene.add(bounds);

  return { terrain, water, bounds };
}
