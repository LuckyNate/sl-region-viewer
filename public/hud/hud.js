// ---------------------------------------------------------------------------
// The readouts.
//
// One chip carries position, bearing, frame rate and save state, so nothing is
// printed twice. This module only formats and writes text; it owns no state of
// its own beyond the timing of its own updates.
// ---------------------------------------------------------------------------

const TEXT_MS = 120;
const TOAST_MS = 1200;
const EDGE_MS = 900;

export function createHud({ metaEl, statsEl, saveEl, edgeEl, toastEl, saver, place }) {
  let hudAt = 0;
  let toastTimer = 0;
  let edgeTimer = 0;

  // A short message about a mode or a press: flying, walking, run queued.
  function toast(text) {
    toastEl.textContent = text;
    toastEl.classList.add('on');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => toastEl.classList.remove('on'), TOAST_MS);
  }

  // A step was stopped by the region edge: say so, briefly.
  function edge() {
    edgeEl.classList.add('on');
    clearTimeout(edgeTimer);
    edgeTimer = setTimeout(() => edgeEl.classList.remove('on'), EDGE_MS);
  }

  function update(now, { agent, fps, rig }) {
    if (now - hudAt <= TEXT_MS) return;
    hudAt = now;
    const p = agent.pos;
    // Where you were is kept twice — in the host's journal and on the device — and
    // the readout is the later of the two, because either one is the viewer
    // remembering where you are.
    const savedAt = Math.max(saver.savedAt || 0, place.savedAt || 0);
    const ago = savedAt ? `${Math.round((Date.now() - savedAt) / 1000)}s ago` : 'not yet';
    const bearing = Math.round((((agent.yaw * 180) / Math.PI) % 360 + 360) % 360);
    metaEl.textContent = `x ${p.x.toFixed(1)} · y ${p.y.toFixed(1)} · z ${p.z.toFixed(1)} · facing ${bearing}°`;
    statsEl.textContent = `${fps} fps · ${agent.fly ? 'fly' : 'walk'}${rig.state.mouselook ? ' · first person' : ''}`;
    saveEl.textContent = saver.saving ? 'saving…' : `saved ${ago}`;
  }

  return { toast, edge, update };
}
