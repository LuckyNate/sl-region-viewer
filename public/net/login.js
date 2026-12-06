import { loadGrid, saveGrid } from './grid.js';

// ---------------------------------------------------------------------------
// The login.
//
// A viewer is not open until an account is: the first thing on screen is the
// grid, the name and the password. It is a sheet over the world rather than a
// page of its own, so the app underneath is the same one either way — the world
// is already built behind it and a sign-in only changes whose the visit is.
//
// Two grids are offered, because two is what a viewer offers: OpenSim and
// Second Life. Second Life is greyed out and disabled — its login is a different
// service with its own terms, and nothing here has been pointed at it yet — so
// the sheet lists it, shows it cannot be chosen, and lands on OpenSim.
//
// What the sign-in does depends on what this build has. In the app the login is
// the bridge's: it posts the grid's login document, opens the circuit and stands
// the avatar in the region ([net](net.md)). In a browser there is no socket at
// all, so the host posts the same document and answers with who you are on that
// grid and where you would have appeared; the world under the sheet stays the
// stand-in it was. Both are the grid's own login, not a mock.
//
// The record it writes is the one the grid chip reads ([grid.js](grid.js)), so
// the sheet and the chip are two doors to one account rather than two accounts,
// the same way a URL and the chip already were.
// ---------------------------------------------------------------------------

// The address may be a host and port — what a region's own grid listens on —
// or the login URI a grid publishes, which is what a grid on the internet is
// reached by. One field, because a viewer's login field is one field.
const URL_LIKE = /^https?:\/\//i;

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

function read(server, first, last, pass) {
  const address = server.value.trim();
  const base = { first: first.value.trim(), last: last.value.trim(), passwd: pass.value };
  if (URL_LIKE.test(address)) return { login: address, ...base };
  const [host, port] = address.split(':');
  return { host: (host || '').trim(), port: Number(port) || 9000, ...base };
}

function fill(grid) {
  if (!grid) return null;
  return {
    server: grid.login || (grid.port ? `${grid.host}:${grid.port}` : grid.host || ''),
    first: grid.first || '',
    last: grid.last || '',
    passwd: grid.passwd || '',
  };
}

export function createLogin({ grid, hud }) {
  const sheet = document.getElementById('loginsheet');
  const form = document.getElementById('loginform');
  const server = document.getElementById('login-server');
  const first = document.getElementById('login-first');
  const last = document.getElementById('login-last');
  const pass = document.getElementById('login-pass');
  const go = document.getElementById('login-go');
  const statusEl = document.getElementById('login-status');
  const note = document.getElementById('login-note');
  const offline = document.getElementById('login-offline');
  const sl = document.getElementById('login-grid-secondlife');

  const status = (text) => {
    statusEl.textContent = text;
  };

  let busy = false;

  function show() {
    const saved = loadGrid();
    const values = fill(saved);
    if (values) {
      server.value = values.server;
      first.value = values.first;
      last.value = values.last;
      pass.value = values.passwd;
    }
    sheet.hidden = false;
    // A phone that has just been opened wants the password field only if the
    // rest is already there; otherwise the first thing to type is the address.
    (values && values.server ? pass : server).focus({ preventScroll: true });
  }

  function hide() {
    sheet.hidden = true;
    if (sheet.contains(document.activeElement)) document.activeElement.blur();
  }

  async function signIn() {
    if (busy) return;
    const cfg = read(server, first, last, pass);
    if (!cfg.login && !cfg.host) {
      status('an address is needed');
      server.focus();
      return;
    }
    if (!cfg.first || !cfg.last) {
      status('first and last name are needed');
      (cfg.first ? last : first).focus();
      return;
    }

    busy = true;
    go.disabled = true;
    go.textContent = 'logging in…';
    status(`logging in to ${addressOf(cfg) || 'the grid'}…`);

    const result = await grid.signIn(cfg);

    busy = false;
    go.disabled = false;
    go.textContent = 'log in';

    if (!result.ok) {
      status(result.message || 'the grid refused the login');
      return;
    }

    saveGrid(cfg);
    const who = `${cfg.first} ${cfg.last}`;
    // A login names the place only as a position — the region's own name comes
    // in its handshake, which a page has no circuit to hear. The position is in
    // metres, so it is said the way the viewer names a region everywhere else:
    // the cell it stands in, `1000-1000`.
    const cell =
      result.regionSizeX && result.regionSizeY
        ? `${Math.round(result.regionX / result.regionSizeX)}-${Math.round(result.regionY / result.regionSizeY)}`
        : '';
    const region = result.region || (cell ? `region ${cell}` : '');
    const where = [region, result.simIp && `${result.simIp}:${result.simPort}`].filter(Boolean).join(' at ');
    hide();
    hud.toast(where ? `logged in as ${who} — ${where}` : `logged in as ${who}`);
    if (where && !grid.hasCircuit()) hud.toast('the world under you is still the stand-in');
  }

  form.addEventListener('submit', (event) => {
    event.preventDefault();
    signIn();
  });

  offline.addEventListener('click', () => {
    hide();
    hud.toast('not logged in — the stand-in region');
  });

  // Second Life is listed and cannot be chosen: a disabled button says so by
  // being disabled, and the note says why rather than leaving it a mystery.
  sl.addEventListener('click', (event) => {
    event.preventDefault();
    note.textContent = 'Second Life needs its own login service and TLS, which this build does not speak yet.';
  });

  return { show, hide, signIn, addressOf };
}
