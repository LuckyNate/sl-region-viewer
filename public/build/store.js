// ---------------------------------------------------------------------------
// Where a region's objects live.
//
// In a full viewer the simulator owns a region's contents and a capability hands
// them over. This viewer has no simulator, so the host keeps them in the region
// folder — the same `objects.llsd.xml` a build is backed up to — and answers a
// GET with it and takes a PUT of it.
//
// Installed on a phone there is no host at all, where the copy the model keeps on
// the device is the record. Which of the two answered is reported rather than
// hidden, because "in the region" and "on this phone" are different promises.
// ---------------------------------------------------------------------------

import { fromLlsd, toLlsd } from './llsd.js';

// The key the builder's model keeps its device copy under, and the shape it
// writes: this file seeds that copy, so it has to speak it.
const STORAGE_KEY = 'slviewer.build.objects.v1';

// How often the region's file is checked against what has been built.
const WATCH_MS = 700;

export function createObjectStore({ host = '/api/objects' } = {}) {
  let lastRoute = 'device';

  // The region's objects, or null when there is no host to ask. An empty region
  // answers with an empty list, which is not the same thing as no answer at all.
  async function load() {
    try {
      const res = await fetch(host, { headers: { Accept: 'application/xml' } });
      if (!res.ok) throw new Error(`${res.status}`);
      lastRoute = 'host';
      return fromLlsd(await res.text());
    } catch {
      lastRoute = 'device';
      return null;
    }
  }

  // Put the region's objects where the model will find them on the way up: the
  // device copy is what an install with no host has instead of a region file.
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

  // Write the whole region back. `keepalive` is for the last look at the page,
  // where a request that outlives it is the only one that lands.
  async function save(records, { keepalive = false } = {}) {
    const body = toLlsd(records);
    try {
      const res = await fetch(host, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/xml' },
        body,
        keepalive,
      });
      if (!res.ok) throw new Error(`upload ${res.status}`);
      lastRoute = 'host';
      return { route: 'host', count: records.length };
    } catch {
      // No host: the device copy the builder already writes is the region until
      // a host is there to carry it.
      lastRoute = 'device';
      return { route: 'device', count: records.length };
    }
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
