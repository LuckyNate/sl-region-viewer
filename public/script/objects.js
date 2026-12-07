// ---------------------------------------------------------------------------
// What scripts can address.
//
// A prim is edited by build mode and a .glb prop is placed by a region file;
// neither knows the other exists, and neither should have to. A script asks one
// question instead: what is here, where is it, what is it called. This is that
// table — membership and stable ids, and nothing else.
//
// The split is the repo's usual one: the object owns its state, this owns only
// which ids exist and which cell each one stands in. It keeps no copy of a
// position, because a copy is a second truth waiting to disagree with the mesh.
// ---------------------------------------------------------------------------

// Props are anonymous in their files, so their address is what names them: the
// cell they were placed in, the model they came from, and their place in that
// region's list. That survives a reload, which an incrementing counter does not.
export function propId(cell, model, index) {
  return `${cell.gx}-${cell.gy}:${model}#${index}`;
}

const KINDS = new Set(['prim', 'prop']);

export function createWorldObjects() {
  const records = new Map();
  // One index per cell, rebuilt on removal rather than patched in place: cells
  // are small and a stale index is worse than a Set allocation.
  const cells = new Map();
  const listeners = new Set();

  const cellKey = (cell) => `${cell.gx},${cell.gy}`;

  function notify() {
    for (const fn of listeners) {
      try {
        fn();
      } catch (err) {
        console.warn('[objects] listener failed', err);
      }
    }
  }

  function add(record) {
    if (!record || typeof record.id !== 'string' || !record.id) {
      throw new TypeError('a world object needs a stable id');
    }
    if (records.has(record.id)) throw new Error(`duplicate world object: ${record.id}`);
    if (!KINDS.has(record.kind)) throw new TypeError(`unknown object kind: ${record.kind}`);
    const cell = record.cell || { gx: 0, gy: 0 };
    const entry = {
      ...record,
      cell: { gx: cell.gx, gy: cell.gy },
      position: record.position || { x: 0, y: 0, z: 0 },
      name: record.name || record.id,
    };
    records.set(entry.id, entry);
    const key = cellKey(entry.cell);
    let set = cells.get(key);
    if (!set) {
      set = new Set();
      cells.set(key, set);
    }
    set.add(entry.id);
    notify();
    return entry;
  }

  function get(id) {
    return records.get(id) || null;
  }

  function has(id) {
    return records.has(id);
  }

  function remove(id) {
    const entry = records.get(id);
    if (!entry) return null;
    records.delete(id);
    cells.get(cellKey(entry.cell))?.delete(id);
    notify();
    return entry;
  }

  function all() {
    return [...records.values()];
  }

  function byCell(gx, gy) {
    const set = cells.get(cellKey({ gx, gy }));
    if (!set) return [];
    return [...set].map((id) => records.get(id)).filter(Boolean);
  }

  // Anything drawing itself from this table asks to be told when it changes.
  // Returns the unsubscribe, so a pane that closes stops being called.
  function changed(fn) {
    listeners.add(fn);
    return () => listeners.delete(fn);
  }

  return { add, get, has, remove, all, byCell, changed };
}
