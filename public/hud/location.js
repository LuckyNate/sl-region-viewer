import { contacts } from '../device/contacts.js';

// ---------------------------------------------------------------------------
// The place settings, in the map's long-press menu.
//
// A long press is this viewer's right click, so it is where a setting belongs
// that is not a switch you keep your eye on: the map chip stays a block of
// readouts, and a hold on it offers what you can do about where you are.
//
// Both facts live in agent/place.js; this only writes through to it and reads
// the answer back. The lit row is read from the place rather than remembered from
// the press, so the menu cannot say one thing while the viewer does another.
// ---------------------------------------------------------------------------

export function createLocationControls({ place, agent, hud, onGoHome, root = document.body }) {
  const menu = document.createElement('div');
  menu.id = 'place-menu';
  menu.hidden = true;
  menu.setAttribute('role', 'menu');
  menu.setAttribute('aria-label', 'place');
  root.append(menu);

  let open = false;

  function item(label, { on = false, disabled = false, action }) {
    const b = document.createElement('button');
    b.type = 'button';
    b.textContent = label;
    b.setAttribute('role', 'menuitem');
    if (on) {
      b.classList.add('on');
      b.setAttribute('aria-pressed', 'true');
    }
    if (disabled) {
      b.disabled = true;
      b.setAttribute('aria-disabled', 'true');
    }
    b.addEventListener('click', () => {
      close();
      action();
    });
    return b;
  }

  // Rebuilt on every open rather than kept in step: four rows are cheaper to
  // draw than to synchronise.
  function paint() {
    menu.innerHTML = '';
    menu.append(
      // The one row that moves you now rather than deciding where you start
      // next. There is nothing to go to until a home is marked, so it says that
      // instead of being hidden.
      item(place.home ? 'go home' : 'go home — none set', {
        disabled: !place.home || !onGoHome,
        action: () => onGoHome?.(),
      }),
      item('set home here', {
        action: () => {
          place.setHome(agent);
          hud.toast('home set here');
        },
      }),
      item('start at last place', {
        on: place.startAt === 'last',
        action: () => {
          place.setStart('last');
          hud.toast('start at the last place');
        },
      }),
      // A home that does not exist yet cannot be arrived at, but the row is not
      // hidden either: it is the one that tells you why.
      item(place.home ? 'start at home' : 'start at home — none set', {
        on: place.startAt === 'home',
        disabled: !place.home,
        action: () => {
          place.setStart('home');
          hud.toast('start at home');
        },
      }),
    );
  }

  function show() {
    paint();
    menu.hidden = false;
    open = true;
  }

  function close() {
    if (!open) return;
    open = false;
    menu.hidden = true;
  }

  function toggle() {
    if (open) close();
    else show();
  }

  // A press anywhere but the menu puts it away, the way a context menu closes.
  // The press that opened it came down before it existed, so it cannot close it.
  contacts.on('down', (c) => {
    if (!open) return;
    if (menu.contains(c.target)) return;
    close();
  });

  return {
    show,
    close,
    toggle,
    get open() {
      return open;
    },
  };
}
