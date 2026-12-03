import { clamp } from './coords.js';
import { createSticks } from './sticks.js';

// ---------------------------------------------------------------------------
// The screen interaction layer.
//
// Everything you touch or type that is not a stick lives here: dragging the
// view, pinching, the wheel, the keyboard, and the two pieces of screen
// furniture that exist because of a phone — the strip a floating browser chrome
// takes, and the soft keyboard. The sticks and arrow buttons are their own
// module, sticks.js, because they can be got wrong on their own.
//
// It reports, it does not act. main.js reads the deflection objects, drains the
// intents and decides what a press means, so the gestures can be changed without
// touching the viewer, and the viewer can be reasoned about with no DOM events
// in it at all.
// ---------------------------------------------------------------------------

export function createInput({ canvas, startEl }) {
  // Live state, read every frame. 'up' and 'down' live with the sticks.
  const keys = new Set(); // KeyboardEvent.code while held

  // Per-frame accumulators, drained by the caller.
  let drag = { dx: 0, dy: 0 };
  let pinch = 1; // multiplied into the camera distance; > 1 means closer

  // Queued one-shot presses, in the order they happened.
  const intents = [];
  const intent = (type) => intents.push({ type });

  // -------------------------------------------------------------------------
  // When the sticks are not wanted.
  //
  // The sticks are on by default, and that is deliberate: a phone browser that
  // misreports its own capabilities must never end up with no controls at all,
  // which is what "has touch" as the thing that shows them leads to. They are
  // hidden only on a machine that says all at once that it has no touch points,
  // no touch events, a fine pointer and real hover — a desktop.
  // -------------------------------------------------------------------------

  function looksLikeDesktop() {
    return (
      navigator.maxTouchPoints === 0 &&
      !('ontouchstart' in window) &&
      matchMedia('(pointer: fine)').matches &&
      matchMedia('(hover: hover)').matches
    );
  }

  if (looksLikeDesktop()) document.body.classList.add('no-touch');

  // If a touch ever arrives the sticks were wanted after all: take the desktop
  // rule back off, and leave it off.
  const showTouchControls = () => document.body.classList.remove('no-touch');
  addEventListener('touchstart', showTouchControls, { once: true, passive: true });
  addEventListener(
    'pointerdown',
    (e) => {
      if (e.pointerType === 'touch') showTouchControls();
    },
    { passive: true }
  );

  // -------------------------------------------------------------------------
  // The start card.
  // -------------------------------------------------------------------------

  startEl.addEventListener('pointerdown', () => {
    startEl.classList.add('hidden');
  });

  // Browser gestures that would otherwise steal a drag from the view: long-press
  // callouts, right-click menus, two-finger pinch and double-tap zoom.
  addEventListener('contextmenu', (e) => e.preventDefault());
  addEventListener('dblclick', (e) => e.preventDefault(), { passive: false });
  document.addEventListener('gesturestart', (e) => e.preventDefault());

  // -------------------------------------------------------------------------
  // Dragging the view, and pinching it.
  // -------------------------------------------------------------------------

  let dragging = false;
  let lookPrev = null;
  let twoFinger = false;
  let pinchSpacing = 0;

  canvas.addEventListener('pointerdown', (e) => {
    dragging = true;
    lookPrev = { x: e.clientX, y: e.clientY };
    // Touching the world means you are done talking.
    intent('tap-world');
  });

  addEventListener('pointerup', () => {
    dragging = false;
    lookPrev = null;
  });

  addEventListener('pointercancel', () => {
    dragging = false;
    lookPrev = null;
  });

  addEventListener('pointermove', (e) => {
    if (!dragging || !lookPrev || twoFinger) return;
    drag = { dx: drag.dx + (e.clientX - lookPrev.x), dy: drag.dy + (e.clientY - lookPrev.y) };
    lookPrev = { x: e.clientX, y: e.clientY };
  });

  const spacing = (touches) => {
    const [a, b] = touches;
    return Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY);
  };

  canvas.addEventListener(
    'touchstart',
    (e) => {
      if (e.touches.length < 2) return;
      e.preventDefault();
      // Two fingers are a zoom, not a look: drop any drag in progress so the
      // view does not swing while the fingers spread.
      twoFinger = true;
      dragging = false;
      lookPrev = null;
      pinchSpacing = spacing(e.touches);
    },
    { passive: false }
  );

  canvas.addEventListener(
    'touchmove',
    (e) => {
      if (e.touches.length < 2) return;
      e.preventDefault();
      const now = spacing(e.touches);
      if (pinchSpacing > 0 && now > 0) pinch *= now / pinchSpacing;
      pinchSpacing = now;
    },
    { passive: false }
  );

  const endPinch = () => {
    twoFinger = false;
    pinchSpacing = 0;
  };
  canvas.addEventListener('touchend', (e) => {
    if (e.touches.length < 2) endPinch();
  });
  canvas.addEventListener('touchcancel', endPinch);

  // Desktop: the wheel is the same gesture as a pinch, and it is how SL zooms.
  canvas.addEventListener(
    'wheel',
    (e) => {
      e.preventDefault();
      pinch *= Math.exp(-e.deltaY * 0.0018);
    },
    { passive: false }
  );

  // -------------------------------------------------------------------------
  // Keyboard. Movement keys are read as state; the rest are presses, and are
  // reported like any other intent.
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

  addEventListener('keyup', (e) => {
    keys.delete(e.code);
  });

  addEventListener('blur', () => keys.clear());

  // -------------------------------------------------------------------------
  // Screen furniture a phone adds.
  //
  // The soft keyboard shrinks the visual viewport instead of the layout viewport
  // on Android, so everything near the bottom lifts by its height and the view
  // stays playable underneath. --kb is read by the sticks, buttons and chat bar
  // in style.css.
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
  // The sticks are created last: their handlers report through the intents
  // above, and nothing here runs before the page is ready to take touches.
  // -------------------------------------------------------------------------

  const { move, look, held } = createSticks({
    intent: (type) => intent(type),
  });

  return {
    move,
    look,
    held,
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
