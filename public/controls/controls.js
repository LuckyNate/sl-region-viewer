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
// The hand itself is not read here: it comes from contacts.js, the one place
// that reads the device, so a finger and a mouse arrive the same way and there
// is no second family to reconcile. A press belongs to its contact: it starts
// when the contact lands on a control and ends when that contact lifts or is
// cancelled, and nothing else ends it — not a clock running out on a
// half-finished pair of events.
// ---------------------------------------------------------------------------

import { contacts } from '../device/contacts.js';

// A tap is not a drag: down and up in nearly the same place, quickly. Generous,
// because a view under load delivers a press and its lift far apart in wall
// clock time even when the thumb was quick.
const TAP_MS = 380;
const TAP_SLOP = 12;

export function createControls({ onPress, onTap, onRelease } = {}) {
  // Arrow names while an arrow button is held; read by the viewer.
  const held = new Set();

  const controls = [];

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
  const claimedBy = (id) => controls.find((c) => c.claim && c.claim.id === id) || null;

  function lift(control, x, y, tappable) {
    const claim = control.claim;
    control.claim = null;
    control.up(x, y, tappable ? claim : null);
  }

  function press(control, contact) {
    // A second contact on a control that is already held: the new press takes
    // over, and the old one ends without being a tap.
    if (control.claim) lift(control, contact.x, contact.y, false);
    control.claim = { id: contact.id, x: contact.x, y: contact.y, at: performance.now() };
    control.down(contact.x, contact.y);
  }

  function move(contact) {
    // A contact drives the control it holds; failing that, the one it is over,
    // so a thumb that slid off its pad and back on is picked up again.
    const control = claimedBy(contact.id) || controlAt(contact.x, contact.y);
    if (!control) return;
    if (!control.claim) {
      // A finger moving over a pad that is not holding a press: the press was
      // lost, not lifted, because a move only ever arrives while the contact is
      // down. Take the pad back where the thumb is now, so a drag carries on.
      // Pads only: a button taken over this way would fire its press again from
      // a finger passing over it.
      if (control.kind !== 'pad') return;
      control.claim = { id: contact.id, x: contact.x, y: contact.y, at: performance.now() };
      control.down(contact.x, contact.y);
      return;
    }
    control.drag(contact.x, contact.y);
  }

  function release(contact) {
    const control = claimedBy(contact.id);
    if (control && control.claim) lift(control, contact.x, contact.y, true);
  }

  function cancel(contact) {
    const control = claimedBy(contact.id);
    if (control && control.claim) lift(control, contact.x, contact.y, false);
  }

  function dropAll() {
    for (const control of controls) {
      if (control.claim) lift(control, control.claim.x, control.claim.y, false);
    }
  }

  // -------------------------------------------------------------------------
  // One analogue pad. Writes normalised deflection into an object: x right,
  // y forward, both in [-1, 1]. Each pad tracks its own thumb, so both can be
  // held at once and each ignores the other's.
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
  // The dispatcher: every contact the reader reports, hit-tested against the
  // controls. Presses are taken before they reach the page, so nothing above
  // this file can swallow one.
  // -------------------------------------------------------------------------

  contacts.on('down', (c) => {
    const control = controlAt(c.x, c.y);
    if (!control) return;
    c.event?.preventDefault?.();
    press(control, c);
  });

  contacts.on('move', (c) => {
    if (claimedBy(c.id)) c.event?.preventDefault?.();
    move(c);
  });

  contacts.on('up', release);
  contacts.on('cancel', cancel);

  // Nothing may stay held if the page loses focus mid-press.
  addEventListener('visibilitychange', () => {
    if (document.hidden) dropAll();
  });

  return { move: movePad, look: lookPad, held };
}
