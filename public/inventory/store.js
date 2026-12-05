// ---------------------------------------------------------------------------
// The inventory's shape: its folders, and where each thing sits.
//
// An inventory is a tree in a viewer — folders with things in them, and things
// you drag from one to another — so the shape is kept here rather than in the
// pane that draws it or in the modules that own the things: a script belongs to
// script/agentinventory.js, a landmark to agent/landmarks.js, and neither of them
// has any business knowing which folder it is filed in.
//
// So this is only the filing. A folder is a name and a parent, and an item is a
// key ("script:item-3f2a") and the folder it sits in; the key is enough to point
// at something, and a key with no folder is at the top. Root is the empty string,
// the way a path with no directory is a name on its own.
//
// Folders are kept apart from what they hold on purpose: a folder that still has
// things in it when it is deleted moves them up to its parent rather than
// taking them with it, so no press here can lose a script.
// ---------------------------------------------------------------------------

const KEY = 'rv.inventory.v1';
const ROOT = '';

const newId = () => `fold-${Math.random().toString(36).slice(2, 9)}`;

function empty() {
  return { folders: [], items: {}, open: {} };
}

export function createInventoryTree({ storage = globalThis.localStorage } = {}) {
  let state = read();
  const watchers = new Set();

  function read() {
    let kept = null;
    try {
      kept = JSON.parse(storage?.getItem(KEY) || 'null');
    } catch {
      kept = null;
    }
    if (!kept || !Array.isArray(kept.folders) || !kept.items || typeof kept.items !== 'object') return empty();
    const folders = kept.folders.filter(
      (f) => f && typeof f.id === 'string' && typeof f.name === 'string' && typeof f.parent === 'string'
    );
    const ids = new Set(folders.map((f) => f.id));
    // A folder whose parent is gone is a folder at the top, not a folder nobody
    // can reach: the tree is the only thing that keeps these honest. A folder
    // whose parents run in a circle is worse than that — neither of them is
    // reachable from the top — so the one being walked is put back at the top.
    const byId = new Map(folders.map((f) => [f.id, f]));
    for (const f of folders) if (f.parent && !ids.has(f.parent)) f.parent = ROOT;
    for (const f of folders) {
      const seen = new Set([f.id]);
      let at = byId.get(f.parent);
      while (at) {
        if (seen.has(at.id)) {
          f.parent = ROOT;
          break;
        }
        seen.add(at.id);
        at = byId.get(at.parent);
      }
    }
    return { folders, items: { ...kept.items }, open: { ...(kept.open || {}) } };
  }

  function write() {
    try {
      storage?.setItem(KEY, JSON.stringify(state));
    } catch (err) {
      console.warn('[inventory] could not keep the folders', err);
    }
    for (const fn of watchers) fn();
  }

  // The pane learns about a change rather than polling for one: there are a few
  // dozen rows and they change when something is filed, not when the world does.
  function watch(fn) {
    watchers.add(fn);
    return () => watchers.delete(fn);
  }

  const folder = (id) => state.folders.find((f) => f.id === id) || null;
  const folders = () => state.folders;

  function createFolder(name = 'New Folder', parent = ROOT) {
    const into = parent && folder(parent) ? parent : ROOT;
    const made = { id: newId(), name: String(name).trim() || 'New Folder', parent: into };
    state.folders.push(made);
    state.open[into] = true;
    write();
    return made;
  }

  function renameFolder(id, name) {
    const f = folder(id);
    if (!f) return null;
    f.name = String(name).trim() || f.name;
    write();
    return f;
  }

  // Everything above a folder, itself included: what a move must not land inside.
  function line(id) {
    const chain = new Set();
    let at = folder(id);
    while (at && !chain.has(at.id)) {
      chain.add(at.id);
      at = folder(at.parent);
    }
    return chain;
  }

  function moveFolder(id, parent) {
    const f = folder(id);
    if (!f) return false;
    const into = parent && folder(parent) ? parent : ROOT;
    if (into === f.parent) return false;
    // Nothing is moved into itself, or into anything that is inside it: the line
    // up from where it is going must not pass through the folder being moved.
    if (line(into).has(id)) return false;
    f.parent = into;
    state.open[into] = true;
    write();
    return true;
  }

  function removeFolder(id) {
    const f = folder(id);
    if (!f) return false;
    const up = f.parent;
    for (const child of state.folders) if (child.parent === id) child.parent = up;
    for (const [item, place] of Object.entries(state.items)) {
      if (place === id) state.items[item] = up;
      else if (place === ROOT) delete state.items[item];
    }
    delete state.open[id];
    state.folders = state.folders.filter((other) => other.id !== id);
    write();
    return true;
  }

  function isOpen(id) {
    return state.open[id] !== false;
  }

  function setOpen(id, open) {
    state.open[id] = !!open;
    write();
  }

  function toggleOpen(id) {
    setOpen(id, !isOpen(id));
  }

  function place(itemKey, folderId) {
    const into = folderId && folder(folderId) ? folderId : ROOT;
    if (into === ROOT) delete state.items[itemKey];
    else state.items[itemKey] = into;
    if (into) state.open[into] = true;
    write();
  }

  function placeOf(itemKey) {
    return state.items[itemKey] || ROOT;
  }

  // An item that is gone leaves no key behind: a script deleted in the editor
  // should not come back as a folder with an empty row in it.
  function forget(itemKey) {
    if (!(itemKey in state.items)) return;
    delete state.items[itemKey];
    write();
  }

  return {
    folder,
    folders,
    createFolder,
    renameFolder,
    moveFolder,
    removeFolder,
    isOpen,
    setOpen,
    toggleOpen,
    place,
    placeOf,
    forget,
    watch,
  };
}
