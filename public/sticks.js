// ---------------------------------------------------------------------------
// The on-screen controls: the two analogue sticks and the two arrow buttons.
//
// This is the only file that knows a thumb exists. It reads presses and writes
// deflection numbers; it does not move the avatar, does not know where the
// camera is, and does not decide what a button means. main.js reads the pads
// every frame, and input.js turns the arrows into intents.
//
// The presses are hit-tested here, at the window, against the rectangles of the
// controls rather than listened for on the controls themselves. Two rounds of
// "the sticks are there but dead" on a device whose events would not reach the
// elements is enough: if a press arrives at the page at all, and it lands inside
// a stick or a button, this drives it. Both event families are accepted — a
// webview may deliver pointers, or only touches — and whichever one turns up
// first owns the session, so nothing is handled twice.
// ---------------------------------------------------------------------------

export function createSticks({ intent }) {
  // 'up' and 'down' while an arrow button is held; read by the viewer.
  const held = new Set();

  const zones = [];
  // Which control each finger is holding, by 'p<pointerId>' or 't<touchId>'.
  const grabs = new Map();
  // 'pointer' or 'touch' once something has actually been pressed.
  let mode = null;

  const zoneAt = (x, y) => zones.find((z) => z.hit(x, y)) || null;

  const grab = (key, x, y) => {
    if (grabs.has(key)) return false;
    const zone = zoneAt(x, y);
    if (!zone) return false;
    grabs.set(key, zone);
    zone.start(x, y);
    return true;
  };

  const drag = (key, x, y) => {
    const zone = grabs.get(key);
    if (zone) zone.move(x, y);
  };

  const drop = (key, x, y, cancelled) => {
    const zone = grabs.get(key);
    if (!zone) return;
    grabs.delete(key);
    zone.end(x, y, cancelled);
  };

  const inRect = (el, x, y) => {
    const r = el.getBoundingClientRect();
    return r.width > 0 && x >= r.left && x <= r.right && y >= r.top && y <= r.bottom;
  };

  // -------------------------------------------------------------------------
  // One analogue pad. Writes normalised deflection into an object: x right,
  // y forward, both in [-1, 1]. Each pad tracks its own finger, so both can be
  // held at once and each ignores the other's thumb.
  // -------------------------------------------------------------------------

  function padZone(id, { onTap } = {}) {
    const el = document.getElementById(id);
    const out = { x: 0, y: 0 };
    if (!el) return out;
    const knobEl = el.querySelector('.knob');

    // A tap is not a drag: down and up in nearly the same place, quickly. The
    // left pad turns that into a press so it can queue running, which means the
    // gesture has to be told apart from a short push of the stick.
    const TAP_MS = 280;
    const TAP_SLOP = 12;
    let tapAt = null;

    const place = (dx, dy) => {
      if (!knobEl) return;
      const r = el.getBoundingClientRect();
      knobEl.style.transform = `translate(calc(-50% + ${dx * r.width * 0.3}px), calc(-50% + ${dy * r.height * 0.3}px))`;
    };

    const apply = (clientX, clientY) => {
      const r = el.getBoundingClientRect();
      if (!r.width) return;
      let dx = (clientX - (r.left + r.width / 2)) / (r.width / 2);
      let dy = (clientY - (r.top + r.height / 2)) / (r.height / 2);
      const len = Math.hypot(dx, dy);
      if (len > 1) {
        dx /= len;
        dy /= len;
      }
      out.x = dx;
      out.y = -dy;
      place(dx, dy);
    };

    zones.push({
      hit: (x, y) => inRect(el, x, y),
      start(x, y) {
        el.classList.add('active');
        tapAt = { x, y, t: performance.now() };
        apply(x, y);
      },
      move(x, y) {
        apply(x, y);
      },
      end(x, y, cancelled) {
        if (!cancelled && tapAt) {
          const still = Math.hypot(x - tapAt.x, y - tapAt.y) < TAP_SLOP;
          const quick = performance.now() - tapAt.t < TAP_MS;
          if (still && quick) onTap?.();
        }
        tapAt = null;
        out.x = 0;
        out.y = 0;
        el.classList.remove('active');
        place(0, 0);
      },
    });

    return out;
  }

  // -------------------------------------------------------------------------
  // The two arrow buttons: jump/rise and crouch/descend. What they mean depends
  // on whether you are flying, which this file does not know, so it reports the
  // press and holds the direction.
  // -------------------------------------------------------------------------

  function buttonZone(id, name) {
    const el = document.getElementById(id);
    if (!el) return;
    zones.push({
      hit: (x, y) => inRect(el, x, y),
      start() {
        el.classList.add('pressed');
        held.add(name);
        intent(name);
      },
      move() {},
      end() {
        el.classList.remove('pressed');
        held.delete(name);
      },
    });
  }

  const move = padZone('pad-move', { onTap: () => intent('run') });
  const look = padZone('pad-look');
  buttonZone('btn-up', 'up');
  buttonZone('btn-down', 'down');

  // -------------------------------------------------------------------------
  // The dispatcher. Capture phase, so it sees the press before anything above
  // it can swallow it, and it never cares which element the press landed on.
  // -------------------------------------------------------------------------

  addEventListener(
    'pointerdown',
    (e) => {
      if (mode === 'touch') return;
      mode = 'pointer';
      if (grab('p' + e.pointerId, e.clientX, e.clientY)) e.preventDefault();
    },
    { capture: true }
  );

  addEventListener(
    'pointermove',
    (e) => {
      if (mode !== 'pointer') return;
      drag('p' + e.pointerId, e.clientX, e.clientY);
    },
    { capture: true }
  );

  const dropPointer = (e) => {
    if (mode !== 'pointer') return;
    drop('p' + e.pointerId, e.clientX, e.clientY, e.type !== 'pointerup');
  };
  addEventListener('pointerup', dropPointer, { capture: true });
  addEventListener('pointercancel', dropPointer, { capture: true });

  addEventListener(
    'touchstart',
    (e) => {
      if (mode === 'pointer') return;
      mode = 'touch';
      for (const t of e.changedTouches) {
        if (grab('t' + t.identifier, t.clientX, t.clientY)) e.preventDefault();
      }
    },
    { capture: true, passive: false }
  );

  addEventListener(
    'touchmove',
    (e) => {
      if (mode !== 'touch') return;
      for (const t of e.changedTouches) {
        if (!grabs.has('t' + t.identifier)) continue;
        e.preventDefault();
        drag('t' + t.identifier, t.clientX, t.clientY);
      }
    },
    { capture: true, passive: false }
  );

  const dropTouch = (e) => {
    if (mode !== 'touch') return;
    for (const t of e.changedTouches) {
      drop('t' + t.identifier, t.clientX, t.clientY, e.type !== 'touchend');
    }
  };
  addEventListener('touchend', dropTouch, { capture: true });
  addEventListener('touchcancel', dropTouch, { capture: true });

  return { move, look, held };
}
