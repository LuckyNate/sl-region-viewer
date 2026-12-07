// Starter textures for the material library.
//
// The viewer's materials (public/materials/materials.json) name their maps by
// file, and this writes a first set of them: tileable base colours, height
// derived normal maps and a roughness map. No dependency and no network — a PNG
// is four chunks and a zlib stream — so a fresh clone can regenerate the whole
// folder with `npm run textures`.
//
// Everything is procedural and seeded, so the same command always writes the
// same bytes. Replace any file here with a photographed or authored one of the
// same name and the library picks it up: the spec, not this script, is the
// source of truth about what a material is.

import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';

const SIZE = 512;
const HERE = path.dirname(fileURLToPath(import.meta.url));
const OUT = path.join(HERE, '..', 'public', 'materials', 'textures');

// ---------------------------------------------------------------------------
// PNG
// ---------------------------------------------------------------------------

const CRC_TABLE = (() => {
  const table = new Int32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c;
  }
  return table;
})();

function crc32(buf) {
  let c = -1;
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ -1) >>> 0;
}

function chunk(type, data) {
  const head = Buffer.alloc(8);
  head.writeUInt32BE(data.length, 0);
  head.write(type, 4, 'ascii');
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(Buffer.concat([head.subarray(4), data])), 0);
  return Buffer.concat([head, data, crc]);
}

function writePng(file, rgba, width = SIZE, height = SIZE) {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bits per channel
  ihdr[9] = 6; // RGBA
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;
  const stride = width * 4;
  const raw = Buffer.alloc((stride + 1) * height);
  for (let y = 0; y < height; y++) {
    raw[y * (stride + 1)] = 0; // no filter
    Buffer.from(rgba.buffer, y * stride, stride).copy(raw, y * (stride + 1) + 1);
  }
  const png = Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', zlib.deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ]);
  fs.writeFileSync(path.join(OUT, file), png);
  return `${file} ${(png.length / 1024).toFixed(1)} kB`;
}

// ---------------------------------------------------------------------------
// Tileable noise
// ---------------------------------------------------------------------------

function hash(x, y, seed) {
  let h = Math.imul(x, 374761393) ^ Math.imul(y, 668265263) ^ Math.imul(seed, 2246822519);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

const smooth = (t) => t * t * (3 - 2 * t);
const wrap = (i, period) => ((i % period) + period) % period;

// Value noise on a lattice that repeats every `period` cells, so a texture whose
// coordinates run 0..period tiles without a seam.
function valueNoise(x, y, period, seed) {
  const x0 = Math.floor(x);
  const y0 = Math.floor(y);
  const fx = smooth(x - x0);
  const fy = smooth(y - y0);
  const a = hash(wrap(x0, period), wrap(y0, period), seed);
  const b = hash(wrap(x0 + 1, period), wrap(y0, period), seed);
  const c = hash(wrap(x0, period), wrap(y0 + 1, period), seed);
  const d = hash(wrap(x0 + 1, period), wrap(y0 + 1, period), seed);
  return (a * (1 - fx) + b * fx) * (1 - fy) + (c * (1 - fx) + d * fx) * fy;
}

// u, v in 0..1. Each octave doubles the lattice, which keeps the tiling exact.
function fbm(u, v, { seed = 1, base = 4, octaves = 5 } = {}) {
  let sum = 0;
  let amp = 0.5;
  let norm = 0;
  let period = base;
  for (let i = 0; i < octaves; i++) {
    sum += amp * valueNoise(u * period, v * period, period, seed + i * 131);
    norm += amp;
    amp *= 0.5;
    period *= 2;
  }
  return sum / norm;
}

const mix = (a, b, t) => a + (b - a) * t;

function shade(fn) {
  const rgba = new Uint8Array(SIZE * SIZE * 4);
  for (let y = 0; y < SIZE; y++) {
    for (let x = 0; x < SIZE; x++) {
      const [r, g, b, a = 255] = fn(x / SIZE, y / SIZE, x, y);
      const at = (y * SIZE + x) * 4;
      rgba[at] = Math.max(0, Math.min(255, r));
      rgba[at + 1] = Math.max(0, Math.min(255, g));
      rgba[at + 2] = Math.max(0, Math.min(255, b));
      rgba[at + 3] = a;
    }
  }
  return rgba;
}

// A tangent-space normal map from a height function, with the edges sampled
// across the tile so the normal map tiles as well as the height does.
function normalFromHeight(height, strength = 2.2) {
  return shade((u, v) => {
    const e = 1 / SIZE;
    const hu = (height((u + e) % 1, v) - height((u - e + 1) % 1, v)) * strength;
    const hv = (height(u, (v + e) % 1) - height(u, (v - e + 1) % 1)) * strength;
    const n = [hu, hv, 1];
    const len = Math.hypot(...n) || 1;
    return [
      (n[0] / len) * 0.5 * 255 + 127.5,
      (n[1] / len) * 0.5 * 255 + 127.5,
      (n[2] / len) * 0.5 * 255 + 127.5,
    ];
  });
}

const joint = (u, v, cells) => {
  const du = Math.abs(((u * cells) % 1) - 0);
  const dv = Math.abs(((v * cells) % 1) - 0);
  return Math.min(du, dv) < 1.5 / SIZE ? 1 : 0;
};

// ---------------------------------------------------------------------------
// The textures
// ---------------------------------------------------------------------------

const concreteHeight = (u, v) => fbm(u, v, { seed: 7, base: 8 }) * 0.6 + fbm(u, v, { seed: 19, base: 64 }) * 0.4;

const concrete = shade((u, v, x, y) => {
  const n = concreteHeight(u, v);
  const grit = hash(x, y, 991) * 12 - 6;
  const seam = joint(u, v, 2) ? 42 : 0;
  const base = 148 + n * 46 + grit - seam;
  return [base * 1.02, base, base * 0.95];
});

const steel = shade((u, v, x, y) => {
  // Brushed steel is streaks along one axis: high frequency across, low along.
  const streak = fbm(u * 0.35, v * 26, { seed: 41, base: 4, octaves: 4 });
  const cloud = fbm(u, v, { seed: 53, base: 2, octaves: 3 });
  const n = streak * 0.75 + cloud * 0.25;
  const base = 126 + n * 62;
  return [base * 0.93, base * 0.97, base * 1.06];
});

const steelRough = shade((u, v, x, y) => {
  const streak = fbm(u * 0.35, v * 26, { seed: 41, base: 4, octaves: 4 });
  const n = 0.28 + streak * 0.34 + hash(x, y, 17) * 0.05;
  const v255 = n * 255;
  return [v255, v255, v255];
});

const rustHeight = (u, v) => fbm(u, v, { seed: 61, base: 6 }) * 0.65 + fbm(u, v, { seed: 71, base: 40 }) * 0.35;

const rust = shade((u, v, x, y) => {
  const n = rustHeight(u, v);
  const flake = fbm(u, v, { seed: 83, base: 3, octaves: 3 });
  const t = Math.min(1, n * 1.3);
  const r = mix(64, 168, t) * (0.8 + flake * 0.4);
  const g = mix(42, 92, t) * (0.8 + flake * 0.4);
  const b = mix(32, 52, t) * (0.8 + flake * 0.4);
  const speck = hash(x, y, 403) > 0.985 ? 34 : 0;
  return [r + speck, g + speck, b + speck];
});

// A dark panel with lit seams: the base colour is nearly black and the glow is
// the emissive map, so the same material reads as neon in the dark and as a
// panelled wall in daylight.
const NEON_CELLS = 4;

const neon = shade((u, v) => {
  const line = joint(u, v, NEON_CELLS);
  const panel = 16 + fbm(u, v, { seed: 97, base: 4, octaves: 3 }) * 12;
  return line ? [40, 120, 132] : [panel, panel * 1.15, panel * 1.3];
});

const neonEmissive = shade((u, v) => {
  const line = joint(u, v, NEON_CELLS);
  const glow = line ? 1 : 0.045;
  return [59 * glow, 232 * glow, 255 * glow];
});

// ---------------------------------------------------------------------------

fs.mkdirSync(OUT, { recursive: true });
const written = [
  writePng('concrete.png', concrete),
  writePng('concrete-normal.png', normalFromHeight(concreteHeight, 1.6)),
  writePng('steel.png', steel),
  writePng('steel-rough.png', steelRough),
  writePng('rust.png', rust),
  writePng('rust-normal.png', normalFromHeight(rustHeight, 2.4)),
  writePng('neon.png', neon),
  writePng('neon-emissive.png', neonEmissive),
];
console.log(`[textures] wrote ${written.length} textures to public/materials/textures/`);
for (const line of written) console.log('  ' + line);
