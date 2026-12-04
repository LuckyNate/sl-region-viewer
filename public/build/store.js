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
      // No host: the device copy model.save() already wrote is the region until
      // a host is there to carry it.
      lastRoute = 'device';
      return { route: 'device', count: records.length };
    }
  }

  return {
    load,
    save,
    get route() {
      return lastRoute;
    },
  };
}
