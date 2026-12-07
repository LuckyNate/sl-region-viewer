// TIFF, for the material library.
//
// A browser decodes PNG, JPEG and WebP by itself and has no idea what a TIFF is.
// Photographs, scans and asset stores still hand them out — usually LZW
// compressed, eight bits a channel — so the library carries its own reader rather
// than making every texture be converted by hand first.
//
// Baseline TIFF only, which is what a texture from an editor is:
//
//   - 8 bits a sample, strips, one plane (PlanarConfiguration 1)
//   - photometric 1 (black is zero) or 2 (RGB), with 1, 3 or 4 samples
//   - compression 1 (none), 5 (LZW) or 32773 (PackBits)
//   - optional horizontal differencing (Predictor 2), which Adobe writes by
//     default next to LZW
//
// Anything else is refused with the name of what it found, rather than decoded
// into noise. Files of many pages decode as their first page; the library only
// ever wants an image, not a document.

const TYPE_SIZE = { 1: 1, 2: 1, 3: 2, 4: 4, 5: 8, 6: 1, 7: 1, 8: 2, 9: 4, 10: 8, 11: 4, 12: 8 };

const first = (values, fallback) => (Array.isArray(values) && values.length ? values[0] : fallback);

export function decodeTiff(input) {
  const bytes = input instanceof Uint8Array ? input : new Uint8Array(input);
  if (bytes.length < 8) throw new Error('not a TIFF: too short');

  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const order = view.getUint16(0, false);
  if (order !== 0x4949 && order !== 0x4d4d) throw new Error('not a TIFF: no byte-order mark');
  const little = order === 0x4949;
  if (view.getUint16(2, little) !== 42) throw new Error('not a baseline TIFF');

  const ifd = view.getUint32(4, little);
  if (ifd + 2 > bytes.length) throw new Error('TIFF: directory past the end of the file');

  const count = view.getUint16(ifd, little);
  const entries = new Map();
  for (let i = 0; i < count; i++) {
    const at = ifd + 2 + i * 12;
    if (at + 12 > bytes.length) break;
    entries.set(view.getUint16(at, little), {
      type: view.getUint16(at + 2, little),
      count: view.getUint32(at + 4, little),
      at,
    });
  }

  function values(tag) {
    const entry = entries.get(tag);
    if (!entry) return null;
    const size = TYPE_SIZE[entry.type];
    if (!size) return null;
    const total = size * entry.count;
    let base = entry.at + 8;
    if (total > 4) {
      base = view.getUint32(entry.at + 8, little);
      if (base + total > bytes.length) throw new Error(`TIFF: tag ${tag} points past the end`);
    }
    const out = [];
    for (let i = 0; i < entry.count; i++) {
      const at = base + i * size;
      switch (entry.type) {
        case 1:
        case 7:
          out.push(view.getUint8(at));
          break;
        case 6:
          out.push(view.getInt8(at));
          break;
        case 3:
          out.push(view.getUint16(at, little));
          break;
        case 8:
          out.push(view.getInt16(at, little));
          break;
        case 4:
          out.push(view.getUint32(at, little));
          break;
        case 9:
          out.push(view.getInt32(at, little));
          break;
        case 5:
          out.push(view.getUint32(at, little) / (view.getUint32(at + 4, little) || 1));
          break;
        case 10:
          out.push(view.getInt32(at, little) / (view.getInt32(at + 4, little) || 1));
          break;
        case 11:
          out.push(view.getFloat32(at, little));
          break;
        case 12:
          out.push(view.getFloat64(at, little));
          break;
      }
    }
    return out;
  }

  const width = first(values(256), 0);
  const height = first(values(257), 0);
  if (!width || !height) throw new Error('TIFF: no image size');

  const bits = values(258) || [8];
  const samples = first(values(277), 1);
  const compression = first(values(259), 1);
  const photometric = first(values(262), samples >= 3 ? 2 : 1);
  const planar = first(values(284), 1);
  const predictor = first(values(317), 1);
  const rowsPerStrip = Math.max(1, first(values(278), height));
  const extras = values(338) || [];
  const offsets = values(273);
  const counts = values(279);

  if (bits.some((b) => b !== 8)) throw new Error(`TIFF: ${bits.join('/')} bits a sample is not supported`);
  if (planar !== 1) throw new Error('TIFF: separate planes are not supported');
  if (photometric !== 1 && photometric !== 2) {
    throw new Error(`TIFF: photometric ${photometric} is not supported (only grey and RGB)`);
  }
  if (photometric === 2 && samples < 3) throw new Error('TIFF: RGB with fewer than three samples');
  if (samples !== 1 && samples !== 3 && samples !== 4) {
    throw new Error(`TIFF: ${samples} samples a pixel is not supported`);
  }
  if (!offsets || !counts) throw new Error('TIFF: no strips');

  const rgba = new Uint8ClampedArray(width * height * 4);
  const rowBytes = width * samples;
  let stripRows = 0;
  let y = 0;

  for (let s = 0; s < offsets.length && y < height; s++) {
    const rows = Math.min(rowsPerStrip, height - y);
    const expected = rows * rowBytes;
    const data = bytes.subarray(offsets[s], offsets[s] + counts[s]);
    const strip = decompress(data, compression, expected);

    // Horizontal differencing stores each sample as the difference from the one
    // a pixel to its left, so a row is rebuilt left to right.
    if (predictor === 2) {
      for (let r = 0; r < rows; r++) {
        const at = r * rowBytes;
        for (let i = samples; i < rowBytes; i++) strip[at + i] = (strip[at + i] + strip[at + i - samples]) & 0xff;
      }
    } else if (predictor !== 1) {
      throw new Error(`TIFF: predictor ${predictor} is not supported`);
    }

    for (let r = 0; r < rows; r++) {
      for (let x = 0; x < width; x++) {
        const at = r * rowBytes + x * samples;
        const out = ((y + r) * width + x) * 4;
        if (samples === 1) {
          const v = photometric === 0 ? 255 - strip[at] : strip[at];
          rgba[out] = rgba[out + 1] = rgba[out + 2] = v;
          rgba[out + 3] = 255;
        } else {
          rgba[out] = strip[at];
          rgba[out + 1] = strip[at + 1];
          rgba[out + 2] = strip[at + 2];
          // A fourth sample is alpha whether the file labels it or not; some
          // writers leave ExtraSamples out and mean it anyway.
          rgba[out + 3] = samples === 4 ? strip[at + 3] : 255;
          if (samples === 4 && extras.length && extras[0] === 0) rgba[out + 3] = 255;
        }
      }
    }

    y += rows;
    stripRows += rows;
  }

  if (y < height) throw new Error(`TIFF: ${height - y} rows missing`);
  void stripRows;
  return { width, height, data: rgba };
}

function decompress(data, compression, expected) {
  if (compression === 1) {
    if (data.length < expected) throw new Error('TIFF: strip is shorter than its rows');
    return data.subarray(0, expected);
  }
  if (compression === 5) return lzw(data, expected);
  if (compression === 32773) return packBits(data, expected);
  if (compression === 8 || compression === 32946) throw new Error('TIFF: deflate is not supported');
  throw new Error(`TIFF: compression ${compression} is not supported`);
}

// PackBits: a count byte, then either that many literal bytes or one byte
// repeated, depending on the sign.
function packBits(input, expected) {
  const out = new Uint8Array(expected);
  let at = 0;
  let i = 0;
  while (at < expected && i < input.length) {
    const n = input[i++];
    if (n < 128) {
      const run = n + 1;
      for (let k = 0; k < run && at < expected; k++) out[at++] = input[i + k] ?? 0;
      i += run;
    } else if (n > 128) {
      const run = 257 - n;
      const value = input[i++] ?? 0;
      for (let k = 0; k < run && at < expected; k++) out[at++] = value;
    }
  }
  if (at < expected) throw new Error('TIFF: PackBits strip ended early');
  return out;
}

// TIFF's LZW: codes are packed most-significant bit first, 9 to 12 bits, with
// the width growing one code before the table is full (the "early change" that
// makes a TIFF's LZW not quite the GIF kind).
function lzw(input, expected) {
  const out = new Uint8Array(expected);
  let outAt = 0;
  let bit = 0;

  let table = [];
  let next = 258;
  let width = 9;

  const reset = () => {
    table = new Array(4096);
    for (let i = 0; i < 256; i++) table[i] = Uint8Array.of(i);
    next = 258;
    width = 9;
  };
  reset();

  let previous = null;
  const read = () => {
    if (bit + width > input.length * 8) return -1;
    let value = 0;
    for (let i = 0; i < width; i++) {
      const b = input[bit >> 3];
      value = (value << 1) | ((b >> (7 - (bit & 7))) & 1);
      bit++;
    }
    return value;
  };

  for (;;) {
    const code = read();
    if (code < 0 || code === 257) break;
    if (code === 256) {
      reset();
      previous = null;
      continue;
    }

    let entry;
    if (code < next && table[code]) entry = table[code];
    else if (previous) entry = join(previous, previous[0]);
    else throw new Error('TIFF: LZW stream is corrupt');

    const copy = Math.min(entry.length, expected - outAt);
    out.set(copy === entry.length ? entry : entry.subarray(0, copy), outAt);
    outAt += copy;

    if (previous) {
      table[next++] = join(previous, entry[0]);
      if (next + 1 >= 1 << width && width < 12) width++;
    }
    previous = entry;
    if (outAt >= expected) break;
  }

  if (outAt < expected) throw new Error('TIFF: LZW strip ended early');
  return out;
}

function join(bytes, value) {
  const out = new Uint8Array(bytes.length + 1);
  out.set(bytes, 0);
  out[bytes.length] = value;
  return out;
}
