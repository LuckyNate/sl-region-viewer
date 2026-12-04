// ---------------------------------------------------------------------------
// Where the regions' objects live.
//
// In a full viewer the simulator owns a region's contents and a capability hands
// them over. This viewer has no simulator, so the host keeps them in the region
// folders — the same `objects.llsd.xml` a build is backed up to — answering a GET
// with every region's contents at once and taking a PUT for one region at a time.
// A prim belongs to the region it stands in, so the ring has nine files, and what
// is built in a neighbour is written next door rather than into the parent.
//
// Installed on a phone there is no host at all, where the copy the model keeps on
// the device is the record. Which of the two answered is reported rather than
// hidden, because "in the region" and "on this phone" are different promises.
// ---------------------------------------------------------------------------

import { fromLlsd, toLlsd } from './llsd.js';
// The regions the ring is made of, so the store knows which files there are
// without every caller having to say.
import { RING } from '../world/world.js';

// The key the builder's model keeps its device copy under, and the shape it
// writes: this file seeds that copy, so it has to speak it.
const STORAGE_KEY = 'slviewer.build.objects.v1';

// How often the region's files are checked against what has been built.
const WATCH_MS = 700;

export function createObjectStore({
  host = '/api/objects',
  root = '/regions',
  cells = RING,
  size = 256,
} = {}) {
  let lastRoute = 'device';

  // Which region a prim is in follows from where it stands, which is the same
  // rule the model uses to decide what to draw.
  const cellOf = (pos) => `${Math.floor(pos.x / size)}-${Math.floor(pos.y / size)}`;

  // The region files there are to write, and the text last written to each, so a
  // region is only touched when what stands in it has changed.
  const known = new Set(cells.map(([gx, gy]) => `${gx}-${gy}`));
  const written = new Map();

  // Every region's objects, or the empty list when there is no host to ask. The
  // host names the regions it read, so one that has been emptied is still known
  // to exist and gets its file written back empty.
  async function load() {
    try {
      const res = await fetch(host, { headers: { Accept: 'application/xml' } });
      if (!res.ok) throw new Error(`${res.status}`);
      lastRoute = 'host';
      for (const name of (res.headers.get('X-Region-Cells') || '').split(',')) {
        if (name.trim()) known.add(name.trim());
      }
      return fromLlsd(await res.text());
    } catch {
      // No host: the region files carried with the app are all there is, which on
      // an install is the empty ring the build ships.
      lastRoute = 'device';
      const texts = await Promise.all(
        cells.map(([gx, gy]) =>
          fetch(`${root}/${gx}-${gy}/objects.llsd.xml`)
            .then((r) => (r.ok ? r.text() : ''))
            .catch(() => '')
        )
      );
      return fromLlsd(texts.join('\n'));
    }
  }

  // Put the regions' objects where the model will find them on the way up: the
  // device copy is what an install with no host has instead of region files.
  function seed(records) {
    if (!Array.isArray(records) || !records.length) return false;
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify({ v: 2, nextName: 1, objects: records }));
      return true;
    } catch (err) {
      console.warn('[objects] could not seed the device copy', err);
      return false;
    }
  }

  // Write what has been built back, one file per region. `keepalive` is for the
  // last look at the page, where a request that outlives it is the only one that
  // lands.
  async function save(records, { keepalive = false } = {}) {
    const byCell = new Map();
    for (const record of records || []) {
      const name = cellOf(record.pos || { x: 0, y: 0 });
      if (!byCell.has(name)) byCell.set(name, []);
      byCell.get(name).push(record);
    }
    // A region that held objects and now holds none still gets its file, so
    // walking into it finds the place you emptied rather than the one you left.
    for (const name of known) if (!byCell.has(name)) byCell.set(name, []);

    let wrote = 0;
    const puts = [];
    for (const [name, list] of byCell) {
      const body = toLlsd(list);
      if (written.get(name) === body) continue;
      written.set(name, body);
      puts.push(
        fetch(`${host}?cell=${name}`, {
          method: 'PUT',
          headers: { 'Content-Type': 'application/xml' },
          body,
          keepalive,
        })
          .then((res) => {
            if (!res.ok) throw new Error(`upload ${res.status}`);
            wrote++;
          })
          .catch(() => {
            // No host: the next change tries again, and the device copy the
            // builder already writes is the region meanwhile.
            written.delete(name);
          })
      );
    }
    await Promise.all(puts);

    if (puts.length) lastRoute = wrote ? 'host' : 'device';
    return { route: lastRoute, count: (records || []).length, regions: byCell.size, wrote };
  }

  // What has been built, put where it outlives the browser. The builder writes
  // its device copy on every change; this notices the change a moment later
  // rather than being told about it, so no edit path can forget to call it.
  function watch(read, every = WATCH_MS) {
    let last = JSON.stringify(read());
    return setInterval(() => {
      const now = JSON.stringify(read());
      if (now === last) return;
      last = now;
      save(JSON.parse(now));
    }, every);
  }

  return {
    load,
    seed,
    save,
    watch,
    get route() {
      return lastRoute;
    },
  };
}
