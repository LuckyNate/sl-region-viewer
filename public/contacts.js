// ---------------------------------------------------------------------------
// Reading the device.
//
// One place that knows how a finger, a mouse and a pen are reported. Phones do
// not agree with each other: one WebView hands the page touch events and no
// pointer events at all, another lets the browser cancel a pointer a few pixels
// into a drag, and a mouse says nothing until it is pressed. A mode that listens
// to only one of the two families therefore works everywhere it was tried and
// nowhere else — which is exactly what happened to the build handles on Android
// while the pads beside them kept working, because the pads read both.
//
// So nothing above this file listens to the device for itself. Everything that
// wants to know what a hand is doing subscribes here and gets one stream of
// contacts, whatever reported them:
//
//   { id, family, x, y, target, event }
//
// `id` is 'finger-3' or 'pointer-1', `family` is 'finger', 'mouse' or 'pen', and
// `target` is the element the contact came down on, so a mode can tell whether
// the hand landed on the world or on one of its own buttons even after the
// finger has wandered somewhere else.
//
// A finger is read from its touch events and its pointer events are ignored, so
// one thumb is never counted twice. A mouse or a pen is read from its pointers.
// `live` holds every contact still on the glass, and the touch stream corrects a
// lost end: a finger the browser stops mentioning has gone, whatever its own end
// event did or did not say.
//
// Nothing here cancels a browser default. The contact carries the event that
// reported it, so a mode that has to hold a gesture against the browser (the
// build handles do) can still say so.
// ---------------------------------------------------------------------------

// A contact's name says which family reported it, so a mode can tell a thumb
// from a mouse without a second question.
const FINGER = 'finger-';
const POINTER = 'pointer-';

function createContacts() {
  const handlers = { down: new Set(), move: new Set(), up: new Set(), cancel: new Set() };
  const live = new Map();

  const tell = (kind, contact) => {
    for (const fn of handlers[kind]) fn(contact);
  };

  function land(contact) {
    live.set(contact.id, contact);
    tell('down', contact);
  }

  function shift(id, x, y, event) {
    const contact = live.get(id);
    if (!contact) return null;
    contact.x = x;
    contact.y = y;
    contact.event = event;
    tell('move', contact);
    return contact;
  }

  function gone(id, event, kind) {
    const contact = live.get(id);
    if (!contact) return;
    live.delete(id);
    contact.event = event;
    tell(kind, contact);
  }

  const lift = (id, event) => gone(id, event, 'up');
  const drop = (id, event) => gone(id, event, 'cancel');

  // A touch event lists every finger still down, which is the correction for an
  // end event that never arrived: a finger it leaves out has gone.
  function settle(e) {
    const down = new Set([...e.touches].map((t) => FINGER + t.identifier));
    for (const id of [...live.keys()]) {
      if (id.startsWith(FINGER) && !down.has(id)) drop(id, e);
    }
  }

  const fingerOf = (t, e) => ({
    id: FINGER + t.identifier,
    family: 'finger',
    x: t.clientX,
    y: t.clientY,
    target: t.target || e.target,
    event: e,
  });

  addEventListener(
    'touchstart',
    (e) => {
      for (const t of e.changedTouches) {
        const contact = fingerOf(t, e);
        if (live.has(contact.id)) shift(contact.id, contact.x, contact.y, e);
        else land(contact);
      }
      settle(e);
    },
    { capture: true, passive: false }
  );

  addEventListener(
    'touchmove',
    (e) => {
      for (const t of e.changedTouches) shift(FINGER + t.identifier, t.clientX, t.clientY, e);
      settle(e);
    },
    { capture: true, passive: false }
  );

  const touchGone = (e) => {
    for (const t of e.changedTouches) {
      const id = FINGER + t.identifier;
      if (e.type === 'touchcancel') drop(id, e);
      else lift(id, e);
    }
    settle(e);
  };
  addEventListener('touchend', touchGone, { capture: true });
  addEventListener('touchcancel', touchGone, { capture: true });

  // A finger never arrives here: a phone that reports both families would count
  // one thumb twice, which is the mistake this file exists to prevent.
  addEventListener(
    'pointerdown',
    (e) => {
      if (e.pointerType === 'touch') return;
      land({
        id: POINTER + e.pointerId,
        family: e.pointerType || 'mouse',
        x: e.clientX,
        y: e.clientY,
        target: e.target,
        event: e,
      });
    },
    { capture: true }
  );

  addEventListener(
    'pointermove',
    (e) => {
      if (e.pointerType === 'touch') return;
      // A mouse on the move is not a drag; only a held button is a contact.
      if (e.pointerType === 'mouse' && !e.buttons) return;
      shift(POINTER + e.pointerId, e.clientX, e.clientY, e);
    },
    { capture: true }
  );

  const pointerGone = (e) => {
    if (e.pointerType === 'touch') return;
    const id = POINTER + e.pointerId;
    if (e.type === 'pointercancel') drop(id, e);
    else lift(id, e);
  };
  addEventListener('pointerup', pointerGone, { capture: true });
  addEventListener('pointercancel', pointerGone, { capture: true });

  // A page that loses focus never lifts anything: nothing may stay held.
  addEventListener('blur', () => {
    for (const id of [...live.keys()]) drop(id, null);
  });

  return {
    live,
    on(kind, fn) {
      handlers[kind].add(fn);
      return () => handlers[kind].delete(fn);
    },
    reset() {
      for (const id of [...live.keys()]) drop(id, null);
    },
  };
}

// One reader per page. Every mode subscribes to this one instead of listening to
// the device itself, which is what keeps a new mode from having to rediscover
// that a phone reports a hand two ways.
export const contacts = createContacts();
