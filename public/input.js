import { clamp } from './coords.js';
import { createSticks } from './sticks.js';

// ---------------------------------------------------------------------------
// The screen interaction layer.
//
// Everything you can touch or type that is not a pad lives here: dragging the
// view, pinching, the keyboard, and the two pieces of screen furniture that
// exist because of a phone — the strip a floating browser chrome takes, and the
// soft keyboard. The pads and arrow buttons are their own module, sticks.js.
//
// It reports, it does not act. main.js reads the deflection objects, drains the
// intents and decides what a press means, so a gesture can be changed without
// touching the viewer, and the viewer can be reasoned about with no DOM events
// in it at all.
// ---------------------------------------------------------------------------

export function createInput({ canvas, startEl }) {
  // Live state, read every frame. 'up' and 'down' live with the arrows.
  const keys = new Set(); // KeyboardEvent.code while held

  // Per-frame accumulators, drained by the caller.
  let drag = { dx: 0, dy: 0 };
  let pinch = 1; // multiplied into the camera distance; > 1 means closer

  // Queued one-shot presses, in the order they happened.
  const intents = [];
  const intent = (type) => intents.push({ type });

  // -------------------------------------------------------------------------
  // The start card.
  // -------------------------------------------------------------------------

  startEl.addEventListener('pointerdown', () => startEl.classList.add('hidden'));

  // Browser gestures that would otherwise steal a drag from the view: long-press
  // callouts, right-click menus and two-finger page zoom.
  addEventListener('contextmenu', (e) => e.preventDefault());
  addEventListener('dblclick', (e) => e.preventDefault(), { passive: false });
  document.addEventListener('gesturestart', (e) => e.preventDefault());

  // -------------------------------------------------------------------------
  // Dragging the view, and pinching it.
  //
  // One finger orbiting, two spreading to zoom: the same gesture in both input
  // families, so each family gets its own path rather than one path guessing at
  // the other. A finger that started on a pad never reaches this, because the
  // pads are not inside the canvas.
  // -------------------------------------------------------------------------

  // Contacts dragging the view: 'p<id>' for a mouse or pen, 't<id>' for a finger.
  const active = new Map();
  let lookPrev = null;
  let pinchSpacing = 0;

  const points = () => [...active.values()];

  function spacing() {
    const [a, b] = points();
    if (!a || !b) return 0;
    return Math.hypot(a.x - b.x, a.y - b.y);
  }

  // One place that reads the current set of contacts and turns it into a drag or
  // a zoom, so neither family can disagree with the other about it.
  function sync(allowDrag) {
    const pts = points();
    if (pts.length >= 2) {
      // Two fingers are a zoom, not a look: drop any drag in progress so the view
      // does not swing while they spread.
      const now = spacing();
      if (pinchSpacing > 0 && now > 0) pinch *= now / pinchSpacing;
      pinchSpacing = now;
      lookPrev = null;
      return;
    }
    pinchSpacing = 0;
    const p = pts[0];
    if (!p) {
      lookPrev = null;
      return;
    }
    if (allowDrag && lookPrev) {
      drag = { dx: drag.dx + (p.x - lookPrev.x), dy: drag.dy + (p.y - lookPrev.y) };
    }
    // One finger left after a pinch starts a drag from where it is now.
    lookPrev = { x: p.x, y: p.y };
  }

  const track = (key, x, y) => active.set(key, { x, y });
  const untrack = (key) => {
    active.delete(key);
    sync(false);
  };

  canvas.addEventListener('pointerdown', (e) => {
    if (e.pointerType === 'touch') return; // the touch path below owns fingers
    track('p' + e.pointerId, e.clientX, e.clientY);
    // Touching the world means you are done talking.
    intent('tap-world');
    sync(false);
  });

  addEventListener('pointermove', (e) => {
    const key = 'p' + e.pointerId;
    if (!active.has(key)) return;
    track(key, e.clientX, e.clientY);
    sync(true);
  });

  const pointerGone = (e) => {
    if (active.has('p' + e.pointerId)) untrack('p' + e.pointerId);
  };
  addEventListener('pointerup', pointerGone);
  addEventListener('pointercancel', pointerGone);

  canvas.addEventListener(
    'touchstart',
    (e) => {
      for (const t of e.changedTouches) track('t' + t.identifier, t.clientX, t.clientY);
      if (e.touches.length === 1) intent('tap-world');
      sync(false);
      e.preventDefault();
    },
    { passive: false }
  );

  addEventListener(
    'touchmove',
    (e) => {
      let used = false;
      for (const t of e.changedTouches) {
        const key = 't' + t.identifier;
        if (!active.has(key)) continue;
        track(key, t.clientX, t.clientY);
        used = true;
      }
      if (!used) return;
      sync(true);
      e.preventDefault();
    },
    { passive: false }
  );

  const touchGone = (e) => {
    for (const t of e.changedTouches) {
      if (active.has('t' + t.identifier)) untrack('t' + t.identifier);
    }
  };
  addEventListener('touchend', touchGone);
  addEventListener('touchcancel', touchGone);

  // -------------------------------------------------------------------------
  // Keyboard. Movement keys are read as state; the rest are presses, reported
  // like any other intent. The viewer is built for touch, but a desktop browser
  // and a phone with a keyboard both work rather than half work.
  // -------------------------------------------------------------------------

  addEventListener('keydown', (e) => {
    // While the caret is in the chat bar, keys are text, not controls.
    if (e.target instanceof HTMLInputElement || e.target?.isContentEditable) {
      if (e.code === 'Escape') intent('escape');
      return;
    }
    if (e.code === 'Enter' || e.code === 'NumpadEnter') {
      e.preventDefault();
      intent('chat');
      return;
    }
    if (e.code === 'Space') e.preventDefault();
    if (e.repeat && e.code === 'Space') return;
    keys.add(e.code);

    if (e.code === 'KeyF') intent('fly');
    if (e.code === 'KeyB') intent('bounds');
    if (e.code === 'KeyC' && !e.repeat) intent('crouch');
    if (e.code === 'Space' && !e.repeat) intent('jump');
  });

  addEventListener('keyup', (e) => keys.delete(e.code));
  addEventListener('blur', () => keys.clear());

  // -------------------------------------------------------------------------
  // Screen furniture a phone adds.
  //
  // The soft keyboard shrinks the visual viewport instead of the layout viewport
  // on Android, so everything near the bottom lifts by its height and the view
  // stays playable underneath. --kb is read by the pads, the buttons and the chat
  // bar in style.css.
  // -------------------------------------------------------------------------

  const viewport = window.visualViewport;

  function syncKeyboardInset() {
    const raw = viewport ? Math.round(window.innerHeight - viewport.height - viewport.offsetTop) : 0;
    // Never let a bad measurement shove the controls off the screen: anything
    // over half the viewport is nonsense, not a keyboard.
    const hidden = Number.isFinite(raw) ? clamp(raw, 0, Math.round(window.innerHeight * 0.5)) : 0;
    document.documentElement.style.setProperty('--kb', `${hidden}px`);
  }

  if (viewport) {
    viewport.addEventListener('resize', syncKeyboardInset);
    viewport.addEventListener('scroll', syncKeyboardInset);
  }
  addEventListener('resize', syncKeyboardInset);
  addEventListener('orientationchange', syncKeyboardInset);
  syncKeyboardInset();

  // Some mobile browsers — in-app viewers especially — float the back button,
  // keyboard button, tab counter and address bar *over* the page instead of
  // shrinking it, so they land across the viewer's own controls. Those buttons
  // cannot be moved or drawn over from a page. What the page can do is hand them
  // a strip of their own and make it look like part of the viewer: the space is
  // reserved, painted near-black, and the tool bar sits immediately above it, so
  // the browser's row reads as the bottom row of the same bar. Installed or
  // fullscreen there is no browser, so both reservations are 0.
  const CHROME_TOP = 54;
  const CHROME_BOTTOM = 92;

  function syncBrowserChrome() {
    const standalone =
      matchMedia('(display-mode: standalone)').matches ||
      matchMedia('(display-mode: fullscreen)').matches ||
      navigator.standalone === true;
    const screenHeight = window.screen?.height || 0;
    // A browser that made room for its own chrome leaves the page much shorter
    // than the screen. A page that is nearly screen-height is one being floated
    // over.
    const floated = !standalone && screenHeight > 0 && screenHeight - window.innerHeight < 70;
    document.body.classList.toggle('chrome-overlay', floated);
    const root = document.documentElement.style;
    root.setProperty('--chrome-top', floated ? `${CHROME_TOP}px` : '0px');
    root.setProperty('--chrome-bottom', floated ? `${CHROME_BOTTOM}px` : '0px');
  }

  addEventListener('resize', syncBrowserChrome);
  addEventListener('orientationchange', syncBrowserChrome);
  syncBrowserChrome();

  // -------------------------------------------------------------------------
  // The controls themselves, created last: nothing here runs before the page is
  // ready to take touches.
  // -------------------------------------------------------------------------

  const sticks = createSticks({
    onPress: (name) => {
      // An arrow acts on the press, so one press always does something even if
      // the finger never lifts the way the system expected.
      if (name === 'up' || name === 'down') intent(name);
    },
    onTap: (name) => {
      // A tap on the left pad queues running; a tap on the up arrow in the air
      // gets you flying. Both are the same press, reported as short.
      if (name === 'move') intent('run');
      if (name === 'up') intent('upTap');
    },
  });

  return {
    move: sticks.move,
    look: sticks.look,
    held: sticks.held,
    keys,
    takeDrag() {
      const d = drag;
      drag = { dx: 0, dy: 0 };
      return d;
    },
    takePinch() {
      const p = pinch;
      pinch = 1;
      return p;
    },
    takeIntents() {
      return intents.splice(0);
    },
  };
}
