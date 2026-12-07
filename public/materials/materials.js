import * as THREE from '/vendor/three.module.js';
import { decodeTiff } from './tiff.js';
import * as assets from './assets.js';

// ---------------------------------------------------------------------------
// Materials: the surfaces a prim or a prop is made of.
//
// A material is a name and a small document — one entry in
// `public/materials/materials.json` — that names its texture maps and the
// metallic-roughness numbers between them. This file turns that document into
// three materials and hands out a fresh one per object, because colour and
// transparency stay properties of the object while the maps and the PBR numbers
// are shared.
//
// The field names are the ones glTF uses for a metallic-roughness material
// (`baseColorTexture`, `normalTexture`, `roughnessTexture`, `emissiveTexture`,
// `metalness`…), spelled as the viewer's editor spells them. That is on
// purpose: a material can be written by hand, copied out of a GLB, or pointed at
// a texture set that was exported for one.
//
// PNG, JPEG and WebP are decoded by the browser. TIFF is not, so it is read here
// (materials/tiff.js) and drawn into a canvas first, which means the same specs
// work in a page and inside the APK with no host to convert anything.
//
// An image picked on the phone becomes a material too: the bytes go into the
// device's image store (materials/assets.js), the document keeps a reference,
// and it joins this library for the session and for the next launch.
//
// UVs on a prim come from its geometry, one tile across each face
// (build/volume.js); `tiling` repeats the map inside that face. A prop keeps the
// UVs its model came with, and `tiling` multiplies those.
// ---------------------------------------------------------------------------

const TIFF = /\.tiff?$/i;
const DEVICE_KEY = 'slviewer.materials.device';

function number(value, fallback) {
  return Number.isFinite(value) ? Number(value) : fallback;
}

function color(value, fallback) {
  try {
    return new THREE.Color(value || fallback);
  } catch {
    return new THREE.Color(fallback);
  }
}

// A decoded image, into a canvas the texture can be built from. TIFF is drawn
// from its own pixels; everything else is handed to the browser to decode.
function canvasFromPixels({ width, height, data }) {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  canvas.getContext('2d').putImageData(new ImageData(data, width, height), 0, 0);
  return canvas;
}

async function canvasFromBlob(blob) {
  const canvas = document.createElement('canvas');
  if (typeof createImageBitmap === 'function') {
    const bitmap = await createImageBitmap(blob);
    canvas.width = bitmap.width;
    canvas.height = bitmap.height;
    canvas.getContext('2d').drawImage(bitmap, 0, 0);
    bitmap.close?.();
    return canvas;
  }
  // Older WebViews: an <img> decodes the same formats, it just cannot be drawn
  // until it has loaded.
  const url = URL.createObjectURL(blob);
  try {
    const image = await new Promise((resolve, reject) => {
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = () => reject(new Error('the browser could not decode this image'));
      img.src = url;
    });
    canvas.width = image.naturalWidth;
    canvas.height = image.naturalHeight;
    canvas.getContext('2d').drawImage(image, 0, 0);
    return canvas;
  } finally {
    URL.revokeObjectURL(url);
  }
}

function finish(texture, srgb) {
  texture.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  texture.anisotropy = 4;
  texture.needsUpdate = true;
  return texture;
}

function readDevice() {
  try {
    const raw = localStorage.getItem(DEVICE_KEY);
    const list = raw ? JSON.parse(raw) : [];
    return Array.isArray(list) ? list.filter((item) => item && item.name && item.def) : [];
  } catch {
    return [];
  }
}

function writeDevice(list) {
  try {
    localStorage.setItem(DEVICE_KEY, JSON.stringify(list));
    return true;
  } catch (err) {
    console.warn('[materials] could not keep the picked materials', err);
    return false;
  }
}

// ---------------------------------------------------------------------------

export async function loadMaterials({ root = '/materials', log = console } = {}) {
  const entries = new Map();
  const names = [];
  const failures = [];
  const pending = new Map();

  let spec = { format: 1, textures: 'textures', materials: {} };
  try {
    const response = await fetch(`${root}/materials.json`, { cache: 'no-cache' });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    spec = await response.json();
  } catch (err) {
    log.warn?.('[materials] no material document at', `${root}/materials.json —`, err.message ?? err);
  }

  const textures = spec.textures ? String(spec.textures).replace(/\/$/, '') : 'textures';
  const urlOf = (file) => (String(file).startsWith('/') ? String(file) : `${root}/${textures}/${file}`);

  async function textureFromBlob(blob, name, { srgb }) {
    if (TIFF.test(name || '') || /tiff/.test(blob.type || '')) {
      const pixels = decodeTiff(new Uint8Array(await blob.arrayBuffer()));
      return finish(new THREE.CanvasTexture(canvasFromPixels(pixels)), srgb);
    }
    return finish(new THREE.CanvasTexture(await canvasFromBlob(blob)), srgb);
  }

  // One fetch per file, however many materials name it. A map that is not there
  // is a warning and a missing channel, never a material that cannot be used.
  function map(file, opts) {
    if (!file) return Promise.resolve(null);
    const ref = String(file);
    if (!pending.has(ref)) {
      const load = ref.startsWith('asset:')
        ? assets
            .get(ref.slice('asset:'.length))
            .then((asset) => {
              if (!asset) throw new Error('the image is no longer on this device');
              return textureFromBlob(asset.blob, asset.name, opts);
            })
        : fetch(urlOf(ref)).then(async (response) => {
            if (!response.ok) throw new Error(`HTTP ${response.status}`);
            return textureFromBlob(await response.blob(), ref, opts);
          });
      pending.set(
        ref,
        load.catch((err) => {
          failures.push({ file: ref, message: err.message ?? String(err) });
          log.warn?.('[materials] texture skipped', ref, err.message ?? err);
          return null;
        })
      );
    }
    return pending.get(ref);
  }

  // Textures are cloned per material so that two materials naming one file can
  // tile it differently; the pixels are still one upload.
  function take(texture, tiling) {
    if (!texture) return null;
    const copy = texture.clone();
    copy.repeat.set(number(tiling[0], 1), number(tiling[1], 1));
    copy.wrapS = texture.wrapS;
    copy.wrapT = texture.wrapT;
    copy.needsUpdate = true;
    return copy;
  }

  async function addEntry(name, def, label) {
    if (entries.has(name)) return entries.get(name);
    const tiling = Array.isArray(def.tiling) ? def.tiling : [1, 1];

    const entry = {
      name,
      label: label || def.label || name,
      def,
      device: String(def.baseColorTexture || '').startsWith('asset:'),
      baseColor: color(def.baseColor, '#c8c8c8'),
      roughness: number(def.roughness, 0.7),
      metalness: number(def.metalness, 0),
      emissive: color(def.emissive, '#000000'),
      emissiveIntensity: number(def.emissiveIntensity, 1),
      normalScale: number(def.normalScale, 1),
      alpha: number(def.alpha, 1),
      alphaMode: def.alphaMode || 'opaque',
      maps: {},
    };

    const [base, normal, roughness, metalness, ao, emissive] = await Promise.all([
      map(def.baseColorTexture, { srgb: true }),
      map(def.normalTexture, { srgb: false }),
      map(def.roughnessTexture, { srgb: false }),
      map(def.metalnessTexture, { srgb: false }),
      map(def.occlusionTexture, { srgb: false }),
      map(def.emissiveTexture, { srgb: true }),
    ]);

    entry.maps = {
      map: take(base, tiling),
      normalMap: take(normal, tiling),
      roughnessMap: take(roughness, tiling),
      metalnessMap: take(metalness, tiling),
      aoMap: take(ao, tiling),
      emissiveMap: take(emissive, tiling),
    };

    entries.set(name, entry);
    names.push(name);
    return entry;
  }

  for (const [name, def] of Object.entries(spec.materials || {})) {
    if (!def || typeof def !== 'object') continue;
    await addEntry(name, def, def.label);
  }

  // The materials picked on this device, from before. A picture that is gone
  // takes its material with it and says so; the rest still load.
  for (const item of readDevice()) {
    try {
      await addEntry(item.name, item.def, item.label);
    } catch (err) {
      failures.push({ file: item.label || item.name, message: err.message ?? String(err) });
    }
  }

  // A fresh material for one object, so its colour and transparency are its own
  // while the maps and the PBR numbers are the library's.
  function build(name, { color: tint, alpha } = {}) {
    const entry = entries.get(name);
    if (!entry) return null;
    const opacity = Number.isFinite(alpha) ? alpha : entry.alpha;
    const material = new THREE.MeshStandardMaterial({
      color: tint ? new THREE.Color(tint) : entry.baseColor.clone(),
      roughness: entry.roughness,
      metalness: entry.metalness,
      emissive: entry.emissive.clone(),
      emissiveIntensity: entry.emissiveIntensity,
      normalMap: entry.maps.normalMap || null,
      normalScale: new THREE.Vector2().setScalar(entry.normalScale),
      map: entry.maps.map || null,
      roughnessMap: entry.maps.roughnessMap || null,
      metalnessMap: entry.maps.metalnessMap || null,
      aoMap: entry.maps.aoMap || null,
      emissiveMap: entry.maps.emissiveMap || null,
      transparent: opacity < 1 || entry.alphaMode === 'blend',
      opacity,
      side: THREE.DoubleSide,
    });
    material.name = `material ${name}`;
    // A blended material stays transparent even at alpha 1, so the model does not
    // have to re-derive that from the alpha alone when it writes opacity.
    material.userData.alphaBlend = entry.alphaMode === 'blend';
    return material;
  }

  // A prop keeps its model's geometry and UVs and gets the library's surface on
  // every mesh in it. The colour is left white so the maps come through as they
  // were authored; a tint is the caller's business.
  function apply(object3d, name, opts) {
    const material = build(name, opts);
    if (!material) return 0;
    let count = 0;
    object3d.traverse((node) => {
      if (!node.isMesh) return;
      node.material = material;
      count++;
    });
    return count;
  }

  // An image from the device, as a material of its own. The file is stored once
  // and referenced by id; the material is titled with the file's own name so the
  // list says what you picked.
  async function fromFile(file) {
    if (!file) throw new Error('no image');
    const id =
      (typeof crypto !== 'undefined' && crypto.randomUUID && crypto.randomUUID()) ||
      `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 10)}`;
    const name = `device:${id}`;
    const def = {
      label: file.name || 'picked image',
      baseColor: '#ffffff',
      baseColorTexture: `asset:${id}`,
      roughness: 0.8,
      metalness: 0.05,
      tiling: [1, 1],
    };

    // Decoded before it is stored, so a file this build cannot read is refused
    // without leaving anything behind.
    await textureFromBlob(file.slice(0, file.size, file.type), file.name, { srgb: true });

    await assets.put(id, { blob: file.slice(0, file.size, file.type), name: file.name || 'picked image' });
    try {
      await addEntry(name, def, def.label);
    } catch (err) {
      await assets.remove(id);
      throw err;
    }
    const list = readDevice().filter((item) => item.name !== name);
    list.push({ name, label: def.label, def });
    writeDevice(list);
    return name;
  }

  function forget(name) {
    const entry = entries.get(name);
    if (!entry || !entry.device) return false;
    entries.delete(name);
    const at = names.indexOf(name);
    if (at >= 0) names.splice(at, 1);
    const ref = String(entry.def.baseColorTexture || '');
    if (ref.startsWith('asset:')) assets.remove(ref.slice('asset:'.length));
    writeDevice(readDevice().filter((item) => item.name !== name));
    return true;
  }

  return {
    root,
    spec,
    names,
    failures,
    get: (name) => entries.get(name) || null,
    has: (name) => entries.has(name),
    build,
    apply,
    fromFile,
    forget,
    list: () => [...entries.values()].map((entry) => ({ name: entry.name, label: entry.label })),
  };
}
