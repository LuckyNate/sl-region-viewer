import { clamp } from '../world/coords.js';
import { createControls } from './controls.js';
import { contacts } from '../device/contacts.js';

// ---------------------------------------------------------------------------
// The screen interaction layer.
//
// Everything you can touch or type that is not a pad lives here: dragging the
// view, pinching, and the soft keyboard. The pads and arrow buttons are their
// own module, controls.js.
//
// It reports, it does not act. main.js reads the deflection objects, drains the
// intents and decides what a press means, so a gesture can be changed without
// touching the viewer, and the viewer can be reasoned about with no DOM events
// in it at all. What this layer reports reaches the view only through camera.js:
// turning and zooming are decided there, and nowhere else.
// ---------------------------------------------------------------------------

export function createInput({ canvas, startEl }) {
  // Live state, read every frame. 'up' and 'down' live with the arrows.
  const keys = new Set(); // KeyboardEvent.code while held

  // Per-frame accumulator, drained by the caller.
  let pinch = 1; // multiplied into the camera distance; > 1 means closer

  // Queued one-shot presses, in the order they happened.
  const intents = [];
  const intent = (type) => intents.push({ type });

  // -------------------------------------------------------------------------
  // The start card.
  // -------------------------------------------------------------------------

  // The start card goes away on the first touch of it, whichever event family
  // the phone reports that touch with.
  contacts.on('down', (c) => {
    if (c.target === startEl || startEl.contains?.(c.target)) startEl.classList.add('hidden');
  });

  // Browser gestures that would otherwise steal a drag from the view: long-press
  // callouts, right-click menus and two-finger page zoom.
  addEventListener('contextmenu', (e) => e.preventDefault());
  addEventListener('dblclick', (e) => e.preventDefault(), { passive: false });
  document.addEventListener('gesturestart', (e) => e.preventDefault());

  // -------------------------------------------------------------------------
  // Pinching the view.
  //
  // Two fingers spreading and closing is the only thing the world itself does:
  // it is the zoom, and zooming all the way in is how you reach first person.
  // One finger does not move the camera — that is the right stick's job alone —
  // it only tells the viewer you have stopped talking. A finger that started on a
  // pad never reaches this, because the pads are not inside the canvas.
  // ---------------------------------------------------------------------------

  // The contacts that landed on the view and are still down.
  const onView = new Map();
  let pinchSpacing = 0;

  const points = () => [...onView.values()];

  function spacing() {
    const [a, b] = points();
    if (!a || !b) return 0;
    return Math.hypot(a.x - b.x, a.y - b.y);
  }

  // With two contacts down, how far apart they are is the zoom. Lifting to one,
  // or to none, ends the gesture; a new pair starts a fresh one.
  function sync() {
    if (onView.size >= 2) {
      const now = spacing();
      if (pinchSpacing > 0 && now > 0) pinch *= now / pinchSpacing;
      pinchSpacing = now;
      return;
    }
    pinchSpacing = 0;
  }

  const onCanvas = (c) => c.target === canvas || !!canvas.contains?.(c.target);

  contacts.on('down', (c) => {
    if (!onCanvas(c)) return;
    onView.set(c.id, c);
    // Touching the world means you are done talking.
    intent('tap-world');
    sync();
  });

  contacts.on('move', (c) => {
    if (!onView.has(c.id)) return;
    onView.set(c.id, c);
    sync();
  });

  const viewGone = (c) => {
    if (!onView.delete(c.id)) return;
    sync();
  };
  contacts.on('up', viewGone);
  contacts.on('cancel', viewGone);

  // -------------------------------------------------------------------------
  // Keyboard. Movement keys are read as state; the rest are presses, reported
  // like any other intent. The viewer is built for touch, but a desktop browser
  // and a phone with a keyboard both work rather than half work.
  // -------------------------------------------------------------------------

  addEventListener('keydown', (e) => {
    // While the caret is in the chat bar or the script editor, keys are text,
    // not controls: Space and Enter have to reach the field instead of jumping
    // the avatar and opening chat.
    if (
      e.target instanceof HTMLInputElement ||
      e.target instanceof HTMLTextAreaElement ||
      e.target?.isContentEditable
    ) {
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

  // -------------------------------------------------------------------------
  // The controls themselves, created last: nothing here runs before the page is
  // ready to take touches.
  // ---------------------------------------------------------------------------

  const controls = createControls({
    onPress: (name) => {
      // An arrow acts on the press, so one press always does something even if
      // the finger never lifts the way the system expected.
      if (name === 'up' || name === 'down' || name === 'left' || name === 'right') intent(name);
    },
    onTap: (name) => {
      // A tap on the left pad queues running; a tap on the up arrow in the air
      // gets you flying. Both are the same press, reported as short.
      if (name === 'move') intent('run');
      if (name === 'up') intent('upTap');
    },
  });

  return {
    move: controls.move,
    look: controls.look,
    held: controls.held,
    keys,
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
