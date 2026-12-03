// ---------------------------------------------------------------------------
// Saving: journal an agent op at most once a second.
//
// The host keeps the journal, so this is deliberately the only place that knows
// the wire shape of an op or when one is due. It reports how the last write went
// and never blocks the frame on it.
// ---------------------------------------------------------------------------

const SAVE_MS = 1000;
const MOVE_EPS = 0.05;
const TURN_EPS = 0.01;

export function createSaver({ agent, saveEl }) {
  let lastSent = { x: NaN, y: NaN, z: NaN, yaw: NaN, fly: null };
  let saving = false;
  let savedAt = 0;

  function agentOp() {
    return {
      type: 'agent.move',
      agent: {
        x: +agent.pos.x.toFixed(3),
        y: +agent.pos.y.toFixed(3),
        z: +agent.pos.z.toFixed(3),
        yaw: +agent.yaw.toFixed(4),
        pitch: +agent.pitch.toFixed(4),
        fly: agent.fly,
      },
    };
  }

  async function save(op) {
    saving = true;
    saveEl.classList.add('writing');
    try {
      const res = await fetch('/api/journal', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(op),
      });
      if (!res.ok) throw new Error(`${res.status}`);
      savedAt = Date.now();
    } catch (err) {
      console.warn('[save] failed', err);
    } finally {
      saving = false;
      saveEl.classList.remove('writing');
    }
  }

  function start(saved) {
    savedAt = saved && saved.savedAt ? saved.savedAt : 0;

    setInterval(() => {
      const a = agent.pos;
      const moved =
        Math.abs(a.x - lastSent.x) > MOVE_EPS ||
        Math.abs(a.y - lastSent.y) > MOVE_EPS ||
        Math.abs(a.z - lastSent.z) > MOVE_EPS ||
        Math.abs(agent.yaw - lastSent.yaw) > TURN_EPS ||
        agent.fly !== lastSent.fly;
      if (!moved || saving) return;
      lastSent = { x: a.x, y: a.y, z: a.z, yaw: agent.yaw, fly: agent.fly };
      save(agentOp());
    }, SAVE_MS);

    // Leaving the page still records where you were, without waiting a second.
    addEventListener('pagehide', () => {
      const blob = new Blob([JSON.stringify(agentOp())], { type: 'application/json' });
      if (navigator.sendBeacon) navigator.sendBeacon('/api/journal', blob);
    });
  }

  return {
    save,
    start,
    get saving() {
      return saving;
    },
    get savedAt() {
      return savedAt;
    },
  };
}
