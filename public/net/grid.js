import { hasSimulator } from './sim.js';

// ---------------------------------------------------------------------------
// The grid panel.
//
// The circuit can be opened from a URL — `index.html?sim=host:port&first=&last=&pass=`
// — which is fine while a desktop test is driving it and useless on a phone: an
// installed app is launched from the home screen and there is no query string to
// put a region in. So the address lives here instead. Typed once, kept in local
// storage, and used again on the next launch, so opening the app walks back into
// the same region instead of starting on the stand-in.
//
// This module knows nothing about the protocol: it hands `createSimLink` a host
// and the three account fields, and repeats what comes back.
// ---------------------------------------------------------------------------

const KEY = 'sl.viewer.grid';

export function loadGrid() {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return null;
    const grid = JSON.parse(raw);
    return grid && grid.host && grid.first && grid.last ? grid : null;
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

export function createGrid({ link, panel, hud, closeSheets }) {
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
    const [host, port] = server.value.trim().split(':');
    return {
      host: (host || '').trim(),
      port: Number(port) || 9000,
      first: first.value.trim(),
      last: last.value.trim(),
      passwd: pass.value,
    };
  }

  function fill(grid) {
    if (!grid) return;
    server.value = grid.port ? `${grid.host}:${grid.port}` : grid.host;
    first.value = grid.first || '';
    last.value = grid.last || '';
    pass.value = grid.passwd || '';
  }

  // One door to a region, whether the address came from the panel, the URL or
  // local storage, so a saved region and a typed one behave the same.
  function connect(grid) {
    const cfg = grid || read();
    if (!cfg.host || !cfg.first || !cfg.last) {
      status('region, first and last are needed');
      return false;
    }
    saveGrid(cfg);
    fill(cfg);
    if (!hasSimulator()) {
      status('saved — this build has no simulator bridge (a browser has no UDP socket)');
      return false;
    }
    if (!link.connect(cfg)) {
      status('could not start the login');
      return false;
    }
    status(`joining ${cfg.host}…`);
    return true;
  }

  function leave() {
    link.disconnect();
    status('left the region');
  }

  form.addEventListener('submit', (event) => {
    event.preventDefault();
    connect();
  });
  leaveEl.addEventListener('click', leave);

  // The circuit says what happened; the panel only repeats it.
  link.on((event) => {
    if (event.type === 'handshake') status(`in ${event.name} — logging in`);
    else if (event.type === 'moved') status(`in ${link.status.region || 'the region'}`);
    else if (event.type === 'error') status(`error: ${event.message}`);
    else if (event.type === 'closed') status('not connected');
  });

  function open() {
    if (typeof closeSheets === 'function') closeSheets();
    panel.hidden = false;
    status(link.status.connected ? `in ${link.status.region || 'the region'}` : 'not connected');
  }

  function close() {
    panel.hidden = true;
  }

  function toggle() {
    if (panel.hidden) open();
    else close();
  }

  // On launch: the last region this install joined. Nothing is sent when there is
  // none, so a fresh install still opens on the stand-in.
  function resume() {
    const saved = loadGrid();
    if (!saved) return false;
    fill(saved);
    return connect(saved);
  }

  return { connect, leave, toggle, open, close, resume, fill, isOpen: () => !panel.hidden };
}
