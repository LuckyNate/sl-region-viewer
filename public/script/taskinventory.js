// ---------------------------------------------------------------------------
// The scripts inside prims.
//
// Task inventory belongs to the object, not to the viewer, so the item list
// lives on the prim record itself and is saved with the region's objects. What
// the asset service keeps is only the source: an item with no asset behind it is
// an item whose source nobody can read, and the editor says so rather than
// showing a blank page.
//
// Every call names the prim it acts on. A script in a child prim is not the
// root's script, and this prototype's records are one prim each, so the object
// id is the whole address.
// ---------------------------------------------------------------------------

import { DEFAULT_SOURCE } from './check.js';

const newId = (prefix) => `${prefix}-${Math.random().toString(36).slice(2, 10)}`;
const DEFAULT_PERMS = { modify: true, copy: true, transfer: true };

export function createTaskInventory({ model, assets }) {
  function prim(objectId) {
    return model.objects.find((o) => o.id === objectId) || null;
  }

  function requestContents(objectId) {
    const p = prim(objectId);
    if (!p) return null;
    if (!Array.isArray(p.contents)) p.contents = [];
    return p.contents;
  }

  function item(objectId, itemId) {
    return requestContents(objectId)?.find((i) => i.itemId === itemId) || null;
  }

  // The prim record is the record: writing it back is what makes a content change
  // survive a reload, the same way moving the prim does.
  function changed() {
    model.save();
  }

  async function createScript(objectId, name = 'New Script') {
    if (!prim(objectId)) throw new Error('that prim is gone');
    const itemId = newId('item');
    const assetId = newId('asset');
    const saved = await assets.uploadAsset({ assetId, source: DEFAULT_SOURCE, revision: 1, target: 'Mono' });

    const entry = {
      itemId,
      assetId,
      name,
      type: 'script',
      running: false,
      revision: saved.revision ?? 1,
      created: Date.now(),
      perms: { ...DEFAULT_PERMS },
    };
    requestContents(objectId).push(entry);
    changed();
    return entry;
  }

  // RezScript: a copy of an inventory item, inside the prim. The source it points
  // at is the same asset, so editing either one edits the script.
  function deployScript(objectId, sourceItem) {
    if (!prim(objectId)) throw new Error('that prim is gone');
    const entry = {
      itemId: newId('item'),
      assetId: sourceItem.assetId,
      name: sourceItem.name,
      type: 'script',
      running: false,
      revision: sourceItem.revision ?? 0,
      created: Date.now(),
      perms: { ...DEFAULT_PERMS },
    };
    requestContents(objectId).push(entry);
    changed();
    return entry;
  }

  function renameItem(objectId, itemId, name) {
    const entry = item(objectId, itemId);
    if (!entry) throw new Error('no such item');
    entry.name = String(name).trim() || entry.name;
    changed();
    return entry;
  }

  function removeItem(objectId, itemId) {
    const list = requestContents(objectId);
    if (!list) return false;
    const at = list.findIndex((i) => i.itemId === itemId);
    if (at < 0) return false;
    list.splice(at, 1);
    changed();
    return true;
  }

  // Moving a script out of a prim is a copy into personal inventory here: the
  // asset is shared, and the item keeps the name the prim knew it by.
  function moveToAgentInventory(objectId, itemId) {
    const entry = item(objectId, itemId);
    if (!entry) return null;
    const moved = { ...entry, itemId: newId('item'), from: objectId };
    removeItem(objectId, itemId);
    return moved;
  }

  function markRunning(objectId, itemId, running) {
    const entry = item(objectId, itemId);
    if (!entry) return null;
    entry.running = !!running;
    entry.runtimeChangedAt = Date.now();
    changed();
    return entry;
  }

  return {
    contentOf: requestContents,
    item,
    createScript,
    deployScript,
    renameItem,
    removeItem,
    moveToAgentInventory,
    markRunning,
    changed,
  };
}
