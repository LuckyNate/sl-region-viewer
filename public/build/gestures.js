// ---------------------------------------------------------------------------
// Reading a finger.
//
// The contacts come from ../device/contacts.js, the one place that reads the device,
// so this file never has to know which event family a phone reports.
//
// The whole of section 14 of the build spec lives here: when a touch is a tap,
// when it is a long press, when it has become a drag, and when a second finger
// turns the gesture into a camera move. Nothing here knows what an object is —
// it reports what the hand did, and the editor decides what that means.
//
// Classification is captured once per gesture: a touch that started as a handle
// drag stays a handle drag even if the finger wanders off the handle, which is
// the only way precision dragging is possible on a phone.
// ---------------------------------------------------------------------------

import { contacts } from '../device/contacts.js';

const LONG_MS = 500;
const DOUBLE_MS = 300;
const DRAG_PX = 8;

export function createGestures({
  el,
  enabled,
  onTap,
  onDouble,
  onLongPress,
  onDragStart,
  onDrag,
  onDragEnd,
  onPan,
  onPinch,
  onAbort,
}) {
  const pointers = new Map();
  let mode = 'idle'; // idle | single | long | drag | multi
  let start = null; // { x, y, t }
  let longTimer = 0;
  let lastTap = { t: 0, x: 0, y: 0 };
  let multi = null; // { cx, cy, dist }
  let dragMoved = false;

  const clearLong = () => {
    if (longTimer) clearTimeout(longTimer);
    longTimer = 0;
  };

  const pair = () => [...pointers.values()];

  function down(e) {
    // Another mode owns the view: say nothing and take nothing.
    if (enabled && !enabled()) return;
    pointers.set(e.id, { x: e.x, y: e.y });

    if (pointers.size === 1) {
      mode = 'single';
      dragMoved = false;
      start = { x: e.x, y: e.y, t: performance.now() };
      clearLong();
      longTimer = setTimeout(() => {
        longTimer = 0;
        if (mode !== 'single') return;
        mode = 'long';
        onLongPress?.(start.x, start.y);
      }, LONG_MS);
    } else if (pointers.size === 2) {
      clearLong();
      // Two fingers always mean camera, so a transform that had begun is undone
      // rather than dragged along sideways.
      if (mode === 'drag') onAbort?.();
      mode = 'multi';
      const [a, b] = pair();
      multi = {
        cx: (a.x + b.x) / 2,
        cy: (a.y + b.y) / 2,
        dist: Math.hypot(a.x - b.x, a.y - b.y),
      };
    }
    e.event?.preventDefault?.();
  }

  function move(e) {
    if (!pointers.size) return;
    const p = pointers.get(e.id);
    if (!p) return;
    p.x = e.x;
    p.y = e.y;

    if (mode === 'multi') {
      if (pointers.size < 2) return;
      const [a, b] = pair();
      const cx = (a.x + b.x) / 2;
      const cy = (a.y + b.y) / 2;
      const dist = Math.hypot(a.x - b.x, a.y - b.y);
      onPan?.(cx - multi.cx, cy - multi.cy);
      if (multi.dist > 10 && dist > 10) onPinch?.(dist / multi.dist);
      multi = { cx, cy, dist };
      return;
    }

    if (mode === 'single') {
      if (Math.hypot(p.x - start.x, p.y - start.y) <= DRAG_PX) return;
      clearLong();
      mode = 'drag';
      dragMoved = true;
      onDragStart?.(start.x, start.y);
    }

    if (mode === 'drag') onDrag?.(e.x, e.y);
  }

  function up(e) {
    if (!pointers.has(e.id)) return;
    pointers.delete(e.id);

    if (mode === 'multi') {
      if (pointers.size === 0) {
        mode = 'idle';
        multi = null;
      } else if (pointers.size === 1) {
        // One finger left after a camera move: it keeps dragging the camera, and
        // it is not a tap, because it did not arrive on its own.
        const [a] = pair();
        start = { x: a.x, y: a.y, t: performance.now() };
        mode = 'drag';
        dragMoved = true;
        onDragStart?.(a.x, a.y);
      }
      return;
    }

    clearLong();

    if (mode === 'drag') {
      mode = 'idle';
      onDragEnd?.();
      return;
    }

    if (mode === 'long') {
      mode = 'idle';
      return;
    }

    if (mode === 'single') {
      mode = 'idle';
      const now = performance.now();
      const isDouble =
        now - lastTap.t < DOUBLE_MS &&
        Math.hypot(start.x - lastTap.x, start.y - lastTap.y) < 40;
      if (isDouble) {
        lastTap = { t: 0, x: 0, y: 0 };
        onDouble?.(e.x, e.y);
      } else {
        lastTap = { t: now, x: start.x, y: start.y };
        onTap?.(e.x, e.y);
      }
    }
  }

  const cancel = (e) => {
    pointers.delete(e.id);
    clearLong();
    if (mode === 'drag') onAbort?.();
    if (pointers.size === 0) {
      mode = 'idle';
      multi = null;
    } else if (pointers.size === 1) {
      const [a] = pair();
      start = { x: a.x, y: a.y, t: performance.now() };
      mode = 'drag';
    }
  };

  // A contact belongs to this view if it came down on it, wherever the finger is
  // now: the element a gesture started on is the element it is about.
  const mine = (c) => c.target === el || !!el.contains?.(c.target);

  contacts.on('down', (c) => {
    if (mine(c)) down(c);
  });
  contacts.on('move', (c) => {
    if (mine(c)) move(c);
  });
  contacts.on('up', (c) => {
    if (mine(c)) up(c);
  });
  contacts.on('cancel', (c) => {
    if (mine(c)) cancel(c);
  });

  return {
    get dragging() {
      return dragMoved && mode === 'drag';
    },
    reset() {
      clearLong();
      pointers.clear();
      mode = 'idle';
      dragMoved = false;
    },
  };
}
