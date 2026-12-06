import { createCircuit } from './lludp.js';

// ---------------------------------------------------------------------------
// The bridge.
//
// The web view cannot open a UDP socket — no browser can — so the socket and the
// login POST live in the Android app, and this is the page's half of the
// conversation. The native side is deliberately dumb: it logs in, holds one UDP
// socket, and hands over raw bytes in both directions. Everything about what
// those bytes mean stays here, in code that can be run and tested without a
// phone.
//
// The native object is `window.SLSim` and has four calls:
//
//   open({ host, port, first, last, passwd })  start a login and open the socket
//   poll()                                     a JSON array of what happened since last time
//   send(base64)                               bytes out to the simulator
//   close()                                    stop
//
// poll() returns events, and returning them rather than pushing them is on
// purpose: a page that is busy or in the background cannot lose a packet to a
// missed callback, it just catches up on the next frame.
//
// Events from the native side:
//   { type: 'login',  agentId, sessionId, circuitCode, simIp, simPort }
//   { type: 'datagram', data }        one packet, base64
//   { type: 'error', message }
//   { type: 'closed' }
// ---------------------------------------------------------------------------

const BASE64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';

function toBase64(bytes) {
  if (typeof btoa === 'function') {
    let binary = '';
    for (let i = 0; i < bytes.length; i++) binary += String.fromCharCode(bytes[i]);
    return btoa(binary);
  }
  let out = '';
  for (let i = 0; i < bytes.length; i += 3) {
    const a = bytes[i];
    const b = bytes[i + 1];
    const c = bytes[i + 2];
    const triple = (a << 16) | ((b || 0) << 8) | (c || 0);
    out += BASE64[(triple >> 18) & 63] + BASE64[(triple >> 12) & 63];
    out += b === undefined ? '=' : BASE64[(triple >> 6) & 63];
    out += c === undefined ? '=' : BASE64[triple & 63];
  }
  return out;
}

function fromBase64(text) {
  if (typeof atob === 'function') {
    const binary = atob(text);
    const out = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) out[i] = binary.charCodeAt(i);
    return out;
  }
  const clean = text.replace(/[^A-Za-z0-9+/]/g, '');
  const out = new Uint8Array((clean.length * 3) >> 2);
  let at = 0;
  for (let i = 0; i < clean.length; i += 4) {
    const n =
      (BASE64.indexOf(clean[i]) << 18) |
      (BASE64.indexOf(clean[i + 1]) << 12) |
      ((BASE64.indexOf(clean[i + 2]) & 63) << 6) |
      (BASE64.indexOf(clean[i + 3]) & 63);
    out[at++] = (n >> 16) & 255;
    if (clean[i + 2] !== undefined) out[at++] = (n >> 8) & 255;
    if (clean[i + 3] !== undefined) out[at++] = n & 255;
  }
  return out.subarray(0, at);
}

export const hasSimulator = () => typeof globalThis.SLSim !== 'undefined';

// One link: a circuit, the native socket under it, and the events both of them
// produce. `on` is the only thing the rest of the viewer has to learn.
export function createSimLink({ bridge = globalThis.SLSim, log = (...args) => console.log(...args) } = {}) {
  const listeners = new Set();
  const status = { connected: false, agentId: null, region: null, lastError: null, avatar: null, appearance: 0 };

  const transport = {
    send(bytes) {
      try {
        bridge?.send(toBase64(bytes));
      } catch (err) {
        log('[net] could not send', err.message);
      }
    },
  };

  const circuit = createCircuit({
    transport,
    emit(event) {
      if (event.type === 'handshake') status.region = event.name;
      if (event.type === 'appearance') status.appearance = event.serial;
      if (event.type === 'object' && event.self) status.avatar = event;
      for (const fn of listeners) fn(event);
    },
  });

  function on(fn) {
    listeners.add(fn);
    return () => listeners.delete(fn);
  }

  // The account is the simulator's, not the viewer's: host, port and the three
  // login fields are all this needs.
  function connect({ host, port, first, last, passwd }) {
    if (!bridge) {
      log('[net] this build has no simulator bridge (it runs in the browser, not the app)');
      return false;
    }
    if (!host || !first || !last) {
      log('[net] connect needs host, first and last');
      return false;
    }
    bridge.open(JSON.stringify({ host, port: port || 9000, first, last, passwd: passwd || '' }));
    return true;
  }

  function disconnect() {
    circuit.stop();
    try {
      bridge?.close();
    } catch (err) {
      log('[net] close failed', err.message);
    }
    status.connected = false;
  }

  // Once a frame, from the viewer's own loop: take whatever the native side has
  // collected and give the circuit its turn.
  function update(time = Date.now()) {
    if (bridge) {
      let events = [];
      try {
        const raw = bridge.poll();
        if (raw) events = JSON.parse(raw);
      } catch (err) {
        log('[net] poll failed', err.message);
      }
      for (const event of events) {
        if (event.type === 'login') {
          status.connected = true;
          status.agentId = event.agentId;
          log(`[net] logged in as ${event.agentId}, circuit ${event.circuitCode}`);
          circuit.start(event);
        } else if (event.type === 'datagram') {
          circuit.datagram(fromBase64(event.data));
        } else if (event.type === 'error') {
          status.lastError = event.message;
          log('[net]', event.message);
          for (const fn of listeners) fn({ type: 'error', message: event.message });
        } else if (event.type === 'closed') {
          status.connected = false;
          for (const fn of listeners) fn({ type: 'closed' });
        }
      }
    }
    circuit.tick(time);
  }

  return { on, connect, disconnect, update, status, circuit, transport };
}
