// ---------------------------------------------------------------------------
// Temporary: an on-screen readout of what the device is actually sending.
//
// A press that works as a tap and not as a hold means the end of the press is
// arriving earlier than the thumb lifts, and nothing in the page can see that
// from here. This panel prints the last few raw events, whether the controls
// still think anything is held, and the agent's own state, so one hold on the
// device says which of those it is.
//
// Delete this file and its two lines in main.js when the arrows are settled.
// ---------------------------------------------------------------------------

const KEEP = 8;

export function createProbe({ input, sim }) {
  const el = document.createElement('div');
  el.id = 'probe';
  el.style.cssText = [
    'position:fixed',
    'left:8px',
    'top:64px',
    'z-index:99',
    'max-width:46vw',
    'padding:5px 7px',
    'border-radius:8px',
    'background:rgba(6,10,14,0.72)',
    'color:#cfe6ee',
    'font:10px/1.35 ui-monospace,SFMono-Regular,Menlo,monospace',
    'white-space:pre',
    'pointer-events:none',
    'letter-spacing:0.02em',
  ].join(';');
  document.body.append(el);

  const log = [];
  const note = (label) => {
    log.push(label);
    if (log.length > KEEP) log.shift();
  };

  for (const type of ['pointerdown', 'pointerup', 'pointercancel', 'touchstart', 'touchend', 'touchcancel']) {
    addEventListener(
      type,
      (e) => {
        const id = e.pointerId ?? e.changedTouches?.[0]?.identifier ?? '';
        note(`${type}:${id}`);
      },
      { capture: true }
    );
  }
  addEventListener('blur', () => note('blur'));
  addEventListener('contextmenu', () => note('contextmenu'), { capture: true });

  let at = 0;

  function update(now) {
    if (now - at < 120) return;
    at = now;
    const held = input.held ? [...input.held].join(',') : '';
    el.textContent = [
      log.join('\n') || 'no events yet',
      `held ${held || '-'}`,
      `fly ${sim.agent.fly ? 1 : 0}  crouch ${sim.agent.crouch ? 1 : 0}`,
      `z ${sim.agent.pos.z.toFixed(1)}`,
    ].join('\n');
  }

  return { update };
}
