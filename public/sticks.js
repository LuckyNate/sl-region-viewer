// ---------------------------------------------------------------------------
// The on-screen controls: the two analogue sticks and the two arrow buttons.
//
// This is the only file that knows a thumb exists. It reads presses and writes
// deflection numbers; it does not move the avatar, does not know where the
// camera is, and does not decide what a button means. main.js reads the pads
// every frame, and input.js turns the arrows into intents.
//
// Presses are hit-tested here at the window, against the rectangles of the
// controls, not listened for on the controls themselves: a press that lands
// inside a stick or a button works no matter which element receives it.
//
// Both event families are accepted, separately for the beginning and the rest
// of a press. Touch events and pointer events describe the same finger, and a
// webview may send one family for the press and another while it moves, or only
// one of them at all — that is a stick that lights up and never moves. So a
// finger is tracked by every name the page gives it, and the stick follows
// whichever name moves.
// ---------------------------------------------------------------------------

export function createSticks({ intent }) {
  // 'up' and 'down' while an arrow button is held; read by the viewer.
  const held = new Set();

  // Each control. `grab` is the finger holding it: every name that finger has
  // shown up under, plus where and when it landed.
  const zones = [];

  const zoneAt = (x, y) => zones.find((z) => z.hit(x, y)) || null;
  const zoneOf = (key) => zones.find((z) => z.grab && z.grab.keys.has(key)) || null;

  const family = (key) => key[0]; // 'p' for pointer, 't' for touch

  // Which fingers are still down, per family, as far as the page has said. A
  // press ends when the last name holding it ends, not when the first one does:
  // one thumb is reported twice (a pointer and a touch), so the end of one name
  // is not the end of the finger. This is what lets a long hold survive the
  // browser taking the pointer away mid-drag, which on Android happens on the
  // first few pixels of any swipe — the touch is still down and keeps talking.
  const livePointers = new Set();
  const liveTouches = new Set();
  const live = (key) => (family(key) === 't' ? liveTouches : livePointers).has(key.slice(1));

  // Drop from a press every name whose finger is gone, so the only names left
  // holding a control are ones still on the glass.
  const prune = (grab) => {
    for (const k of [...grab.keys]) if (!live(k)) grab.keys.delete(k);
    return grab.keys.size;
  };

  // One finger can be reported by both families a few milliseconds apart. That
  // is one press arriving twice, not two presses: without this the buttons fire
  // their intent twice, and a toggle (crouch, run) undoes itself before you see
  // it — a button that looks dead while the press clearly arrived.
  const DOUBLE_MS = 200;
  const DOUBLE_SLOP = 30;

  // A press that has lost one of its names waits this long for the other name's
  // end to arrive. Two reports of one finger's lift come milliseconds apart in
  // the same tick; anything this late is an end that was swallowed, and a stick
  // held by a finger that is no longer there has to be let go of.
  const SECOND_CHANCE_MS = 250;
  const secondChance = new WeakMap();

  const endZone = (zone, x, y, cancelled) => {
    clearTimeout(secondChance.get(zone));
    secondChance.delete(zone);
    const ended = zone.grab;
    zone.grab = null;
    zone.end(x, y, cancelled, ended);
  };

  const grab = (zone, key, x, y) => {
    if (zone.grab) {
      const fresh = performance.now() - zone.grab.t < DOUBLE_MS;
      const near = Math.hypot(x - zone.grab.x, y - zone.grab.y) < DOUBLE_SLOP;
      // Another name on the same press: the other family reporting one finger,
      // or this family reporting it again — both arrive within a moment, in the
      // same place. Anything older, or somewhere else, is a press whose end
      // never arrived, and this press takes the control over. Freshness is the
      // test rather than which family it came from, because a leftover grab is
      // what folds the next tap into a press that started long ago — and a tap
      // measured against an old start is not a tap at all.
      if (fresh && near) {
        zone.grab.keys.add(key);
        return;
      }
      endZone(zone, zone.grab.x, zone.grab.y, true);
    }
    zone.grab = { keys: new Set([key]), x, y, t: performance.now() };
    zone.start(x, y);
  };

  const follow = (key, x, y) => {
    // Movement may arrive under a different name than the press did, so a move
    // with no name of its own still drives whichever control is held under it.
    const zone = zoneOf(key) || zoneAt(x, y);
    if (!zone) return;
    if (!zone.grab) {
      // A finger moving over a pad that is not holding a press: the press was
      // lost, not lifted, because a move only ever arrives while the finger is
      // down. Take the pad back where the thumb is now instead of waiting for a
      // new press, so a drag carries on through whatever threw the old press
      // away. Pads only: a button taken over this way would fire its intent
      // again from a finger that is only passing over it.
      if (!zone.pad) return;
      zone.grab = { keys: new Set([key]), x, y, t: performance.now() };
      zone.resume(x, y);
      return;
    }
    zone.grab.keys.add(key);
    zone.move(x, y);
  };

  const armSecondChance = (zone, grab) => {
    clearTimeout(secondChance.get(zone));
    secondChance.set(
      zone,
      setTimeout(() => {
        if (zone.grab !== grab) return;
        endZone(zone, grab.x, grab.y, true);
      }, SECOND_CHANCE_MS)
    );
  };

  const release = (key, x, y, cancelled) => {
    const zone = zoneOf(key) || zoneAt(x, y);
    if (!zone || !zone.grab) return;
    const grab = zone.grab;
    // One name for this finger has ended. The finger has not, if another name
    // for it is still live — a pointer going away while the touch keeps coming
    // is the normal state of affairs on a phone mid-drag. Letting the control go
    // here is what makes a hold behave like a tap.
    grab.keys.delete(key);
    if (prune(grab) > 0) {
      armSecondChance(zone, grab);
      return;
    }
    endZone(zone, x, y, cancelled);
  };

  const reset = () => {
    for (const zone of zones) {
      if (zone.grab) endZone(zone, zone.grab.x, zone.grab.y, true);
    }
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

  // A tap is not a drag: down and up in nearly the same place, quickly. The left
  // pad turns that into a press so it can queue running, and the arrows turn it
  // into a step so a press that the system cuts short still moves you. Generous,
  // because a webview under load delivers press and release far apart in
  // wall-clock time even when the thumb was quick: the gesture is judged from
  // when the events arrive, not from how it felt.
  const TAP_MS = 380;
  const TAP_SLOP = 12;

  function padZone(id, { onTap } = {}) {
    const el = document.getElementById(id);

    // A deflection is not cleared the instant the thumb lifts. The viewer reads
    // the stick once per frame, and on a slow frame (a phone webview can sit at
    // 5 fps) a push that begins and ends between two frames would never be seen
    // at all — which is a stick that does nothing while the buttons, whose
    // presses are queued, still work. So the release leaves one reading behind,
    // and the next frame consumes it. One frame's worth, never more: no tail to
    // slide you on after you have let go.
    const state = { x: 0, y: 0, held: false, pendingX: false, pendingY: false };
    const out = {
      get x() {
        if (state.held) return state.x;
        if (!state.pendingX) return 0;
        state.pendingX = false;
        return state.x;
      },
      get y() {
        if (state.held) return state.y;
        if (!state.pendingY) return 0;
        state.pendingY = false;
        return state.y;
      },
    };

    if (!el) return out;
    const knobEl = el.querySelector('.knob');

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
      state.x = dx;
      state.y = -dy;
      place(dx, dy);
    };

    zones.push({
      hit: (x, y) => inRect(el, x, y),
      grab: null,
      pad: true,
      start(x, y) {
        el.classList.add('active');
        state.held = true;
        state.pendingX = false;
        state.pendingY = false;
        apply(x, y);
      },
      move(x, y) {
        apply(x, y);
      },
      resume(x, y) {
        el.classList.add('active');
        state.held = true;
        state.pendingX = false;
        state.pendingY = false;
        apply(x, y);
      },
      end(x, y, cancelled, ended) {
        if (!cancelled && ended) {
          const still = Math.hypot(x - ended.x, y - ended.y) < TAP_SLOP;
          const quick = performance.now() - ended.t < TAP_MS;
          if (still && quick) onTap?.();
        }
        // Leave the last deflection for the next frame to read; the knob still
        // snaps back immediately, because the knob is about the thumb, not the
        // avatar.
        state.held = false;
        state.pendingX = true;
        state.pendingY = true;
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
      grab: null,
      start() {
        el.classList.add('pressed');
        held.add(name);
        intent(name);
      },
      move() {},
      end(x, y, cancelled, ended) {
        el.classList.remove('pressed');
        held.delete(name);
        if (!ended) return;
        const still = Math.hypot((x ?? ended.x) - ended.x, (y ?? ended.y) - ended.y) < TAP_SLOP;
        const quick = performance.now() - ended.t < TAP_MS;
        // A press that ends straight away is a tap. On a webview that cuts a long
        // press short as it starts, the tap is the whole press, so it has to be
        // able to do the job by itself. A cancelled press counts too: a truncated
        // hold is exactly what that arrives as.
        if (still && quick) intent(name + 'Tap');
      },
    });
  }

  const move = padZone('pad-move', { onTap: () => intent('run') });
  const look = padZone('pad-look');
  buttonZone('btn-up', 'up');
  buttonZone('btn-down', 'down');

  // -------------------------------------------------------------------------
  // The dispatcher. Capture phase, so it sees a press before anything above it
  // can swallow it, and it never cares which element the press landed on.
  // -------------------------------------------------------------------------

  // Whether a touch event has ever reached this page. If one has, the touch
  // family is the one that knows when a finger really comes and goes, and the
  // pointer family is a report about it rather than the truth.
  let touchy = false;

  // Touch events carry the whole set of fingers down, which is authoritative in
  // a way that nothing else is: it also corrects a lift whose end event was
  // swallowed, because the next touch event leaves that finger out.
  const syncTouches = (touches) => {
    liveTouches.clear();
    for (const t of touches) liveTouches.add(String(t.identifier));
  };

  addEventListener(
    'pointerdown',
    (e) => {
      livePointers.add(String(e.pointerId));
      const zone = zoneAt(e.clientX, e.clientY);
      if (!zone) return;
      e.preventDefault();
      grab(zone, 'p' + e.pointerId, e.clientX, e.clientY);
    },
    { capture: true }
  );

  addEventListener(
    'pointermove',
    (e) => {
      // A mouse only drives the sticks while a button is down.
      if (e.pointerType === 'mouse' && e.buttons === 0) return;
      follow('p' + e.pointerId, e.clientX, e.clientY);
    },
    { capture: true }
  );

  const dropPointer = (e) => {
    livePointers.delete(String(e.pointerId));
    // A browser takes the pointer away the moment it thinks a touch is its own
    // gesture — a scroll that is not there, a long press, an edge swipe — often
    // on the first few pixels of a drag, while the thumb is still firmly down.
    // That is not the press ending: the touch is still going, and its own end is
    // the only one worth believing. Treating a cancel as the lift is what turns
    // every hold into a tap, so while touch events are in play it is ignored.
    if (e.type === 'pointercancel' && e.pointerType === 'touch' && touchy) return;
    release('p' + e.pointerId, e.clientX, e.clientY, e.type !== 'pointerup');
  };
  addEventListener('pointerup', dropPointer, { capture: true });
  addEventListener('pointercancel', dropPointer, { capture: true });

  addEventListener(
    'touchstart',
    (e) => {
      touchy = true;
      syncTouches(e.touches);
      for (const t of e.changedTouches) {
        const zone = zoneAt(t.clientX, t.clientY);
        if (!zone) continue;
        e.preventDefault();
        grab(zone, 't' + t.identifier, t.clientX, t.clientY);
      }
    },
    { capture: true, passive: false }
  );

  addEventListener(
    'touchmove',
    (e) => {
      syncTouches(e.touches);
      for (const t of e.changedTouches) {
        if (zoneOf('t' + t.identifier)) e.preventDefault();
        follow('t' + t.identifier, t.clientX, t.clientY);
      }
    },
    { capture: true, passive: false }
  );

  const dropTouch = (e) => {
    syncTouches(e.touches);
    for (const t of e.changedTouches) {
      release('t' + t.identifier, t.clientX, t.clientY, e.type !== 'touchend');
    }
  };
  addEventListener('touchend', dropTouch, { capture: true });
  addEventListener('touchcancel', dropTouch, { capture: true });

  // Nothing may stay held if the page loses focus mid-press.
  addEventListener('blur', reset);

  return { move, look, held };
}
