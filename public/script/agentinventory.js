// ---------------------------------------------------------------------------
// The scripts carried in personal inventory.
//
// Small on purpose: this prototype has no agent inventory of its own yet, so a
// script you make here is a list entry and an asset key, kept on the device. The
// shape is the one a real inventory item would have, which is the point — when
// the sim loader arrives the list becomes a folder and nothing above this file
// has to change.
// ---------------------------------------------------------------------------

import { DEFAULT_SOURCE } from './check.js';

const KEY = 'slviewer.script.agent.v1';
const newId = (prefix) => `${prefix}-${Math.random().toString(36).slice(2, 10)}`;

export function createAgentInventory({ assets, storage = globalThis.localStorage }) {
  const watchers = new Set();

  function read() {
    try {
      const list = JSON.parse(storage?.getItem(KEY) || '[]');
      return Array.isArray(list) ? list : [];
    } catch {
      return [];
    }
  }

  function write(list) {
    try {
      storage?.setItem(KEY, JSON.stringify(list));
    } catch (err) {
      console.warn('[script] could not keep personal inventory', err);
    }
    for (const fn of watchers) fn(list);
  }

  // The inventory pane listens rather than polls: a script created, taken out of
  // a prim or renamed shows up by being asked for again.
  function watch(fn) {
    watchers.add(fn);
    return () => watchers.delete(fn);
  }

  function list() {
    return read();
  }

  function item(itemId) {
    return read().find((i) => i.itemId === itemId) || null;
  }

  async function create(name = 'New Script') {
    const itemId = newId('item');
    const assetId = newId('asset');
    const saved = await assets.uploadAsset({ assetId, source: DEFAULT_SOURCE, revision: 1, target: 'Mono' });
    const entry = {
      itemId,
      assetId,
      name,
      type: 'script',
      folder: 'Scripts',
      revision: saved.revision ?? 1,
      created: Date.now(),
    };
    write([entry, ...read()]);
    return entry;
  }

  // A script taken out of a prim arrives with its asset already written.
  function add(sourceItem) {
    const entry = { ...sourceItem, folder: 'Scripts', added: Date.now() };
    write([entry, ...read()]);
    return entry;
  }

  function rename(itemId, name) {
    const list = read();
    const entry = list.find((i) => i.itemId === itemId);
    if (!entry) return null;
    entry.name = String(name).trim() || entry.name;
    write(list);
    return entry;
  }

  function remove(itemId) {
    const list = read();
    const at = list.findIndex((i) => i.itemId === itemId);
    if (at < 0) return false;
    list.splice(at, 1);
    write(list);
    return true;
  }

  return { list, item, create, add, rename, remove, watch };
}
