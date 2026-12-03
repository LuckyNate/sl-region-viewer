// ---------------------------------------------------------------------------
// The on-screen controls: two analogue pads and four arrow buttons.
//
// This is the only file that knows a thumb exists. It reads presses and writes
// deflection numbers; it does not move the avatar, does not know where the
// camera is, and does not decide what a button means. The caller hears about a
// press, a tap and a lift, and reads the pads every frame.
//
// Camera work is not here: this file reports where the thumbs are, camera.js
// decides what the camera does with that, and input.js wires the two together.
//
// Presses are hit-tested here at the window, against the rectangles of the
// controls, not listened for on the controls themselves: a press that lands
// inside a pad works no matter which element receives it, and which element is
// on top cannot make a control dead.
//
// The hard part of a touch control is deciding when a press is over, because a
// phone reports one thumb twice — as a pointer and as a touch — and its browser
// takes the pointer away whenever it thinks a gesture might be its own (a swipe,
// a long press, a drag near the screen edge), often a few pixels into a drag. A
// press here therefore belongs to the finger, not to an event stream: it starts
// when a contact lands, and it ends when the last contact holding it is gone.
// Nothing else ends it — not a cancelled pointer, not a clock running out on a
// half-finished pair of events. A hold that stops after one frame is the whole
// failure this file exists to prevent.
// ---------------------------------------------------------------------------

// A tap is not a drag: down and up in nearly the same place, quickly. Generous,
// because a view under load delivers a press and its lift far apart in wall
// clock time even when the thumb was quick.
const TAP_MS = 380;
const TAP_SLOP = 12;

// One thumb reported by both families arrives twice within a moment, in the same
// place. Anything older, or elsewhere, is a press whose end never arrived.
const MERGE_MS = 200;
const MERGE_SLOP = 30;

// If the browser cancels a finger's pointer and that finger is still down, the
// touch stream carries on and keeps the press alive; this is only the last
// resort for a browser that reports fingers by pointers alone and then goes
// quiet, so that a lost end cannot leave a control held for ever.
const CANCEL_MS = 3000;

export function createControls({ onPress, onTap, onRelease } = {}) {
  // Arrow names while an arrow button is held; read by the viewer.
  const held = new Set();

  const controls = [];

  // Contacts still down, per family, as far as the page has said. Touch events
  // carry the whole set of fingers down, which also corrects a lift whose end
  // event went missing: the next touch event leaves that finger out.
  const downPointers = new Set();
  const downTouches = new Set();
  const alive = (key) => (key[0] === 't' ? downTouches : downPointers).has(key.slice(1));

  const syncTouches = (touches) => {
    downTouches.clear();
    for (const t of touches) downTouches.add(String(t.identifier));
  };

  // -------------------------------------------------------------------------
  // Finding and holding controls.
  // -------------------------------------------------------------------------

  const inRect = (el, x, y) => {
    const r = el.getBoundingClientRect();
    return r.width > 0 && x >= r.left && x <= r.right && y >= r.top && y <= r.bottom;
  };

  // A press belongs to whatever is drawn over the controls. Build mode's toolbar
  // and its sheets are laid over the sticks on a phone screen, and the script
  // editor covers the whole screen while you type, so a point either of them
  // covers is not a point any pad may take: the button under the thumb has to be
  // the button that hears about it. A pad that took a press over the editor would
  // walk the avatar while you type and would eat the tap that should raise the
  // keyboard.
  const coveredByOverlay = (x, y) => {
    const el = document.elementFromPoint(x, y);
    return !!el && !!(el.closest('#build') || el.closest('#script-editor'));
  };

  const controlAt = (x, y) => {
    if (coveredByOverlay(x, y)) return null;
    return controls.find((c) => inRect(c.el, x, y)) || null;
  };
  const claimedBy = (key) => controls.find((c) => c.claim && c.claim.keys.has(key)) || null;

  // Drop every name from a press whose finger is gone, so the only names left
  // holding a control are ones still on the glass.
  const prune = (claim) => {
    for (const k of [...claim.keys]) if (!alive(k)) claim.keys.delete(k);
    return claim.keys.size;
  };

  function lift(control, x, y, tappable) {
    clearTimeout(control.timer);
    control.timer = 0;
    const claim = control.claim;
    control.claim = null;
    control.up(x, y, tappable ? claim : null);
  }

  function press(control, key, x, y) {
    if (control.claim) {
      const fresh = performance.now() - control.claim.at < MERGE_MS;
      const near = Math.hypot(x - control.claim.x, y - control.claim.y) < MERGE_SLOP;
      // The other family reporting this same thumb: one press, two names.
      if (fresh && near) {
        control.claim.keys.add(key);
        return;
      }
      // A press whose end never came, or a genuinely new one taking over.
      lift(control, control.claim.x, control.claim.y, false);
    }
    control.claim = { keys: new Set([key]), x, y, at: performance.now() };
    control.down(x, y);
  }

  function move(key, x, y) {
    // Movement may arrive under a different name than the press did, so a move
    // with no name of its own still drives whichever control is held under it.
    const control = claimedBy(key) || controlAt(x, y);
    if (!control) return;
    if (!control.claim) {
      // A finger moving over a pad that is not holding a press: the press was
      // lost, not lifted, because a move only ever arrives while the finger is
      // down. Take the pad back where the thumb is now, so a drag carries on
      // through whatever threw the old press away. Pads only: a button taken over
      // this way would fire its press again from a finger passing over it.
      if (control.kind !== 'pad') return;
      control.claim = { keys: new Set([key]), x, y, at: performance.now() };
      control.down(x, y);
      return;
    }
    control.claim.keys.add(key);
    // A finger that is still moving is still down: whatever the browser said
    // about its pointer, the press is alive.
    if (control.timer) {
      clearTimeout(control.timer);
      control.timer = 0;
    }
    control.drag(x, y);
  }

  function release(key, x, y) {
    const control = claimedBy(key) || controlAt(x, y);
    if (!control || !control.claim) return;
    const claim = control.claim;
    claim.keys.delete(key);
    if (prune(claim) > 0) return; // another live contact still holds it
    lift(control, x, y, true);
  }

  // End every press that nothing is holding any more. This is the only place a
  // press can end without its own finger's end event: the contact lists have
  // already been corrected, so an empty press here really is an empty press.
  function sweep() {
    for (const control of controls) {
      if (!control.claim) continue;
      const claim = control.claim;
      if (prune(claim) === 0) lift(control, claim.x, claim.y, false);
    }
  }

  function dropAll() {
    for (const control of controls) {
      if (control.claim) lift(control, control.claim.x, control.claim.y, false);
    }
  }

  // -------------------------------------------------------------------------
  // One analogue pad. Writes normalised deflection into an object: x right,
  // y forward, both in [-1, 1]. Each pad tracks its own finger, so both can be
  // held at once and each ignores the other's thumb.
  // -------------------------------------------------------------------------

  function createPad(el, name) {
    const knob = el.querySelector('.knob');

    // A deflection is not cleared the instant the thumb lifts. The viewer reads
    // the stick once per frame, and on a slow frame a push that begins and ends
    // between two frames would never be seen at all. So the lift leaves one
    // reading behind and the next frame consumes it: one frame's worth, never
    // more, so there is no tail to slide you on after you have let go.
    const state = { x: 0, y: 0, held: false, freshX: false, freshY: false };

    function place(dx, dy) {
      if (!knob) return;
      const r = el.getBoundingClientRect();
      knob.style.transform = `translate(calc(-50% + ${dx * r.width * 0.3}px), calc(-50% + ${dy * r.height * 0.3}px))`;
    }

    function apply(clientX, clientY) {
      const r = el.getBoundingClientRect();
      if (!r.width) return;
      const dx = (clientX - (r.left + r.width / 2)) / (r.width / 2);
      const dy = (clientY - (r.top + r.height / 2)) / (r.height / 2);
      const len = Math.hypot(dx, dy);
      const k = len > 1 ? 1 / len : 1;
      state.x = dx * k;
      state.y = -dy * k;
      place(dx * k, dy * k);
    }

    const out = {
      get x() {
        if (state.held) return state.x;
        if (!state.freshX) return 0;
        state.freshX = false;
        return state.x;
      },
      get y() {
        if (state.held) return state.y;
        if (!state.freshY) return 0;
        state.freshY = false;
        return state.y;
      },
    };

    const control = {
      el,
      name,
      kind: 'pad',
      claim: null,
      timer: 0,
      down(x, y) {
        el.classList.add('active');
        state.held = true;
        state.freshX = false;
        state.freshY = false;
        apply(x, y);
      },
      drag(x, y) {
        apply(x, y);
      },
      up(x, y, claim) {
        if (claim) {
          const still = Math.hypot(x - claim.x, y - claim.y) < TAP_SLOP;
          const quick = performance.now() - claim.at < TAP_MS;
          if (still && quick) onTap?.(name);
        }
        // The knob snaps back at once — it is about the thumb, not the avatar.
        state.held = false;
        state.freshX = true;
        state.freshY = true;
        el.classList.remove('active');
        place(0, 0);
      },
    };

    controls.push(control);
    return out;
  }

  // -------------------------------------------------------------------------
  // An arrow button: the four a viewer has — jump/rise, turn left, turn right,
  // crouch/descend. What it means depends on whether you are flying, which this
  // file does not know, so it reports the press, holds the direction, and
  // reports a tap when the press was short.
  // -------------------------------------------------------------------------

  function createButton(el, name) {
    controls.push({
      el,
      name,
      kind: 'button',
      claim: null,
      timer: 0,
      down() {
        el.classList.add('pressed');
        held.add(name);
        onPress?.(name);
      },
      drag() {},
      up(x, y, claim) {
        el.classList.remove('pressed');
        held.delete(name);
        onRelease?.(name);
        if (!claim) return;
        const still = Math.hypot(x - claim.x, y - claim.y) < TAP_SLOP;
        const quick = performance.now() - claim.at < TAP_MS;
        if (still && quick) onTap?.(name);
      },
    });
  }

  const movePad = createPad(document.getElementById('pad-move'), 'move');
  const lookPad = createPad(document.getElementById('pad-look'), 'look');
  createButton(document.getElementById('btn-up'), 'up');
  createButton(document.getElementById('btn-left'), 'left');
  createButton(document.getElementById('btn-right'), 'right');
  createButton(document.getElementById('btn-down'), 'down');

  // -------------------------------------------------------------------------
  // The dispatcher. Capture phase, so it sees a press before anything above it
  // can swallow it, and it never cares which element the press landed on.
  // -------------------------------------------------------------------------

  addEventListener(
    'pointerdown',
    (e) => {
      downPointers.add(String(e.pointerId));
      const control = controlAt(e.clientX, e.clientY);
      if (!control) return;
      e.preventDefault();
      press(control, 'p' + e.pointerId, e.clientX, e.clientY);
    },
    { capture: true }
  );

  addEventListener(
    'pointermove',
    (e) => {
      // A mouse only drives the controls while a button is down.
      if (e.pointerType === 'mouse' && e.buttons === 0) return;
      move('p' + e.pointerId, e.clientX, e.clientY);
    },
    { capture: true }
  );

  const pointerGone = (e) => {
    downPointers.delete(String(e.pointerId));
    // The browser taking a finger's pointer away is not the thumb lifting. A
    // finger's own end is the only one worth believing; if the touch stream is
    // still describing that finger, nothing ends. Only a browser that reports
    // fingers by pointers alone gets the fallback, so a stuck control cannot
    // walk you off on its own.
    if (e.type === 'pointercancel' && e.pointerType === 'touch') {
      const control = claimedBy('p' + e.pointerId);
      if (control && !control.timer) {
        const claim = control.claim;
        control.timer = setTimeout(() => {
          if (control.claim === claim) lift(control, claim.x, claim.y, false);
        }, CANCEL_MS);
      }
      return;
    }
    release('p' + e.pointerId, e.clientX, e.clientY);
  };
  addEventListener('pointerup', pointerGone, { capture: true });
  addEventListener('pointercancel', pointerGone, { capture: true });

  addEventListener(
    'touchstart',
    (e) => {
      syncTouches(e.touches);
      for (const t of e.changedTouches) {
        const control = controlAt(t.clientX, t.clientY);
        if (!control) continue;
        e.preventDefault();
        press(control, 't' + t.identifier, t.clientX, t.clientY);
        if (control.timer) {
          clearTimeout(control.timer);
          control.timer = 0;
        }
      }
      sweep();
    },
    { capture: true, passive: false }
  );

  addEventListener(
    'touchmove',
    (e) => {
      syncTouches(e.touches);
      for (const t of e.changedTouches) {
        if (claimedBy('t' + t.identifier)) e.preventDefault();
        move('t' + t.identifier, t.clientX, t.clientY);
      }
    },
    { capture: true, passive: false }
  );

  const touchGone = (e) => {
    syncTouches(e.touches);
    for (const t of e.changedTouches) release('t' + t.identifier, t.clientX, t.clientY);
    sweep();
  };
  addEventListener('touchend', touchGone, { capture: true });
  addEventListener('touchcancel', touchGone, { capture: true });

  // Nothing may stay held if the page loses focus mid-press.
  addEventListener('blur', dropAll);
  addEventListener('visibilitychange', () => {
    if (document.hidden) dropAll();
  });

  return { move: movePad, look: lookPad, held };
}
