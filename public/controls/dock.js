import { clamp } from '../world/coords.js';
import { contacts } from '../device/contacts.js';

// ---------------------------------------------------------------------------
// The band, and the chips.
//
// Build mode taught the viewer one thing worth keeping: furniture that has its
// own band along an edge takes that band out of the world's box, so nothing is
// drawn over the picture. Chat and the two sheets were the exception — they
// floated over the bottom of the world, over the pads, and the world carried on
// behind them.
//
// So there is one band above the tool bar, and whatever is open in it is
// measured here: it is lifted clear of the bar, the world's bottom edge rises to
// the top of it (--world-bottom, which style.css cuts #view by) and the pads
// stand on that edge (--pad-lift). Close the thing and the band goes away with
// it.
//
// Build mode is not touched: the builder docks its own furniture in its own two
// bands, and writing these variables while it is open would fight it.
//
// The other kind of furniture is the chip: the map and the grid are small
// readouts parked in the world rather than in a band, and they obey one rule
// (createChip below) so that a hand that has learned one has learned both.
// ---------------------------------------------------------------------------

const GAP = 6;
// The stylesheet already puts a panel 2px above the bar's rounded top (the bar's
// own 6px off the bottom edge, plus 8). These 6 more make that an 8px gap, the
// same air the panels leave at their sides.
const BAND_GAP = 6;

export function createDock({ tools, pieces }) {
  let signature = '';
  let applied = false;

  function clear() {
    const style = document.body.style;
    style.removeProperty('--world-bottom');
    if (applied) style.removeProperty('--pad-lift');
    applied = false;
    for (const p of pieces) if (p.el) p.el.style.marginBottom = '';
  }

  function sync() {
    const body = document.body;
    const building = body.classList.contains('build-mode');
    const open = pieces.filter((p) => p.el && p.open());

    // What is in the band, how big it got, whether the builder is up, and how tall
    // the screen is are the only things that can change the answer. How big it got
    // is part of it because a sheet is not a fixed shape: the inventory grows a
    // row every time something is filed, and a band measured when it had three
    // rows would leave the pads standing in the fourth.
    const kb = document.documentElement.style.getPropertyValue('--kb');
    const shapes = open.map((p) => `${p.el.id}:${Math.round(p.el.getBoundingClientRect().height)}`);
    const next = `${building ? 'b' : '-'}|${shapes.join(',')}|${window.innerHeight}|${kb}`;
    if (next === signature) return;
    signature = next;

    // The builder docks its own furniture in its own bands.
    if (building) return;

    if (!open.length) {
      clear();
      return;
    }

    // Lift what is in the band clear of the bar before measuring it, so the
    // world's edge is cut at the panel's real top and the pads stand on it.
    for (const p of pieces) {
      if (!p.el) continue;
      p.el.style.marginBottom = open.includes(p) ? `${BAND_GAP}px` : '';
    }

    // The panel's own box, not its bounding rect: an arriving panel is slid and
    // faded by a transform, and where it is *going* is the edge the world should
    // be cut at, not where the animation happens to have it this frame.
    const vh = window.innerHeight;
    let top = vh;
    for (const p of open) {
      if (p.el.offsetHeight > 0) top = Math.min(top, p.el.offsetTop);
    }
    if (top >= vh) {
      clear();
      return;
    }

    // The band runs from the top of the open furniture to the bottom of the
    // window; the pads are lifted clear of the tool bar by all of it but the bar.
    const band = Math.round(vh - top);
    const bar = Math.round(tools.getBoundingClientRect().height) || 52;
    body.style.setProperty('--world-bottom', `${band + GAP}px`);
    body.style.setProperty('--pad-lift', `${Math.max(0, band - bar)}px`);
    applied = true;
  }

  return { sync };
}

// ---------------------------------------------------------------------------
// The chip rule.
//
// A chip is furniture, not a fixed corner: it can be dragged anywhere over the
// world and dropped against an edge or a corner, where it docks and stays. It is
// docked to the world's own box rather than the window's, so the tool bar, the
// band above it and the pads are never underneath it, and a chat bar opening —
// which shortens the world — carries a docked chip with the edge it sits on.
//
// The place is kept as edges rather than as a place, so a rotation or a band
// opening keeps a docked chip on its edge; a chip in the middle keeps the place
// it was let go in. It is remembered on the device under its own key, so a chip
// is where it was left next time, and a fresh install keeps the corner the
// stylesheet gave it.
//
// A press that travels nowhere is the chip's own (`onTap`), a press that moves it
// is a drag, and a hold that travels nowhere is the viewer's right click
// (`onLongPress`), told apart by time the same way the build editor tells its
// gestures apart. A caller with a menu over the chip answers `menuOpen`, so the
// press that closes the menu does not also fold the chip underneath it.
// ---------------------------------------------------------------------------

const EDGE = 10; // the margin a docked chip keeps from the world's edge
const SNAP = 20; // how close a release has to be to the edge to dock
const SLOP = 6; // how far a finger must travel before it is a drag, not a tap
const LONG_MS = 500; // a hold this long is the viewer's right click

function loadAnchor(store) {
  try {
    const raw = localStorage.getItem(store);
    if (!raw) return null;
    const at = JSON.parse(raw);
    if (!at || ![at.sx, at.sy, at.x, at.y].every((n) => Number.isFinite(n))) return null;
    return at;
  } catch {
    return null;
  }
}

export function createChip({ panel, store, onTap, onLongPress, menuOpen }) {
  // The world's box, which style.css already cuts by the bands and the safe
  // areas: the chip is docked to it so it is never under the tool bar or the pads.
  const world = document.getElementById('view');

  let anchor = loadAnchor(store);
  let placedAt = 0;
  let shownAt = null;
  let drag = null;
  let hold = 0;

  // The bottom of the world is not the bottom of the screen: the tool bar owns
  // that edge and the pads stand on it. So a chip that is docked low sits above
  // them rather than over a thumb, and a press meant for the chip is never also
  // a push on a stick underneath it.
  function stage() {
    const r = world.getBoundingClientRect();
    let bottom = r.bottom;
    const bar = document.getElementById('tools');
    if (bar) bottom = Math.min(bottom, bar.getBoundingClientRect().top);
    const pad = document.getElementById('pad-move');
    const pr = pad ? pad.getBoundingClientRect() : null;
    if (pr && pr.height > 0) bottom = Math.min(bottom, pr.top);
    // A band or the editor can leave very little world: fall back to the box
    // rather than docking the chip to nothing.
    if (!(bottom > r.top + 120)) bottom = r.bottom;
    return { left: r.left, top: r.top, right: r.right, bottom };
  }

  function limits() {
    const s = stage();
    const own = panel.getBoundingClientRect();
    return {
      s,
      minX: s.left + EDGE,
      maxX: Math.max(s.left + EDGE, s.right - own.width - EDGE),
      minY: s.top + EDGE,
      maxY: Math.max(s.top + EDGE, s.bottom - own.height - EDGE),
    };
  }

  // The anchor says which edges the chip is docked to and, when it is docked to
  // neither, the place it was left in.
  function frame() {
    const { minX, maxX, minY, maxY } = limits();
    const left = anchor.sx === -1 ? minX : anchor.sx === 1 ? maxX : clamp(anchor.x, minX, maxX);
    const top = anchor.sy === -1 ? minY : anchor.sy === 1 ? maxY : clamp(anchor.y, minY, maxY);
    return { left: Math.round(left), top: Math.round(top) };
  }

  function apply() {
    if (!anchor) return;
    const at = frame();
    if (shownAt && shownAt.left === at.left && shownAt.top === at.top) return;
    shownAt = at;
    // Inline, so the corner the stylesheet gives the chip is a starting place
    // rather than a rule it has to fight.
    panel.style.right = 'auto';
    panel.style.bottom = 'auto';
    panel.style.left = `${at.left}px`;
    panel.style.top = `${at.top}px`;
  }

  // Left alone until it is first dragged, so a fresh install keeps the corner
  // the stylesheet put it in.
  function keep() {
    if (anchor) apply();
  }

  function save() {
    try {
      localStorage.setItem(store, JSON.stringify(anchor));
    } catch {
      // A viewer with no storage still drags the chip; it just forgets where.
    }
  }

  // Where the release leaves it: an edge or corner if it is close enough to one,
  // otherwise the place it was let go, kept inside the world.
  function dock() {
    const own = panel.getBoundingClientRect();
    const { minX, maxX, minY, maxY } = limits();
    const left = clamp(own.left, minX, maxX);
    const top = clamp(own.top, minY, maxY);
    anchor = {
      sx: left <= minX + SNAP ? -1 : left >= maxX - SNAP ? 1 : 0,
      sy: top <= minY + SNAP ? -1 : top >= maxY - SNAP ? 1 : 0,
      x: Math.round(left),
      y: Math.round(top),
    };
    shownAt = null;
    apply();
    save();
  }

  function dragTo(left, top) {
    anchor = { sx: 0, sy: 0, x: Math.round(left), y: Math.round(top) };
    shownAt = null;
    apply();
  }

  // --- dragging ------------------------------------------------------------

  // A tap is the chip's own, a drag moves it, and a hold that travels nowhere is
  // the viewer's right click — which is why all three arrive here and the chip
  // itself only says what each one means.
  contacts.on('down', (c) => {
    if (!panel.contains(c.target)) return;
    // A menu over the chip takes the press that closes it; the chip must not fold
    // underneath on the same finger.
    if (menuOpen?.()) return;
    const r = panel.getBoundingClientRect();
    drag = { id: c.id, x: c.x, y: c.y, left: r.left, top: r.top, moved: false, target: c.target };
    clearHold();
    if (onLongPress) {
      hold = setTimeout(() => {
        hold = 0;
        if (!drag || drag.moved) return;
        // The release after this must not also tap the chip, so the drag is
        // forgotten rather than left to be let go of.
        drag = null;
        onLongPress();
      }, LONG_MS);
    }
  });

  contacts.on('move', (c) => {
    if (!drag || c.id !== drag.id) return;
    const dx = c.x - drag.x;
    const dy = c.y - drag.y;
    if (!drag.moved) {
      if (Math.hypot(dx, dy) < SLOP) return;
      drag.moved = true;
      clearHold();
      panel.style.cursor = 'grabbing';
      // Under the hand the chip is exactly where the hand is: the slide it gets
      // when a band moves it would only put it behind the finger.
      panel.style.transition = 'none';
    }
    dragTo(drag.left + dx, drag.top + dy);
  });

  const release = (c) => {
    clearHold();
    if (!drag || c.id !== drag.id) return;
    const moved = drag.moved;
    const target = drag.target;
    drag = null;
    panel.style.cursor = '';
    panel.style.transition = '';
    if (!moved) onTap?.(target);
    else dock();
  };
  contacts.on('up', release);
  contacts.on('cancel', release);

  function clearHold() {
    if (hold) clearTimeout(hold);
    hold = 0;
  }

  // A chip that was already docked when the page opened takes its edge, and one
  // that never was keeps the corner the stylesheet gives it.
  if (anchor) {
    // After the first layout, so the size the frame is measured against is real.
    requestAnimationFrame(() => apply());
  }

  return {
    keep,
    // The chip re-takes its edge on its own clock while it is docked: the world
    // can change size under it — a band opening, a rotation, the keyboard — and
    // often enough that a chip folding takes its edge with it.
    update(now) {
      if (anchor && !drag && now - placedAt > 60) {
        placedAt = now;
        apply();
      }
    },
  };
}
