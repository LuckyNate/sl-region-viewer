// ---------------------------------------------------------------------------
// The toolbelt: the row of switches along the bottom edge.
//
// THE CONTRACT — one rule for every button in #tools, and the reason this file
// exists at all:
//
//   1. Every button is a toggle. A press turns its thing on; the next press
//      turns it off. A button that only ever does its thing once is a bug.
//   2. A button is lit — the `on` class, and aria-pressed for a reader — exactly
//      while its thing is on, and dark while it is off.
//   3. The light is read, never remembered. The button asks its owner whether
//      the thing is on. So the light cannot disagree with the thing, whichever
//      door changed it: the button itself, a keyboard shortcut, a tap on the
//      world closing chat, a border crossing closing the builder.
//   4. One press, one state. Nothing here acts on release, so a lost finger
//      cannot leave a switch half on.
//
// Each switch is handed in as a pair — how to ask whether the thing is on, and
// how to flip it — so this file knows no more about chat, the map, the sheets or
// build mode than that each of them can be on or off. A new button is one more
// row in the list in main.js; there is no other way to light one.
// ---------------------------------------------------------------------------

export function createToolbelt(switches) {
  // The one writer of the lit class. Called after a press, and once a frame, so
  // a change made anywhere else is reflected without every module remembering to
  // tell it.
  function reflect() {
    for (const s of switches) {
      const on = !!s.on();
      s.el.classList.toggle('on', on);
      s.el.setAttribute('aria-pressed', on ? 'true' : 'false');
    }
  }

  for (const s of switches) {
    s.el.addEventListener('click', () => {
      s.flip();
      reflect();
    });
  }

  reflect();

  return { reflect };
}
