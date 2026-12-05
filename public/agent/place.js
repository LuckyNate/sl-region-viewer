// ---------------------------------------------------------------------------
// Where you arrive.
//
// The host's journal is the region's answer to where you were, and an install
// with no host has no journal to ask. So this keeps the same answer on the
// device: the place you were last, and a home you chose. Which of the two the
// viewer opens at is a preference rather than a fact about the world, so it is
// kept beside them with the same word.
//
// It never moves the agent. It hands main.js a starting point before the first
// frame and takes note of where it is handed on a slow clock afterwards.
// ---------------------------------------------------------------------------

const KEY = 'rv.place.v1';
const NOTE_MS = 1000;
const MOVE_EPS = 0.05;
const TURN_EPS = 0.01;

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

function valid(p) {
  return !!p && [p.x, p.y, p.z].every((n) => Number.isFinite(n));
}

export function createPlace({ storage = globalThis.localStorage } = {}) {
  let savedAt = 0;
  let state = read();

  function read() {
    let at = null;
    try {
      at = JSON.parse(storage.getItem(KEY) || 'null');
    } catch {
      at = null;
    }
    return {
      home: valid(at && at.home) ? at.home : null,
      last: valid(at && at.last) ? at.last : null,
      start: at && at.start === 'home' ? 'home' : 'last',
    };
  }

  function write() {
    try {
      storage.setItem(KEY, JSON.stringify(state));
      savedAt = Date.now();
    } catch {
      // A viewer with no storage still walks; it just opens at the spawn next
      // time instead of where it was left.
    }
  }

  // The point the setting asks for, in the shape the simulation already restores
  // the host's journal in — so where you arrive is one code path, whoever kept
  // the answer.
  function startPoint() {
    const at = state.start === 'home' ? state.home : state.last;
    return at ? { agent: { ...at } } : null;
  }

  function note(agent) {
    state.last = point(agent);
    write();
  }

  // Where you are is written once a second while you move — the journal's own
  // clock — and once more as the page goes, because the last step before closing
  // is the one worth keeping.
  function start(agent) {
    if (!state.last) note(agent);
    let last = state.last;

    setInterval(() => {
      const at = point(agent);
      const moved =
        Math.abs(at.x - last.x) > MOVE_EPS ||
        Math.abs(at.y - last.y) > MOVE_EPS ||
        Math.abs(at.z - last.z) > MOVE_EPS ||
        Math.abs(at.yaw - last.yaw) > TURN_EPS ||
        at.fly !== last.fly;
      if (!moved) return;
      last = at;
      state.last = at;
      write();
    }, NOTE_MS);

    addEventListener('pagehide', () => note(agent));
  }

  function setHome(agent) {
    state.home = point(agent);
    write();
    return state.home;
  }

  function setStart(mode) {
    state.start = mode === 'home' ? 'home' : 'last';
    write();
    return state.start;
  }

  return {
    startPoint,
    start,
    note,
    setHome,
    setStart,
    // Which of the two you arrive at: 'last' or 'home'. Named apart from `start`
    // above, which is the clock this module runs on.
    get startAt() {
      return state.start;
    },
    get home() {
      return state.home;
    },
    get last() {
      return state.last;
    },
    get savedAt() {
      return savedAt;
    },
  };
}
