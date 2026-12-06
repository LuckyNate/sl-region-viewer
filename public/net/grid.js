import { hasSimulator } from './sim.js';
import { createChip } from '../controls/dock.js';

// ---------------------------------------------------------------------------
// The grid.
//
// There are two ways to give the viewer an account, and they end in the same
// place. The login sheet ([login.js](login.js)) is the front door: it asks for a
// grid, a name and a password on the way in. The chip is the other: a URL
//
//   index.html?sim=192.168.1.20:9000&first=&last=&pass=
//
// for a desktop test, and after that the address lives in local storage, typed
// once in the chip and used again on the next launch. Both write one record, so a
// saved account and a typed one are the same account — there is no second copy of
// anything here.
//
// The address is a chip in the world, the map's chip in another corner: the same
// drag and the same docking, by the same rule (controls/dock.js). The chip always
// reads — the address over the account and the state of the connection — and it
// folds open to the form that changes it, so what says whether you are on a grid
// is also what sets one.
//
// The login itself is the grid's: `signIn` posts the viewer's own login document
// and waits for the answer. Which transport posts it depends on the build — the
// app's bridge holds the socket and opens the circuit, a page asks the host to
// post it — and either way the grid is the one authenticating. This module knows
// nothing about the protocol; it hands `createSimLink` a host and the account
// fields, or the host its `/api/login`, and repeats what comes back.
// ---------------------------------------------------------------------------

const KEY = 'sl.viewer.grid';
const ANCHOR = 'rv.grid.anchor';
// The address of a grid of your own — the one the login sheet's third button
// fills ([login.js](login.js)). Kept apart from the record above because it is
// not the account you are logged in as: it is where that account's grid answers.
const MINE = 'sl.viewer.grid.mine';

// An address is a host and port, or the login URI a grid publishes. One field
// either way, because a viewer's login field is one field.
const URL_LIKE = /^https?:\/\//i;

const isGrid = (grid) => !!grid && !!(grid.host || grid.login) && !!grid.first && !!grid.last;

function addressOf(grid) {
  if (!grid) return '';
  if (grid.login) {
    try {
      return new URL(grid.login).host;
    } catch {
      return grid.login;
    }
  }
  return grid.host ? `${grid.host}:${grid.port || 9000}` : '';
}

export function loadGrid() {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return null;
    const grid = JSON.parse(raw);
    return isGrid(grid) ? grid : null;
  } catch {
    return null;
  }
}

export function saveGrid(grid) {
  try {
    localStorage.setItem(KEY, JSON.stringify(grid));
    return true;
  } catch {
    return false;
  }
}

// Your own grid's address, if one has been used. Only ever a string: an address
// is a host and port or a login URI, and an empty one means nothing is remembered
// yet, which the sheet says rather than hiding.
export function loadMine() {
  try {
    return localStorage.getItem(MINE) || '';
  } catch {
    return '';
  }
}

export function saveMine(address) {
  try {
    localStorage.setItem(MINE, String(address || '').trim());
    return true;
  } catch {
    return false;
  }
}

export function createGrid({ link, panel, label, meta }) {
  const form = document.getElementById('gridform');
  const server = document.getElementById('grid-server');
  const first = document.getElementById('grid-first');
  const last = document.getElementById('grid-last');
  const pass = document.getElementById('grid-pass');
  const statusEl = document.getElementById('grid-status');
  const leaveEl = document.getElementById('grid-leave');

  const status = (text) => {
    statusEl.textContent = text;
  };

  function read() {
    const address = server.value.trim();
    const account = { first: first.value.trim(), last: last.value.trim(), passwd: pass.value };
    if (URL_LIKE.test(address)) return { login: address, ...account };
    const [host, port] = address.split(':');
    return { host: (host || '').trim(), port: Number(port) || 9000, ...account };
  }

  // What the chip reads: the address that would be joined, and as whom. One set
  // of words whether the form is folded open or away, so folding never restyles
  // the chip.
  function writeLabel(grid) {
    if (label) label.textContent = addressOf(grid) || 'no grid';
    if (meta) meta.textContent = grid && grid.first ? `${grid.first} ${grid.last}` : 'not set';
  }

  function fill(grid) {
    if (!grid) return;
    server.value = grid.login || (grid.port ? `${grid.host}:${grid.port}` : grid.host || '');
    first.value = grid.first || '';
    last.value = grid.last || '';
    pass.value = grid.passwd || '';
  }

  const folded = () => panel.classList.contains('compact');

  const chip = createChip({
    panel,
    store: ANCHOR,
    // The chip itself folds the form open and away. A press that landed on the
    // form is the form's — a field, a button — and must not fold it under the
    // finger.
    onTap: (target) => {
      if (!folded() && form.contains(target)) return;
      setOpen(folded());
    },
  });

  function setOpen(open) {
    panel.classList.toggle('compact', !open);
    // The chip and the form are different sizes, so a docked chip takes its edge
    // again with the panel it has just become.
    chip.keep();
    // A field that folds away must not keep the keyboard up over the world.
    if (!open && form.contains(document.activeElement)) document.activeElement.blur();
  }

  // The app's login: the bridge posts it and opens the circuit, so the region
  // answers with a handshake when the avatar is in. A refusal arrives as the
  // bridge's error, a login that closes before the handshake as a close — either
  // way the sheet is told, once.
  function viaBridge(cfg) {
    return new Promise((resolve) => {
      let off = () => {};
      const settle = (result) => {
        off();
        resolve(result);
      };
      off = link.on((event) => {
        if (event.type === 'handshake') settle({ ok: true, region: event.name });
        else if (event.type === 'error') settle({ ok: false, message: event.message });
        else if (event.type === 'closed') settle({ ok: false, message: 'the login closed before the region answered' });
      });
      status(`joining ${addressOf(cfg)}…`);
      if (!link.connect(cfg)) settle({ ok: false, message: 'could not start the login' });
    });
  }

  // The page's login: no socket, so the host posts the same document. The answer
  // is the grid's own — who you are, and the region you would have appeared in —
  // with the stand-in still underfoot.
  async function viaHost(cfg) {
    status(`logging in to ${addressOf(cfg)}…`);
    try {
      const response = await fetch('/api/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(cfg),
      });
      const result = await response.json();
      if (!result.ok) {
        status(`refused: ${result.message || `HTTP ${response.status}`}`);
        return result;
      }
      status(
        `logged in — ${result.region || 'the grid'}${result.simIp ? ` ${result.simIp}:${result.simPort}` : ''}`,
      );
      return result;
    } catch (error) {
      status(`login failed: ${error.message}`);
      return { ok: false, message: error.message };
    }
  }

  // One sign-in, whichever door it came through: the sheet's form or this chip's.
  function signIn(grid) {
    const cfg = grid || read();
    if (!cfg.login && !cfg.host) {
      status('an address is needed');
      return Promise.resolve({ ok: false, message: 'an address is needed' });
    }
    if (!cfg.first || !cfg.last) {
      status('first and last are needed');
      return Promise.resolve({ ok: false, message: 'first and last are needed' });
    }
    saveGrid(cfg);
    fill(cfg);
    writeLabel(cfg);
    return hasSimulator() ? viaBridge(cfg) : viaHost(cfg);
  }

  function leave() {
    link.disconnect();
    status('left the region');
  }

  form.addEventListener('submit', (event) => {
    event.preventDefault();
    signIn();
  });
  leaveEl.addEventListener('click', leave);

  // The circuit says what happened; the chip only repeats it.
  link.on((event) => {
    if (event.type === 'handshake') status(`in ${event.name} — logged in`);
    else if (event.type === 'moved') status(`in ${link.status.region || 'the region'}`);
    else if (event.type === 'error') status(`error: ${event.message}`);
    else if (event.type === 'closed') status('not connected');
  });

  function isOpen() {
    return !folded();
  }

  function open() {
    setOpen(true);
  }

  function close() {
    setOpen(false);
  }

  // The tool bar's switch, the same shape as the map's: the thing it turns on is
  // the form, not the chip, so a chip parked out of the way stays where it was
  // put while the button says whether anything is being changed.
  function toggle() {
    setOpen(folded());
  }

  // On launch: the last account this install logged in with, its address shown on
  // the chip either way. The app re-opens the circuit with it, so a phone walks
  // back into the same region; a page leaves the login to the sheet, which is the
  // only door it has, and does not post a password by itself on every reload.
  function resume() {
    const saved = loadGrid();
    if (!saved) return false;
    fill(saved);
    writeLabel(saved);
    if (!hasSimulator()) return false;
    signIn(saved);
    return true;
  }

  writeLabel(loadGrid());

  return {
    signIn,
    leave,
    toggle,
    open,
    close,
    resume,
    fill,
    isOpen,
    hasCircuit: hasSimulator,
    addressOf,
  };
}
