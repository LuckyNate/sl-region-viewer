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
    return Array.isArray(kept) ? kept.filter(valid) : [];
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
    const kept = { ...at, name };
    list = [kept, ...list.filter((l) => l.name !== name)];
    write();
    return kept;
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
    watch,
    get list() {
      return list;
    },
    get savedAt() {
      return savedAt;
    },
  };
}
