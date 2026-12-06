// Writes the app icons for the installable viewer, with no image libraries:
// a small RGBA rasteriser plus a minimal PNG encoder on top of node's zlib.
//
//   node tools/make-icons.mjs
//
// The art is the region itself: sky, sun, water, a beach strip and a hill.

import zlib from 'node:zlib';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const OUT_DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'public', 'icons');

// --- PNG encoding ----------------------------------------------------------

const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();

function crc32(buf) {
  let c = 0xffffffff;
  for (const b of buf) c = CRC_TABLE[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function chunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const tag = Buffer.from(type, 'ascii');
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(Buffer.concat([tag, data])));
  return Buffer.concat([len, tag, data, crc]);
}

function encodePng(size, rgba) {
  const stride = size * 4;
  const raw = Buffer.alloc((stride + 1) * size);
  for (let y = 0; y < size; y++) {
    raw[y * (stride + 1)] = 0; // filter: none
    rgba.copy(raw, y * (stride + 1) + 1, y * stride, (y + 1) * stride);
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk('IHDR', ihdr),
    chunk('IDAT', zlib.deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

// --- the picture -----------------------------------------------------------

const mix = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];

const HORIZON = 0.44;
const WATER = 0.58;
const BACKDROP = [13, 24, 28];
const SKY_TOP = [96, 143, 170];
const SKY_LOW = [209, 226, 233];
const WATER_TOP = [42, 88, 97];
const WATER_LOW = [58, 128, 135];
const SAND = [198, 188, 143];
const GRASS_NEAR = [74, 118, 56];
const GRASS_FAR = [106, 146, 76];

function scene(u, v, w) {
  // sun, upper right
  const sx = (u - 0.71) * w;
  const sy = (v - 0.19) * w;
  const sun = Math.hypot(sx, sy);

  if (v < HORIZON) {
    let c = mix(SKY_TOP, SKY_LOW, Math.pow(v / HORIZON, 0.85));
    if (sun < w * 0.05) c = mix(c, [246, 242, 224], 0.92);
    else if (sun < w * 0.11) c = mix(c, [236, 238, 228], 0.28 * (1 - (sun - w * 0.05) / (w * 0.06)));
    return c;
  }

  if (v < WATER) return mix(WATER_TOP, WATER_LOW, (v - HORIZON) / (WATER - HORIZON));

  // two overlapping hillsides, so the silhouette is not a straight line
  const ridge =
    WATER + 0.035 + 0.028 * Math.sin(u * 6.1 + 0.9) + 0.013 * Math.cos(u * 13.7 + 2.1);
  if (v < ridge) return SAND;
  return mix(GRASS_FAR, GRASS_NEAR, (v - ridge) / (1 - ridge));
}

function render(size, { pad = 0, rounded = 0 }) {
  const data = Buffer.alloc(size * size * 4);
  const inner = size * (1 - 2 * pad);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const i = (y * size + x) * 4;
      const u = (x - pad * size) / inner;
      const v = (y - pad * size) / inner;
      const c = u >= 0 && u <= 1 && v >= 0 && v <= 1 ? scene(u, v, inner) : BACKDROP;
      let alpha = 255;
      if (rounded > 0) {
        const r = rounded * size;
        const cx = Math.min(x, size - 1 - x);
        const cy = Math.min(y, size - 1 - y);
        if (cx < r && cy < r && Math.hypot(r - cx, r - cy) > r) alpha = 0;
      }
      data[i] = c[0] | 0;
      data[i + 1] = c[1] | 0;
      data[i + 2] = c[2] | 0;
      data[i + 3] = alpha;
    }
  }
  return data;
}

await fsp.mkdir(OUT_DIR, { recursive: true });

const out = [
  ['icon-192.png', 192, { rounded: 0.2 }],
  ['icon-512.png', 512, { rounded: 0.2 }],
  // maskable: art pulled into the safe zone so any launcher mask keeps the view
  ['icon-maskable-512.png', 512, { pad: 0.14 }],
  // iOS applies its own rounding, so this one is a full square
  ['apple-touch-icon.png', 180, {}],
];

for (const [name, size, options] of out) {
  const file = path.join(OUT_DIR, name);
  await fsp.writeFile(file, encodePng(size, render(size, options)));
  console.log('wrote', path.relative(process.cwd(), file));
}
