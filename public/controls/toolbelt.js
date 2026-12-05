// ---------------------------------------------------------------------------
// The toolbelt: the row of switches along the bottom edge.
//
// THE CONTRACT — one rule for every button in #toolstrip, and the reason this
// file exists at all:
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
//
// The row scrolls sideways, one button per slot, and snaps to a whole button, so
// a seventh tool is a seventh button in index.html and nothing else has to know
// about it. The two arrows at the ends of the bar step the strip by exactly one
// slot and take themselves away when there is nothing that way; no scrollbar is
// drawn at all, so they are the only mark of where the row is.
// ---------------------------------------------------------------------------

export function createToolbelt({ switches, strip, prev, next }) {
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

  // One slot: read from the two first buttons rather than from a pixel count in
  // this file, so a change to the strip's spacing is still one button a press.
  function slot() {
    const first = strip.firstElementChild;
    const second = first && first.nextElementSibling;
    if (second) return second.offsetLeft - first.offsetLeft;
    return first ? first.offsetWidth : 0;
  }

  // A press moves to the next button and lets the snap settle it, which is the
  // same slide a finger gets: the strip scrolls, it is not repainted.
  function step(direction) {
    const by = slot();
    if (!by) return;
    strip.scrollBy({ left: direction * by, behavior: 'smooth' });
  }

  // Which arrows can do anything from where the strip is now. They are laid out
  // all the time and hidden with visibility, never display, so hiding one cannot
  // change the strip's width under a thumb that is already moving it.
  function sync() {
    const max = strip.scrollWidth - strip.clientWidth;
    const more = max > 1;
    prev.classList.toggle('off', !more || strip.scrollLeft <= 1);
    next.classList.toggle('off', !more || strip.scrollLeft >= max - 1);
  }

  prev.addEventListener('click', () => step(-1));
  next.addEventListener('click', () => step(1));
  strip.addEventListener('scroll', sync, { passive: true });
  window.addEventListener('resize', sync);
  sync();

  return { reflect, sync };
}
