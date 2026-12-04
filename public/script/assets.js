// ---------------------------------------------------------------------------
// Source in and source out.
//
// In Second Life a script's text is an asset, and the upload goes through a
// capability the region hands out. This viewer has no region, so the host stands
// in for it: GET returns the stored source, PUT takes an upload and answers with
// what the compiler stand-in made of it.
//
// Installed on a phone there is no host at all, so the same calls fall back to
// source kept on the device. Which one answered is reported rather than hidden —
// "saved on this phone" and "saved to the region" are different promises.
// ---------------------------------------------------------------------------

import { check } from './check.js';

const LOCAL_KEY = 'slviewer.script.assets.v1';

export function createAssets({ host = '/api/scripts', now = () => Date.now() } = {}) {
  let lastRoute = 'host';

  function readLocal() {
    try {
      return JSON.parse(globalThis.localStorage?.getItem(LOCAL_KEY) || '{}') || {};
    } catch {
      return {};
    }
  }

  function writeLocal(map) {
    try {
      globalThis.localStorage?.setItem(LOCAL_KEY, JSON.stringify(map));
    } catch (err) {
      console.warn('[script] could not keep the source on this device', err);
    }
  }

  async function fetchAsset(assetId) {
    if (!assetId) return null;
    try {
      const res = await fetch(`${host}/${encodeURIComponent(assetId)}`, {
        headers: { Accept: 'application/json' },
      });
      if (!res.ok) {
        // A host that answers but will not hand the source over: on a phone the
        // copy kept here is the record, because the app ships with no host to
        // read from. Only a source that was never on this device is unreadable.
        const kept = readLocal()[assetId];
        if (kept) {
          lastRoute = 'device';
          return { ...kept, route: 'device' };
        }
        lastRoute = 'host';
        return null;
      }
      lastRoute = 'host';
      return await res.json();
    } catch {
      lastRoute = 'device';
      const hit = readLocal()[assetId];
      return hit ? { ...hit, route: 'device' } : null;
    }
  }

  async function uploadAsset({ assetId, source, revision, target = 'Mono' }) {
    const body = JSON.stringify({ source, revision, target });
    try {
      const res = await fetch(`${host}/${encodeURIComponent(assetId)}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body,
      });
      if (!res.ok) throw new Error(`upload ${res.status}`);
      lastRoute = 'host';
      return { ...(await res.json()), route: 'host' };
    } catch {
      // No host: keep the source and run the same stand-in check here, so the
      // editor behaves the same on a phone with no network.
      lastRoute = 'device';
      const map = readLocal();
      const updatedAt = now();
      map[assetId] = { assetId, source, revision, target, updatedAt };
      writeLocal(map);
      return {
        assetId,
        revision,
        target,
        updatedAt,
        compile: check(source),
        route: 'device',
      };
    }
  }

  // An agent script and a task script are the same asset behind two sets of
  // permissions, so both protocol calls land on fetchAsset/uploadAsset; the item
  // identity is the inventory's business and the asset key is this file's.
  return {
    fetchAsset,
    uploadAsset,
    get route() {
      return lastRoute;
    },
  };
}
