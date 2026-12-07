// ---------------------------------------------------------------------------
// The region's objects file.
//
// A region folder carries `objects.llsd.xml`: one LLSD document per linkset, the
// file a build is backed up to, and the file the ingest work will one day fill
// from a simulator. Until then the viewer is both ends of it — what you build is
// written here, and what is written here is what the region draws next time.
//
// Records in, records out. This file knows nothing about meshes, the editor or
// the network, so the host and the phone can read the same text.
// ---------------------------------------------------------------------------

export const HEADER =
  '<?xml version="1.0" encoding="UTF-8"?>\n' +
  '<!-- Viewer build backups go here, one <llsd> document per linkset. -->\n';

const ESCAPES = { '&': '&amp;', '<': '&lt;', '>': '&gt;' };
const esc = (text) => String(text).replace(/[&<>]/g, (c) => ESCAPES[c]);

// ---------------------------------------------------------------------------
// Writing.
// ---------------------------------------------------------------------------

// Any record field, whatever its shape: a prim's shape block and the scripts
// inside it are as much LLSD as its position, so this walks values rather than
// naming fields, and a field added to the record later needs nothing here.
function value(v) {
  if (v === undefined || v === null) return '<undef/>';
  if (typeof v === 'boolean') return `<boolean>${v ? 1 : 0}</boolean>`;
  if (typeof v === 'number') return Number.isFinite(v) ? `<real>${v}</real>` : '<undef/>';
  if (Array.isArray(v)) return `<array>${v.map(value).join('')}</array>`;
  if (typeof v === 'object') {
    const pairs = Object.keys(v).map((k) => `<key>${esc(k)}</key>${value(v[k])}`);
    return `<map>${pairs.join('')}</map>`;
  }
  return `<string>${esc(v)}</string>`;
}

// The whole region as the file the region folder holds. An empty region is a
// header and nothing else, which is what "this region has no objects" looks like
// on disk.
export function toLlsd(records) {
  const docs = (records || []).map((o) => {
    const linkset = {
      id: o.id,
      name: o.name,
      type: o.type,
      position: [o.pos.x, o.pos.y, o.pos.z],
      // The quaternion as the record keeps it: x, y, z, w.
      rotation: o.quat,
      scale: [o.size.x, o.size.y, o.size.z],
      shape: o.shape,
      color: o.color,
      alpha: o.alpha,
      // What the prim is made of and how it falls: a material, its PBR numbers,
      // and the flag physics reads. They are only written when they say
      // something, so a plain prim's document stays the size it was.
      physical: !!o.physical,
      // Contents belong to the object, the way they do in Second Life.
      contents: o.contents || [],
    };
    if (o.material) linkset.material = o.material;
    if (Number.isFinite(o.roughness)) linkset.roughness = o.roughness;
    if (Number.isFinite(o.metalness)) linkset.metalness = o.metalness;
    return `<llsd>${value(linkset)}</llsd>`;
  });
  return `${HEADER}${docs.length ? docs.join('\n') + '\n' : ''}`;
}

// ---------------------------------------------------------------------------
// Reading.
// ---------------------------------------------------------------------------

// One LLSD document per linkset means the file as a whole is not one XML
// document, so each one is cut out and parsed on its own. A break inside one
// document costs that document, not the region. Comments go first: the header
// says `<llsd>` in prose, and a comment read as a document would swallow the
// first real one.
const DOC = /<llsd\b[^>]*>([\s\S]*?)<\/llsd>/g;
const COMMENT = /<!--[\s\S]*?-->/g;

function readValue(el) {
  if (!el) return null;
  const tag = el.tagName.toLowerCase();
  if (tag === 'map') {
    const out = {};
    const kids = [...el.children];
    for (let i = 0; i < kids.length; i++) {
      if (kids[i].tagName.toLowerCase() !== 'key') continue;
      const next = kids[i + 1];
      if (!next) break;
      out[kids[i].textContent] = readValue(next);
      i++;
    }
    return out;
  }
  if (tag === 'array') return [...el.children].map(readValue);
  if (tag === 'integer' || tag === 'real') {
    const n = Number(el.textContent.trim());
    return Number.isFinite(n) ? n : 0;
  }
  if (tag === 'boolean') {
    const t = el.textContent.trim().toLowerCase();
    return t === '1' || t === 'true';
  }
  if (tag === 'undef') return null;
  return el.textContent;
}

function defaultParse(xml) {
  const doc = new DOMParser().parseFromString(xml, 'application/xml');
  if (doc.querySelector('parsererror')) throw new Error('not XML');
  return readValue(doc.documentElement.firstElementChild);
}

function triples(list) {
  if (!Array.isArray(list) || list.length < 3) return null;
  const n = list.map(Number);
  return n.every(Number.isFinite) ? n : null;
}

// One document as a record the model can restore. A document that is not an
// object — the generator's empty placeholder map, or a field mangled by hand —
// is skipped rather than taken as a reason to lose the rest of the region.
function recordOf(map) {
  if (!map || typeof map !== 'object') return null;
  const pos = triples(map.position);
  const size = triples(map.scale);
  const rot = Array.isArray(map.rotation) ? map.rotation.map(Number) : null;
  if (!pos || !rot || rot.length !== 4 || rot.some((v) => !Number.isFinite(v))) return null;
  return {
    id: typeof map.id === 'string' ? map.id : undefined,
    name: typeof map.name === 'string' ? map.name : undefined,
    type: typeof map.type === 'string' ? map.type : 'box',
    pos: { x: pos[0], y: pos[1], z: pos[2] },
    size: size ? { x: size[0], y: size[1], z: size[2] } : undefined,
    quat: rot,
    shape: map.shape && typeof map.shape === 'object' ? map.shape : {},
    color: typeof map.color === 'string' ? map.color : '#c9d6da',
    alpha: Number.isFinite(map.alpha) ? map.alpha : 1,
    material: typeof map.material === 'string' ? map.material : null,
    roughness: Number.isFinite(map.roughness) ? map.roughness : null,
    metalness: Number.isFinite(map.metalness) ? map.metalness : null,
    physical: map.physical === true,
    contents: Array.isArray(map.contents) ? map.contents.map((item) => ({ ...item })) : [],
  };
}

// The objects a region file holds, in the order it holds them.
export function fromLlsd(text, { parse = defaultParse } = {}) {
  const out = [];
  for (const doc of String(text || '').replace(COMMENT, '').matchAll(DOC)) {
    let map;
    try {
      map = parse(`<llsd>${doc[1]}</llsd>`);
    } catch (err) {
      console.warn('[objects] skipped a document', err.message);
      continue;
    }
    const record = recordOf(map);
    if (record) out.push(record);
  }
  return out;
}
