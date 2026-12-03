// ---------------------------------------------------------------------------
// The on-screen controls: the two analogue sticks and the two arrow buttons.
//
// This is the only file that knows a thumb exists. It reads pointers and writes
// deflection numbers; it does not move the avatar, does not know where the
// camera is, and does not decide what a button means. main.js reads the pads
// every frame, and input.js turns the arrows into intents.
//
// Pointer Events, not Touch Events. A phone reports a thumb as a pointer with
// pointerType 'touch', a mouse as 'mouse', and a webview that never delivers
// touch events at all still delivers these — which is exactly the bug that left
// the sticks drawing but dead. Each pad captures its own pointer, so it keeps
// tracking a thumb that slides off the ring, and two thumbs are two pointers.
// ---------------------------------------------------------------------------

export function createSticks({ intent }) {
  // 'up' and 'down' while an arrow button is held; read by the viewer.
  const held = new Set();

  // -------------------------------------------------------------------------
  // One analogue pad. Writes normalised deflection into an object: x right,
  // y forward, both in [-1, 1]. Each pad tracks its own pointer, so both can be
  // held at once and each ignores the other's thumb.
  // -------------------------------------------------------------------------

  function makePad(id, { onTap } = {}) {
    const padEl = document.getElementById(id);
    if (!padEl) return { x: 0, y: 0 };
    const knobEl = padEl.querySelector('.knob');
    const out = { x: 0, y: 0 };
    let activeId = null;
    let activeType = null;

    // A tap is not a drag: down and up in nearly the same place, quickly. The
    // left pad turns that into a press so it can queue running, which means the
    // gesture has to be told apart from a short push of the stick.
    const TAP_MS = 280;
    const TAP_SLOP = 12;
    let tapAt = null;

    const beginTap = (x, y) => {
      tapAt = { x, y, t: performance.now() };
    };

    const endTap = (x, y) => {
      if (!tapAt) return;
      const still = Math.hypot(x - tapAt.x, y - tapAt.y) < TAP_SLOP;
      const quick = performance.now() - tapAt.t < TAP_MS;
      tapAt = null;
      if (still && quick) onTap?.();
    };

    const place = (dx, dy) => {
      if (!knobEl) return;
      const r = padEl.getBoundingClientRect();
      knobEl.style.transform = `translate(calc(-50% + ${dx * r.width * 0.3}px), calc(-50% + ${dy * r.height * 0.3}px))`;
    };

    const apply = (clientX, clientY) => {
      const r = padEl.getBoundingClientRect();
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

    const release = () => {
      activeId = null;
      activeType = null;
      out.x = 0;
      out.y = 0;
      padEl.classList.remove('active');
      place(0, 0);
    };

    padEl.addEventListener('pointerdown', (e) => {
      // A second finger on the same ring is ignored: one thumb, one stick.
      if (activeId !== null) return;
      e.preventDefault();
      activeId = e.pointerId;
      activeType = e.pointerType;
      // Capture so a thumb that slides off the ring keeps steering it.
      try {
        padEl.setPointerCapture(e.pointerId);
      } catch (err) {
        /* a webview without capture still gets the moves over the pad */
      }
      padEl.classList.add('active');
      beginTap(e.clientX, e.clientY);
      apply(e.clientX, e.clientY);
    });

    padEl.addEventListener('pointermove', (e) => {
      if (e.pointerId !== activeId) return;
      e.preventDefault();
      apply(e.clientX, e.clientY);
    });

    const endPointer = (e) => {
      if (e.pointerId !== activeId) return;
      // A cancelled pointer is never a tap.
      if (e.type === 'pointerup') endTap(e.clientX, e.clientY);
      else tapAt = null;
      try {
        padEl.releasePointerCapture(e.pointerId);
      } catch (err) {
        /* already released */
      }
      release();
    };
    padEl.addEventListener('pointerup', endPointer);
    padEl.addEventListener('pointercancel', endPointer);
    padEl.addEventListener('lostpointercapture', endPointer);

    // Old engines with no Pointer Events at all still get a working stick.
    if (!window.PointerEvent) {
      let touchId = null;
      padEl.addEventListener(
        'touchstart',
        (e) => {
          e.preventDefault();
          const t = e.changedTouches[0];
          if (touchId !== null) return;
          touchId = t.identifier;
          padEl.classList.add('active');
          beginTap(t.clientX, t.clientY);
          apply(t.clientX, t.clientY);
        },
        { passive: false }
      );
      padEl.addEventListener(
        'touchmove',
        (e) => {
          if (touchId === null) return;
          e.preventDefault();
          for (const t of e.changedTouches) {
            if (t.identifier === touchId) apply(t.clientX, t.clientY);
          }
        },
        { passive: false }
      );
      const endTouch = (e) => {
        for (const t of e.changedTouches) {
          if (t.identifier !== touchId) continue;
          if (e.type === 'touchend') endTap(t.clientX, t.clientY);
          else tapAt = null;
          touchId = null;
          release();
        }
      };
      padEl.addEventListener('touchend', endTouch);
      padEl.addEventListener('touchcancel', endTouch);
    }

    return out;
  }

  // -------------------------------------------------------------------------
  // The two arrow buttons: jump/rise and crouch/descend. What they mean depends
  // on whether you are flying, which this file does not know, so it reports the
  // press and holds the direction.
  // -------------------------------------------------------------------------

  for (const [id, name] of [
    ['btn-up', 'up'],
    ['btn-down', 'down'],
  ]) {
    const el = document.getElementById(id);
    if (!el) continue;
    el.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      held.add(name);
      intent(name);
    });
    const release = () => held.delete(name);
    el.addEventListener('pointerup', release);
    el.addEventListener('pointercancel', release);
    el.addEventListener('pointerleave', release);
  }

  const move = makePad('pad-move', { onTap: () => intent('run') });
  const look = makePad('pad-look');

  return { move, look, held };
}
