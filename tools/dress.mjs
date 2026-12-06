// ---------------------------------------------------------------------------
// The default avatar's clothes, baked over the skin.
//
// Second Life's clothing is not geometry: it is a layer on the body's own
// texture. A viewer draws a garment by taking the clothing texture, tinting it
// with the wearable's colour parameters, and cutting it to size with the
// viewer's own alpha masks — `shirt_sleeve_alpha.tga` and friends, shipped in
// `character/` beside `avatar_lad.xml` and named by it. A blank texture (the
// library's "Blank Texture", 5748decc-…, which is what the default shirt and
// trousers actually wear) therefore produces a plain garment in exactly the
// tinted colour, cut where the sliders say.
//
// So this is the viewer's compositing, done once, offline: the skin bakes in
// `public/agent/textures/` with the shirt on the upper body and the trousers on
// the lower body, written beside them as `*_dressed.png`. Nothing is invented —
// the colours come out of the default wearables and the edges out of the masks.
//
//   node tools/dress.mjs           write the two bakes
//   node tools/dress.mjs --dump    also write the masks and the garment alpha
//                                  to /tmp, to be looked at
//
// Where the pieces come from (a local OpenSim install; the files are read, not
// copied, and only the finished bakes are kept in the repository):
//
//   ~/opensim/bin/assets/ClothingAssetSet/newshirt.dat, newpants.dat
//   ~/opensim/bin/openmetaverse_data/{shirt,pants}_*_alpha.tga
//
// The bounds of this file's reach: no wrinkles, no shading of its own, no
// normal map. A viewer gets its form from the body's normals and from
// `bump_shirt_wrinkles.tga`; the first of those is here because the mesh is lit,
// the second is not drawn.
// ---------------------------------------------------------------------------

import { readFileSync, writeFileSync } from 'node:fs';
import { inflateSync, deflateSync } from 'node:zlib';
import { parseMesh, expandJoints, decodeWeight } from '../public/agent/llm.js';

const HOME = process.env.HOME ?? '';
const DATA = process.env.OMV_DATA ?? `${HOME}/opensim/bin/openmetaverse_data`;
const ASSETS = process.env.OMV_ASSETS ?? `${HOME}/opensim/bin/assets`;
const SIZE = 512;
const DUMP = process.argv.includes('--dump');

// ---------------------------------------------------------------------------
// PNG: exactly the two shapes the bakes use — 8 bits, RGB or RGBA, no
// interlacing — and RGB out.
// ---------------------------------------------------------------------------

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n += 1) {
    let c = n;
    for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(bytes) {
  let c = 0xffffffff;
  for (const byte of bytes) c = CRC_TABLE[(c ^ byte) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function chunk(type, data) {
  const head = Buffer.alloc(8);
  head.writeUInt32BE(data.length, 0);
  head.write(type, 4, 'ascii');
  const tail = Buffer.alloc(4);
  tail.writeUInt32BE(crc32(Buffer.concat([Buffer.from(type, 'ascii'), data])), 0);
  return Buffer.concat([head, data, tail]);
}

function readPNG(file) {
  const bytes = readFileSync(file);
  let at = 8;
  let width = 0;
  let height = 0;
  let depth = 0;
  let colour = 0;
  let interlace = 0;
  const idat = [];
  while (at < bytes.length) {
    const length = bytes.readUInt32BE(at);
    const type = bytes.toString('ascii', at + 4, at + 8);
    const data = bytes.subarray(at + 8, at + 8 + length);
    if (type === 'IHDR') {
      width = data.readUInt32BE(0);
      height = data.readUInt32BE(4);
      depth = data[8];
      colour = data[9];
      interlace = data[12];
    } else if (type === 'IDAT') {
      idat.push(data);
    } else if (type === 'IEND') {
      break;
    }
    at += length + 12;
  }
  if (depth !== 8 || interlace !== 0 || (colour !== 2 && colour !== 6)) {
    throw new Error(`${file}: depth ${depth}, colour type ${colour}, interlace ${interlace} — not a bake`);
  }
  const bpp = colour === 6 ? 4 : 3;
  const stride = width * bpp;
  const raw = inflateSync(Buffer.concat(idat));
  const pixels = Buffer.alloc(width * height * 4);
  let previous = Buffer.alloc(stride);
  for (let y = 0; y < height; y += 1) {
    const filter = raw[y * (stride + 1)];
    const line = Buffer.from(raw.subarray(y * (stride + 1) + 1, y * (stride + 1) + 1 + stride));
    for (let x = 0; x < stride; x += 1) {
      const a = x >= bpp ? line[x - bpp] : 0;
      const b = previous[x];
      const c = x >= bpp ? previous[x - bpp] : 0;
      switch (filter) {
        case 0:
          break;
        case 1:
          line[x] = (line[x] + a) & 255;
          break;
        case 2:
          line[x] = (line[x] + b) & 255;
          break;
        case 3:
          line[x] = (line[x] + ((a + b) >> 1)) & 255;
          break;
        case 4: {
          const p = a + b - c;
          const pa = Math.abs(p - a);
          const pb = Math.abs(p - b);
          const pc = Math.abs(p - c);
          line[x] = (line[x] + (pa <= pb && pa <= pc ? a : pb <= pc ? b : c)) & 255;
          break;
        }
        default:
          throw new Error(`${file}: filter ${filter}`);
      }
    }
    for (let x = 0; x < width; x += 1) {
      const from = x * bpp;
      const to = (y * width + x) * 4;
      pixels[to] = line[from];
      pixels[to + 1] = line[from + 1];
      pixels[to + 2] = line[from + 2];
      pixels[to + 3] = bpp === 4 ? line[from + 3] : 255;
    }
    previous = line;
  }
  return { width, height, pixels };
}

function writePNG(file, width, height, rgba) {
  const stride = width * 3;
  const raw = Buffer.alloc(height * (stride + 1));
  for (let y = 0; y < height; y += 1) {
    const row = y * (stride + 1);
    raw[row] = 0;
    for (let x = 0; x < width; x += 1) {
      const from = (y * width + x) * 4;
      const to = row + 1 + x * 3;
      raw[to] = rgba[from];
      raw[to + 1] = rgba[from + 1];
      raw[to + 2] = rgba[from + 2];
    }
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8;
  ihdr[9] = 2;
  writeFileSync(
    file,
    Buffer.concat([
      Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
      chunk('IHDR', ihdr),
      chunk('IDAT', deflateSync(raw, { level: 9 })),
      chunk('IEND', Buffer.alloc(0)),
    ]),
  );
}

// ---------------------------------------------------------------------------
// TGA: the masks are 8-bit greyscale, run-length encoded (type 11), stored
// bottom row first. Read as one value per pixel, top row first, so a mask and a
// bake are indexed the same way.
// ---------------------------------------------------------------------------

function readTGA(file) {
  const bytes = readFileSync(file);
  const idLength = bytes[0];
  const colourMap = bytes[1];
  const type = bytes[2];
  const width = bytes.readUInt16LE(12);
  const height = bytes.readUInt16LE(14);
  const depth = bytes[16];
  const descriptor = bytes[17];
  if (colourMap) throw new Error(`${file}: colour-mapped, which no mask is`);
  if (depth !== 8) throw new Error(`${file}: ${depth} bits a pixel, expected grey`);
  let at = 18 + idLength;
  const count = width * height;
  const stored = new Uint8Array(count);
  if (type === 3) {
    stored.set(bytes.subarray(at, at + count));
  } else if (type === 11) {
    let i = 0;
    while (i < count) {
      const packet = bytes[at];
      at += 1;
      const run = (packet & 0x7f) + 1;
      if (packet & 0x80) {
        const value = bytes[at];
        at += 1;
        for (let k = 0; k < run; k += 1) stored[i++] = value;
      } else {
        for (let k = 0; k < run; k += 1) stored[i++] = bytes[at++];
      }
    }
  } else {
    throw new Error(`${file}: TGA type ${type}, expected 3 or 11`);
  }
  const gray = new Uint8Array(count);
  const bottomUp = (descriptor & 0x20) === 0;
  for (let y = 0; y < height; y += 1) {
    const to = (bottomUp ? height - 1 - y : y) * width;
    gray.set(stored.subarray(y * width, (y + 1) * width), to);
  }
  return { width, height, gray };
}

// ---------------------------------------------------------------------------
// The wearable: `LLWearable version 22`, and in it the lines that matter — the
// type, then one `id value` pair per visual parameter.
// ---------------------------------------------------------------------------

function readWearable(file) {
  const text = readFileSync(file, 'utf8');
  const type = /^type\s+(\d+)/m.exec(text);
  const block = /^parameters\s+\d+\r?\n([\s\S]*?)^textures/m.exec(text);
  if (!type || !block) throw new Error(`${file}: not a wearable`);
  const params = new Map();
  for (const line of block[1].split(/\r?\n/)) {
    const pair = /^(\d+)\s+(-?[\d.]+)\s*$/.exec(line);
    if (pair) params.set(Number(pair[1]), Number(pair[2]));
  }
  return { type: Number(type[1]), params };
}

const valueOf = (wearable, id) => {
  if (!wearable.params.has(id)) throw new Error(`wearable ${wearable.type} has no parameter ${id}`);
  return wearable.params.get(id);
};

// The three colour parameters of a layer are its red, green and blue: each one
// ramps from black to its own channel, and the layer's tint is their sum — which
// is why a colour picker's choice lands in them unaltered.
function tintOf(wearable, [red, green, blue]) {
  return [valueOf(wearable, red), valueOf(wearable, green), valueOf(wearable, blue)];
}

// ---------------------------------------------------------------------------
// Cutting a garment to size.
//
// A mask is a field over the body's layout and a parameter is a length along
// it, so a pixel is cloth while the field is on the garment's side of the
// setting. Which side that is differs per mask, because the fields are drawn
// from different ends: the sleeve mask is brightest at the shoulder and darkens
// to the wrist (cloth is the dark side, so a longer sleeve keeps more arm),
// while the shirt-hem and trouser-length masks are brightest where the garment
// always reaches and darken towards the end a longer setting uncovers (cloth is
// the bright side). `flip` records the second kind — the file's own polarity,
// read as 1 − mask — so that one rule cuts every one of them:
//
//     cloth where  setting > field
//
// over a `domain` of 0.05 either side of the cut, which is the soft edge the
// avatar definition asks for. The masks are multiplied together — the viewer's
// `multiply_blend` — so a cuff, a hem and a collar each cut the garment in their
// own place.
// ---------------------------------------------------------------------------

const DOMAIN = 0.05;

// The field's own top end is inclusive: a slider held at its stop has to include
// the last row its field covers, or the waistband would be cut off by the very
// setting that puts it as high as it goes.
const TOP = 1 - 1e-3;

function cut(mask, setting, flip) {
  const field = ((flip ? 255 - mask : mask) / 255) * TOP;
  const cloth = (setting - field) / DOMAIN + 0.5;
  return cloth <= 0 ? 0 : cloth >= 1 ? 1 : cloth;
}

function garmentAlpha(masks) {
  const alpha = new Float32Array(SIZE * SIZE);
  for (let i = 0; i < SIZE * SIZE; i += 1) {
    let cloth = 1;
    for (const { gray, setting, flip } of masks) cloth *= cut(gray[i], setting, flip);
    alpha[i] = cloth;
  }
  return alpha;
}

// ---------------------------------------------------------------------------
// The body's footprint: which pixels of the layout the mesh actually samples.
// Only used to check the masks against the layout — the composite is over the
// whole bake, and a pixel no triangle reaches is invisible either way.
// ---------------------------------------------------------------------------

function footprint(meshFile) {
  const mesh = parseMesh(readFileSync(meshFile));
  const mask = new Uint8Array(SIZE * SIZE);
  const at = (index) => [mesh.uvs[index * 2] * SIZE, (1 - mesh.uvs[index * 2 + 1]) * SIZE];
  for (let face = 0; face < mesh.faceCount; face += 1) {
    const [p, q, r] = [0, 1, 2].map((corner) => at(mesh.faces[face * 3 + corner]));
    const area = (q[0] - p[0]) * (r[1] - p[1]) - (r[0] - p[0]) * (q[1] - p[1]);
    if (Math.abs(area) < 1e-9) continue;
    const left = Math.max(0, Math.floor(Math.min(p[0], q[0], r[0])));
    const right = Math.min(SIZE - 1, Math.ceil(Math.max(p[0], q[0], r[0])));
    const top = Math.max(0, Math.floor(Math.min(p[1], q[1], r[1])));
    const bottom = Math.min(SIZE - 1, Math.ceil(Math.max(p[1], q[1], r[1])));
    for (let y = top; y <= bottom; y += 1) {
      for (let x = left; x <= right; x += 1) {
        const px = x + 0.5;
        const py = y + 0.5;
        const w0 = ((q[0] - p[0]) * (py - p[1]) - (px - p[0]) * (q[1] - p[1])) / area;
        const w1 = ((px - p[0]) * (r[1] - p[1]) - (r[0] - p[0]) * (py - p[1])) / area;
        if (w0 < -1e-6 || w1 < -1e-6 || w0 + w1 > 1 + 1e-6) continue;
        mask[y * SIZE + x] = 255;
      }
    }
  }
  return mask;
}

// ---------------------------------------------------------------------------
// What the garment came out covering, by body part: each vertex is put in the
// part of the joint that moves most of it, and the garment's alpha at its spot
// in the layout is what that part of the body wears. A number rather than an
// opinion — a hem at the ribs or a trouser leg ending at the calf shows up here
// whatever the picture looks like.
// ---------------------------------------------------------------------------

const PART_OF = [
  [/^m(pelvis|spine\d|torso|chest)$/, 'torso'],
  [/^m(collar|shoulder)/, 'shoulder'],
  [/^m(elbow)/, 'upper arm'],
  [/^m(wrist)/, 'forearm'],
  [/^m(hand)/, 'hand'],
  [/^m(hip)/, 'hip'],
  [/^m(knee)/, 'thigh'],
  [/^m(ankle)/, 'shin'],
  [/^m(foot|toe)/, 'foot'],
  [/^m(neck|head|skull|eye|face)/, 'neck and head'],
];

function coverageByPart(meshFile, alpha, masks = []) {
  const mesh = parseMesh(readFileSync(meshFile));
  const expanded = expandJoints(mesh.joints);
  const parts = new Map();
  for (let i = 0; i < mesh.count; i += 1) {
    const influences = decodeWeight(mesh.compressed[i], expanded);
    const joint = influences[0][1] >= influences[1][1] ? influences[0][0] : influences[1][0];
    const part = PART_OF.find(([pattern]) => pattern.test(joint));
    const name = part ? part[1] : joint;
    const x = Math.min(SIZE - 1, Math.max(0, Math.round(mesh.uvs[i * 2] * SIZE - 0.5)));
    const y = Math.min(SIZE - 1, Math.max(0, Math.round((1 - mesh.uvs[i * 2 + 1]) * SIZE - 0.5)));
    const record = parts.get(name) ?? { cloth: 0, vertices: 0, fields: masks.map(() => 0) };
    record.cloth += alpha[y * SIZE + x];
    masks.forEach(({ gray }, index) => {
      record.fields[index] += gray[y * SIZE + x] / 255;
    });
    record.vertices += 1;
    parts.set(name, record);
  }
  const order = ['torso', 'shoulder', 'upper arm', 'forearm', 'hand', 'hip', 'thigh', 'shin', 'foot', 'neck and head'];
  return [...parts.entries()]
    .sort((a, b) => order.indexOf(a[0]) - order.indexOf(b[0]))
    .map(([name, { cloth, vertices, fields }]) => {
      const means = fields.map((sum) => (sum / vertices).toFixed(2)).join(' ');
      return `${name} ${Math.round((cloth / vertices) * 100)}%${masks.length ? ` [${means}]` : ''}`;
    })
    .join(' · ');
}

// Where the garment actually stops on the body, in metres above the ground: the
// hem, the cuff and the waist are heights, and a height says whether a leg is
// bare from the knee down.
function coverageByHeight(meshFile, alpha, masks = []) {
  const mesh = parseMesh(readFileSync(meshFile));
  const bands = new Map();
  for (let i = 0; i < mesh.count; i += 1) {
    const z = mesh.positions[i * 3 + 2];
    const band = Math.floor(z * 10) / 10;
    const x = Math.min(SIZE - 1, Math.max(0, Math.round(mesh.uvs[i * 2] * SIZE - 0.5)));
    const y = Math.min(SIZE - 1, Math.max(0, Math.round((1 - mesh.uvs[i * 2 + 1]) * SIZE - 0.5)));
    const record = bands.get(band) ?? { cloth: 0, vertices: 0, fields: masks.map(() => 0) };
    record.cloth += alpha[y * SIZE + x];
    masks.forEach(({ gray }, index) => {
      record.fields[index] += gray[y * SIZE + x] / 255;
    });
    record.vertices += 1;
    bands.set(band, record);
  }
  return [...bands.entries()]
    .sort((a, b) => b[0] - a[0])
    .map(([band, { cloth, vertices, fields }]) => {
      const means = fields.map((sum) => (sum / vertices).toFixed(2)).join(' ');
      return `${band.toFixed(1)}m ${Math.round((cloth / vertices) * 100)}%${masks.length ? ` [${means}]` : ''}`;
    })
    .join(' · ');
}

// ---------------------------------------------------------------------------
// One garment over one bake.
// ---------------------------------------------------------------------------

function dress({ skin, out, tint, masks, mesh, label }) {
  const bake = readPNG(skin);
  if (bake.width !== SIZE || bake.height !== SIZE) throw new Error(`${skin}: ${bake.width}x${bake.height}, expected ${SIZE}`);
  const alpha = garmentAlpha(masks);
  const pixels = Buffer.from(bake.pixels);
  let touched = 0;
  for (let i = 0; i < SIZE * SIZE; i += 1) {
    const a = alpha[i];
    if (a <= 0) continue;
    if (a > 0.5) touched += 1;
    for (let channel = 0; channel < 3; channel += 1) {
      const cloth = tint[channel] * 255;
      const skin = bake.pixels[i * 4 + channel];
      pixels[i * 4 + channel] = Math.round(skin * (1 - a) + cloth * a);
    }
  }
  writePNG(out, SIZE, SIZE, pixels);

  const covered = footprint(mesh);
  let body = 0;
  let clad = 0;
  for (let i = 0; i < SIZE * SIZE; i += 1) {
    if (!covered[i]) continue;
    body += 1;
    clad += alpha[i];
  }
  console.log(
    `${label}: tint ${tint.map((v) => v.toFixed(2)).join(' ')} · ` +
      `${((touched / (SIZE * SIZE)) * 100).toFixed(1)}% of the layout, ` +
      `${((clad / body) * 100).toFixed(1)}% of the body it is drawn on → ${out}`,
  );
  console.log(`  ${coverageByPart(mesh, alpha, masks)}`);
  console.log(`  height: ${coverageByHeight(mesh, alpha, masks)}`);

  if (DUMP) {
    const check = Buffer.alloc(SIZE * SIZE * 4);
    for (let i = 0; i < SIZE * SIZE; i += 1) {
      check[i * 4] = covered[i];
      check[i * 4 + 1] = Math.round(alpha[i] * 255);
      check[i * 4 + 3] = 255;
    }
    writePNG(`/tmp/dress-${label}.png`, SIZE, SIZE, check);
  }
  return alpha;
}

// ---------------------------------------------------------------------------
// The outfit: the default shirt on the upper body, the default trousers on the
// lower, with the colour and the cuts the library's own wearables carry.
//
// Two of the lengths are worn at another stop. The library's shirt bottom is
// .82 and its trouser length .8, which on these masks put the hem at the navel
// and the cuff at the calf: a band of skin at the waist and bare shins. Worn at
// the shirt's own bottom stop and at .9 of the trouser length the two meet over
// the hip and the cuff sits just above the ankle, with the feet still bare —
// which is what the default outfit looks like on. Everything else — the tint,
// the sleeve, the collar, the waist height — is the wearable's own number.
// ---------------------------------------------------------------------------

const shirt = readWearable(`${ASSETS}/ClothingAssetSet/newshirt.dat`);
const pants = readWearable(`${ASSETS}/ClothingAssetSet/newpants.dat`);

// `flip` on a mask means its field is brightest where the garment stops when the
// setting is small — the hem and the trouser cuff, read against the file.
const mask = (name, setting, flip = false) => ({ ...readTGA(`${DATA}/${name}`), setting, flip });

const WORN = { shirtBottom: 1, pantsLength: 0.9 };

dress({
  label: 'upper',
  mesh: 'public/agent/meshes/avatar_upper_body.llm',
  skin: 'public/agent/textures/avatar_upper.png',
  out: 'public/agent/textures/avatar_upper_dressed.png',
  tint: tintOf(shirt, [803, 804, 805]),
  masks: [
    mask('shirt_sleeve_alpha.tga', valueOf(shirt, 800), true),
    mask('shirt_bottom_alpha.tga', WORN.shirtBottom, true),
    mask('shirt_collar_alpha.tga', valueOf(shirt, 802), true),
    mask('shirt_collar_back_alpha.tga', valueOf(shirt, 781), true),
  ],
});

dress({
  label: 'lower',
  mesh: 'public/agent/meshes/avatar_lower_body.llm',
  skin: 'public/agent/textures/avatar_lower.png',
  out: 'public/agent/textures/avatar_lower_dressed.png',
  tint: tintOf(pants, [806, 807, 808]),
  masks: [
    mask('pants_waist_alpha.tga', valueOf(pants, 814)),
    mask('pants_length_alpha.tga', WORN.pantsLength, true),
  ],
});

if (DUMP) {
  // Each mask on its own, over the body's footprint: red where the mesh samples
  // the layout, green the mask, so the field can be read against the shape it
  // cuts.
  const dump = (meshFile, names) => {
    const covered = footprint(meshFile);
    for (const name of names) {
      const { gray } = readTGA(`${DATA}/${name}`);
      const out = Buffer.alloc(SIZE * SIZE * 4);
      for (let i = 0; i < SIZE * SIZE; i += 1) {
        out[i * 4] = covered[i];
        out[i * 4 + 1] = gray[i];
        out[i * 4 + 3] = 255;
      }
      writePNG(`/tmp/mask-${name.replace('.tga', '')}.png`, SIZE, SIZE, out);
    }
  };
  dump('public/agent/meshes/avatar_upper_body.llm', [
    'shirt_sleeve_alpha.tga',
    'shirt_bottom_alpha.tga',
    'shirt_collar_alpha.tga',
    'shirt_collar_back_alpha.tga',
  ]);
  dump('public/agent/meshes/avatar_lower_body.llm', ['pants_waist_alpha.tga', 'pants_length_alpha.tga']);
}
