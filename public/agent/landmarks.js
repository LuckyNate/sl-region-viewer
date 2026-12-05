// ---------------------------------------------------------------------------
// The landmarks.
//
// A landmark is a place you go back to: a spot saved from the map that lives in
// the inventory afterwards. It is kept on the device the same way the place you
// were last and your home are, so it survives a reload — and the name of the
// region it stands in is handed in rather than looked up, because the ring is not
// this module's to read.
//
// It never moves the agent: it keeps the point, and main.js asks the simulation
// to go there.
// ---------------------------------------------------------------------------

const KEY = 'rv.landmarks.v1';

// An id is what the inventory files a landmark by: the name is yours to change,
// and a landmark that changes its name should not move to the top of the tree.
const newId = () => `lm-${Math.random().toString(36).slice(2, 9)}`;

function point(agent) {
  return {
    x: +agent.pos.x.toFixed(3),
    y: +agent.pos.y.toFixed(3),
    z: +agent.pos.z.toFixed(3),
    yaw: +agent.yaw.toFixed(4),
    pitch: +agent.pitch.toFixed(4),
    fly: !!agent.fly,
  };
}

function valid(at) {
  return !!at && typeof at.name === 'string' && [at.x, at.y, at.z].every((n) => Number.isFinite(n));
}

export function createLandmarks({ nameFor, storage = globalThis.localStorage } = {}) {
  let list = read();
  let savedAt = 0;
  const watchers = new Set();

  function read() {
    let kept = null;
    try {
      kept = JSON.parse(storage.getItem(KEY) || 'null');
    } catch {
      kept = null;
    }
    const list = Array.isArray(kept) ? kept.filter(valid) : [];
    // A landmark saved before there were ids is given one now, and written back
    // so the folder it is filed in still finds it after a reload.
    let added = false;
    const withIds = list.map((at) => {
      if (typeof at.id === 'string') return at;
      added = true;
      return { ...at, id: newId() };
    });
    if (added) {
      try {
        storage.setItem(KEY, JSON.stringify(withIds));
      } catch {
        // No storage still goes to a landmark this visit; it just gets a new id
        // next time.
      }
    }
    return withIds;
  }

  function write() {
    try {
      storage.setItem(KEY, JSON.stringify(list));
      savedAt = Date.now();
    } catch {
      // An install with no storage still goes to a landmark for this visit; it
      // just loses it the next time instead of keeping it.
    }
    for (const fn of watchers) fn(list);
  }

  // Saved from where you stand, and named for the region and the spot, so two
  // landmarks in one region are still told apart. A second one at the same spot
  // is the same landmark rather than a duplicate, and the newest comes first.
  function add(agent) {
    const at = point(agent);
    const region = nameFor ? nameFor(at) : '';
    const name = `${region} · ${Math.round(at.x)}, ${Math.round(at.y)}`.trim();
    const kept = { ...at, id: newId(), name };
    list = [kept, ...list.filter((l) => l.name !== name)];
    write();
    return kept;
  }

  // Renamed in the inventory, which knows nothing about where the landmark is:
  // the point stays, the name is what changes.
  function rename(at, name) {
    const entry = list.find((l) => l.id === at.id);
    if (!entry) return null;
    entry.name = String(name).trim() || entry.name;
    write();
    return entry;
  }

  // The directory listens rather than polls: a landmark made while the sheet is
  // closed still shows when it opens, and one made while it is open shows at
  // once.
  function watch(fn) {
    watchers.add(fn);
    return () => watchers.delete(fn);
  }

  return {
    add,
    rename,
    watch,
    get list() {
      return list;
    },
    get savedAt() {
      return savedAt;
    },
  };
}
