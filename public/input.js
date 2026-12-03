import { clamp } from './coords.js';

// ---------------------------------------------------------------------------
// The screen interaction layer.
//
// Everything you touch or type lives here, and nothing else does: the two
// sticks, the up and down buttons, dragging the view, pinching, the wheel, the
// keyboard, and the two pieces of screen furniture that exist because of a
// phone — the strip a floating browser chrome takes, and the soft keyboard.
//
// It reports, it does not act. main.js reads the deflection objects, drains the
// intents and decides what a press means, so the gestures can be changed without
// touching the viewer, and the viewer can be reasoned about with no DOM events
// in it at all.
// ---------------------------------------------------------------------------

export function createInput({ canvas, startEl }) {
  // Live state, read every frame.
  const held = new Set(); // 'up' and 'down' while an arrow button is down
  const keys = new Set(); // KeyboardEvent.code while held

  // Per-frame accumulators, drained by the caller.
  let drag = { dx: 0, dy: 0 };
  let pinch = 1; // multiplied into the camera distance; > 1 means closer

  // Queued one-shot presses, in the order they happened.
  const intents = [];
  const intent = (type) => intents.push({ type });

  // -------------------------------------------------------------------------
  // Touch detection. Android first: touch controls are the default on anything
  // with a touchscreen, and a keyboard or mouse adds to them instead of
  // replacing them. `pointer: coarse` only describes the primary pointer, so a
  // tablet with a trackpad attached would be missed; maxTouchPoints catches it.
  // -------------------------------------------------------------------------

  function showTouchControls() {
    document.body.classList.add('touch');
  }

  if (
    navigator.maxTouchPoints > 0 ||
    'ontouchstart' in window ||
    matchMedia('(any-pointer: coarse)').matches ||
    matchMedia('(pointer: coarse)').matches
  ) {
    showTouchControls();
  }

  // Several Android browsers report no touch points at all until something is
  // actually touched, and in-app webviews can hide even that. The first real
  // contact turns the controls on, so a missed detection costs one tap rather
  // than leaving the viewer with no sticks.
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
  // One analogue pad. Writes normalised deflection into an object: x right,
  // y forward, both in [-1, 1]. Each pad tracks its own finger, so both can be
  // held at once and each ignores the other's thumb.
  // -------------------------------------------------------------------------

  function makePad(id, { onTap } = {}) {
    const padEl = document.getElementById(id);
    const knobEl = padEl.querySelector('.knob');
    const out = { x: 0, y: 0 };
    let touchId = null;
    let mouseId = null;

    // A tap is not a drag: down and up in nearly the same place, quickly. The
    // left pad turns that into a press so it can queue running, which means the
    // gesture has to be told apart from a short push of the stick.
    const TAP_MS = 280;
    const TAP_SLOP = 12;
    let tapAt = null;

    const beginTap = (x, y) => {
      tapAt = { x, y, t: performance.now() };
    };

    const endTap = (x, y) => {
      if (!tapAt) return;
      const still = Math.hypot(x - tapAt.x, y - tapAt.y) < TAP_SLOP;
      const quick = performance.now() - tapAt.t < TAP_MS;
      tapAt = null;
      if (still && quick) onTap?.();
    };

    const place = (dx, dy) => {
      const r = padEl.getBoundingClientRect();
      knobEl.style.transform = `translate(calc(-50% + ${dx * r.width * 0.3}px), calc(-50% + ${dy * r.height * 0.3}px))`;
    };

    const apply = (clientX, clientY) => {
      const r = padEl.getBoundingClientRect();
      if (!r.width) return;
      let dx = (clientX - (r.left + r.width / 2)) / (r.width / 2);
      let dy = (clientY - (r.top + r.height / 2)) / (r.height / 2);
      const len = Math.hypot(dx, dy);
      if (len > 1) {
        dx /= len;
        dy /= len;
      }
      out.x = dx;
      out.y = -dy;
      place(dx, dy);
    };

    const hold = () => padEl.classList.add('active');

    const release = () => {
      touchId = null;
      mouseId = null;
      out.x = 0;
      out.y = 0;
      padEl.classList.remove('active');
      place(0, 0);
    };

    // Touch goes through the Touch Events API, not pointer capture: it is the
    // path every Android browser gets right, it keeps tracking a thumb that
    // slides off the ring, and two thumbs are just two identifiers.
    padEl.addEventListener(
      'touchstart',
      (e) => {
        e.preventDefault();
        hold();
        const t = e.changedTouches[0];
        if (touchId === null) {
          touchId = t.identifier;
          beginTap(t.clientX, t.clientY);
        }
        apply(t.clientX, t.clientY);
      },
      { passive: false }
    );

    padEl.addEventListener(
      'touchmove',
      (e) => {
        if (touchId === null) return;
        e.preventDefault();
        for (const t of e.changedTouches) {
          if (t.identifier === touchId) apply(t.clientX, t.clientY);
        }
      },
      { passive: false }
    );

    const endTouch = (e) => {
      for (const t of e.changedTouches) {
        if (t.identifier !== touchId) continue;
        // A cancelled touch is never a tap.
        if (e.type === 'touchend') endTap(t.clientX, t.clientY);
        else tapAt = null;
        release();
      }
    };
    padEl.addEventListener('touchend', endTouch);
    padEl.addEventListener('touchcancel', endTouch);

    // A mouse (desktop testing) drives the same pad through pointer events.
    padEl.addEventListener('pointerdown', (e) => {
      if (e.pointerType === 'touch') return;
      e.preventDefault();
      hold();
      mouseId = e.pointerId;
      beginTap(e.clientX, e.clientY);
      apply(e.clientX, e.clientY);
    });
    addEventListener('pointermove', (e) => {
      if (e.pointerId !== mouseId) return;
      apply(e.clientX, e.clientY);
    });
    for (const type of ['pointerup', 'pointercancel']) {
      addEventListener(type, (e) => {
        if (e.pointerId !== mouseId) return;
        // Mouse testing gets the same tap-to-run as a thumb does.
        if (type === 'pointerup') endTap(e.clientX, e.clientY);
        else tapAt = null;
        release();
      });
    }

    return out;
  }

  // -------------------------------------------------------------------------
  // The two arrow buttons: jump/rise and crouch/descend. What they mean depends
  // on whether you are flying, which this layer does not know, so it reports the
  // press and holds the direction.
  // -------------------------------------------------------------------------

  {
    const el = document.getElementById('btn-up');
    el.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      held.add('up');
      intent('jump');
    });
    const release = () => held.delete('up');
    el.addEventListener('pointerup', release);
    el.addEventListener('pointercancel', release);
    el.addEventListener('pointerleave', release);
  }

  {
    const el = document.getElementById('btn-down');
    el.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      held.add('down');
      intent('down');
    });
    const release = () => held.delete('down');
    el.addEventListener('pointerup', release);
    el.addEventListener('pointercancel', release);
    el.addEventListener('pointerleave', release);
  }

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
  // The pad objects are created last: their handlers reference the intents
  // above, and nothing here runs before the page is ready to take touches.
  // -------------------------------------------------------------------------

  const move = makePad('pad-move', { onTap: () => intent('run') });
  const look = makePad('pad-look');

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
