// ---------------------------------------------------------------------------
// The circuit: Second Life's UDP protocol, the part that puts a body in a region.
//
// A viewer logs in over HTTP, is handed a circuit code, and then speaks UDP to
// the simulator. That conversation is this file: the six-byte packet header, the
// message numbers, the little-endian bodies, the zero-run compression, and the
// handful of messages that open a circuit and stand an avatar in a region.
//
// It knows nothing about sockets. A transport is handed in — one function that
// sends bytes and a call to `datagram` for each one that arrives — so the same
// code runs in the app over the Android bridge and in node over a real socket.
// That is what makes it testable without a phone.
//
// Layouts are from the viewer's message template, not from memory:
//   header   flags | sequence (4, big-endian) | extra length
//   flags    0x80 zerocoded, 0x40 reliable, 0x20 resent, 0x10 appended acks
//   number   Fixed FFFFFFxx, Low FFFFxxxx, Medium FFxx, High xx
//   body     little-endian
// ---------------------------------------------------------------------------

// Numbers straight out of the message template; the frequency is what decides
// how many bytes the number takes, so these cannot be guessed. The ping pair is
// High, not Low, and the object messages are High 12 to 16 in order — getting
// either wrong means the simulator talks and the viewer never hears it.
export const MSG = {
  startPingCheck: 0x01,
  completePingCheck: 0x02,
  useCircuitCode: 0xffff0003,
  agentUpdate: 0x04,
  // The body itself. Note the name: AvatarAppearance is what the simulator
  // sends *to* a viewer; the message a viewer sends is AgentSetAppearance.
  agentSetAppearance: 0xffff0054,
  objectUpdate: 0x0c,
  objectUpdateCompressed: 0x0d,
  objectUpdateCached: 0x0e,
  improvedTerseObjectUpdate: 0x0f,
  killObject: 0x10,
  regionHandshake: 0xffff0094,
  regionHandshakeReply: 0xffff0095,
  completeAgentMovement: 0xffff00f9,
  agentMovementComplete: 0xffff00fa,
  logoutRequest: 0xffff00fc,
  packetAck: 0xfffffffb,
};

const NAMES = new Map(Object.entries(MSG).map(([name, num]) => [num, name]));

// The avatar's pcode: what an ObjectUpdate says when the object is a person.
export const PCODE_AVATAR = 47;

// ---------------------------------------------------------------- primitives

const enc = new TextEncoder();

export function uuidBytes(hex) {
  const clean = String(hex).replace(/[^0-9a-f]/gi, '');
  const out = new Uint8Array(16);
  for (let i = 0; i < 16; i++) out[i] = parseInt(clean.slice(i * 2, i * 2 + 2), 16) || 0;
  return out;
}

export function uuidText(bytes, offset = 0) {
  const hex = [...bytes.subarray(offset, offset + 16)].map((b) => b.toString(16).padStart(2, '0')).join('');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

export const sameUuid = (a, b) =>
  String(a).replace(/[^0-9a-f]/gi, '').toLowerCase() === String(b).replace(/[^0-9a-f]/gi, '').toLowerCase();

const concat = (parts) => {
  const total = parts.reduce((n, p) => n + p.length, 0);
  const out = new Uint8Array(total);
  let at = 0;
  for (const p of parts) {
    out.set(p, at);
    at += p.length;
  }
  return out;
};

const u8 = (v) => Uint8Array.of(v & 0xff);

function u32(v) {
  const out = new Uint8Array(4);
  new DataView(out.buffer).setUint32(0, v >>> 0, true);
  return out;
}

function u16(v) {
  const out = new Uint8Array(2);
  new DataView(out.buffer).setUint16(0, v >>> 0, true);
  return out;
}

function f32(v) {
  const out = new Uint8Array(4);
  new DataView(out.buffer).setFloat32(0, v || 0, true);
  return out;
}

const v3 = (x, y, z) => concat([f32(x), f32(y), f32(z)]);
// An LLQuaternion on the wire is three floats; w comes back from them.
const quat = (x, y, z) => concat([f32(x), f32(y), f32(z)]);

// --------------------------------------------------------------- the header

function messageNumber(num) {
  if (num >= 0xfffffffa) return Uint8Array.of(0xff, 0xff, 0xff, num & 0xff);
  if (num >= 0xffff0000) return Uint8Array.of(0xff, 0xff, (num >> 8) & 0xff, num & 0xff);
  if (num >= 0xff00) return Uint8Array.of(0xff, num & 0xff);
  return Uint8Array.of(num & 0xff);
}

export function encodePacket(num, body, sequence, flags = 0x40) {
  const head = new Uint8Array(6);
  head[0] = flags;
  new DataView(head.buffer).setUint32(1, sequence >>> 0, false);
  head[5] = 0;
  return concat([head, messageNumber(num), body]);
}

// Runs of zero bytes are stored as 0x00 followed by how many of them.
export function unzerocode(input) {
  const out = [];
  for (let i = 0; i < input.length; i++) {
    if (input[i] === 0) {
      const run = input[++i] || 0;
      for (let k = 0; k < run; k++) out.push(0);
    } else out.push(input[i]);
  }
  return Uint8Array.from(out);
}

export function decodePacket(bytes) {
  const flags = bytes[0];
  const sequence = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength).getUint32(1, false);
  const extra = bytes[5];
  let body = bytes.subarray(6 + extra);
  if (flags & 0x80) body = unzerocode(body);

  let num;
  let rest;
  if (body[0] === 0xff && body[1] === 0xff && body[2] === 0xff) {
    num = (0xffffff00 | body[3]) >>> 0;
    rest = body.subarray(4);
  } else if (body[0] === 0xff && body[1] === 0xff) {
    num = (0xffff0000 | (body[2] << 8) | body[3]) >>> 0;
    rest = body.subarray(4);
  } else if (body[0] === 0xff) {
    num = (0xff00 | body[1]) >>> 0;
    rest = body.subarray(2);
  } else {
    num = body[0];
    rest = body.subarray(1);
  }
  return { flags, sequence, number: num, name: NAMES.get(num) || `msg ${num}`, body: rest };
}

// The head of the first object in an ObjectUpdate: who it is, what it is, and
// where it stands. The rest of the record — textures, name values, particles —
// is left on the wire until there is something to draw it with.
export function firstObject(body) {
  const view = new DataView(body.buffer, body.byteOffset, body.byteLength);
  let at = 10; // RegionHandle (U64) + TimeDilation (U16)
  const count = body[at++];
  if (!count) return null;
  const localId = view.getUint32(at, true);
  at += 4;
  at += 1; // State
  const fullId = uuidText(body, at);
  at += 16;
  at += 4; // CRC
  const pcode = body[at++];
  at += 2; // Material, ClickAction
  const scale = [view.getFloat32(at, true), view.getFloat32(at + 4, true), view.getFloat32(at + 8, true)];
  at += 12;
  const blockLength = body[at++]; // ObjectData, Variable 1
  const position = [view.getFloat32(at, true), view.getFloat32(at + 4, true), view.getFloat32(at + 8, true)];
  return { count, localId, fullId, pcode, scale, position, blockLength };
}

// ---------------------------------------------------------------- appearance

// A TextureEntry is written one field at a time, and every field has the same
// shape: the value every face gets unless something says otherwise, then a zero
// byte that ends the list of faces that differ. An avatar wearing the region's
// default body differs on no face at all, so each field is its default plus
// that zero byte — 63 bytes, and the same 63 however many faces the body has.
//
// All eleven fields, in the order the table above names them: the material ID
// is last and is the one field without a terminator, which is why a viewer that
// stops after the bump byte is rejected by the parser rather than misread.
//
// The colour field is stored as 255 - channel, so white is four zero bytes; the
// repeat fields are 1.0, and everything else is zero.
export function defaultTextureEntry() {
  const field = (value) => concat([value, u8(0)]);
  return concat([
    field(new Uint8Array(16)), // texture: the all-zero UUID, whatever the region dresses it in
    field(new Uint8Array(4)), // colour, stored as 255 - channel per component
    field(f32(1)), // repeat U
    field(f32(1)), // repeat V
    field(new Uint8Array(2)), // offset U
    field(new Uint8Array(2)), // offset V
    field(new Uint8Array(2)), // rotation
    field(u8(0)), // bump, shiny, fullbright
    field(u8(0)), // media flags
    field(u8(0)), // glow
    new Uint8Array(16), // material ID, and no terminator after it
  ]);
}

// The shape: 218 slider positions, one byte each, in the order the grid's visual
// params are numbered. These are Second Life's own default-avatar weights — the
// same 218 numbers the simulator's own `SetDefaultParams` holds, and the ones the
// library's default shape, skin, hair and eyes add up to.
//
// They matter because an empty array is not "no opinion": the simulator copies it
// over its defaults, so a client that sends nothing leaves the avatar with no
// shape at all. Sending the real set is what keeps the body whole, and it is what
// this viewer's own rig is built to — its joints are the default avatar's
// proportions, 1.72 m to the eyes.
const VISUAL_PARAMS = [
  33, 61, 85, 23, 58, 127, 63, 85, 63, 42, 0, 85, 63, 36, 85, 95, 153, 63, 34, 0,
  63, 109, 88, 132, 63, 136, 81, 85, 103, 136, 127, 0, 150, 150, 150, 127, 0, 0, 0, 0,
  0, 127, 0, 0, 255, 127, 114, 127, 99, 63, 127, 140, 127, 127, 0, 0, 0, 191, 0, 104,
  0, 0, 0, 0, 0, 0, 0, 0, 0, 145, 216, 133, 0, 127, 0, 127, 170, 0, 0, 127,
  127, 109, 85, 127, 127, 63, 85, 42, 150, 150, 150, 150, 150, 150, 150, 25, 150, 150, 150, 0,
  127, 0, 0, 144, 85, 127, 132, 127, 85, 0, 127, 127, 127, 127, 127, 127, 59, 127, 85, 127,
  127, 106, 47, 79, 127, 127, 204, 2, 141, 66, 0, 0, 127, 127, 0, 0, 0, 0, 127, 0,
  159, 0, 0, 178, 127, 36, 85, 131, 127, 127, 127, 153, 95, 0, 140, 75, 27, 127, 127, 0,
  150, 150, 198, 0, 0, 63, 30, 127, 165, 209, 198, 127, 127, 153, 204, 51, 51, 255, 255, 255,
  204, 0, 255, 150, 150, 150, 150, 150, 150, 150, 150, 150, 150, 0, 150, 150, 150, 150, 150, 0,
  127, 127, 150, 150, 150, 150, 150, 150, 150, 150, 0, 0, 150, 51, 132, 150, 150, 150,
];

// RegionHandshake: RegionFlags U32, SimAccess U8, then a length-prefixed name.
export function readHandshake(body) {
  const view = new DataView(body.buffer, body.byteOffset, body.byteLength);
  const flags = view.getUint32(0, true);
  const access = body[4];
  const nameLength = body[5];
  // The length counts the terminator, so the name arrives with a trailing NUL.
  const name = new TextDecoder().decode(body.subarray(6, 6 + nameLength)).replace(/\0+$/, '');
  return { flags, access, name };
}

// ----------------------------------------------------------------- the circuit

// How often the viewer tells the simulator where it is, and how long after
// opening the circuit it asks to be placed in the region.
const AGENT_UPDATE_MS = 700;
const MOVE_AFTER_MS = 700;

export function createCircuit({ transport, emit = () => {}, now = () => Date.now() }) {
  const state = {
    sequence: 1,
    open: false,
    agentId: null,
    sessionId: null,
    circuitCode: 0,
    openedAt: 0,
    movedAt: 0,
    lastUpdateAt: 0,
    appearanceSerial: 0,
    acks: [],
    handshake: null,
    avatar: null,
    seen: new Map(),
    position: { x: 128, y: 128, z: 25 },
    heading: 0,
  };

  const send = (num, body, flags = 0x40) => {
    transport.send(encodePacket(num, body, state.sequence++, flags));
  };

  // A reliable packet is one the simulator will keep resending until it is
  // acknowledged, so every one of them is answered.
  function ack(sequence) {
    state.acks.push(sequence);
  }

  function flushAcks() {
    if (!state.acks.length) return;
    const ids = state.acks.splice(0, 250);
    const body = concat([u8(ids.length), ...ids.map(u32)]);
    send(MSG.packetAck, body, 0);
  }

  function start({ agentId, sessionId, circuitCode }) {
    Object.assign(state, { agentId, sessionId, circuitCode, open: true, openedAt: 0, movedAt: 0, lastUpdateAt: 0 });
    send(MSG.useCircuitCode, concat([u32(circuitCode), uuidBytes(sessionId), uuidBytes(agentId)]));
    emit({ type: 'circuit', state: 'opening' });
  }

  function stop() {
    if (!state.open) return;
    // A circuit dropped without asking leaves the body standing in the region
    // until the simulator times it out, and the same account cannot log back in
    // until it does. Saying goodbye is part of leaving.
    if (state.agentId && state.sessionId) {
      send(MSG.logoutRequest, concat([uuidBytes(state.agentId), uuidBytes(state.sessionId)]));
    }
    state.open = false;
    emit({ type: 'circuit', state: 'closed' });
  }

  function setAgent({ x, y, z, heading }) {
    if (Number.isFinite(x)) state.position.x = x;
    if (Number.isFinite(y)) state.position.y = y;
    if (Number.isFinite(z)) state.position.z = z;
    if (Number.isFinite(heading)) state.heading = heading;
  }

  function agentUpdate() {
    send(
      MSG.agentUpdate,
      concat([
        uuidBytes(state.agentId),
        uuidBytes(state.sessionId),
        quat(0, 0, 0), // body rotation; the sim turns the body to the heading
        quat(0, 0, 0), // head rotation
        u8(0), // State: nothing pressed
        v3(state.position.x, state.position.y, state.position.z),
        v3(1, 0, 0),
        v3(0, 1, 0),
        v3(0, 0, 1),
        f32(64), // draw distance
        u32(0), // ControlFlags
        u8(0),
      ])
    );
  }

  // The five places a body's baked textures live: head, upper, lower, eyes and
  // hair. A viewer that has uploaded no bakes still names them, with an all-zero
  // cache ID, so the simulator knows which slots it is being told about.
  const BAKE_FACES = [8, 9, 10, 11, 12];
  // The region's own default body, the size OpenSim gives a new avatar.
  const DEFAULT_BODY_SIZE = [0.45, 0.6, 1.9];

  // What the body looks like: a texture entry, the baked slots, and the 218
  // slider weights behind the shape. SerialNum rises with every send, as the
  // template says.
  function setAppearance() {
    if (!state.agentId || !state.sessionId) return false;
    const texture = defaultTextureEntry();
    const wearables = concat(BAKE_FACES.map((index) => concat([new Uint8Array(16), u8(index)])));
    state.appearanceSerial = (state.appearanceSerial + 1) >>> 0;
    send(
      MSG.agentSetAppearance,
      concat([
        uuidBytes(state.agentId),
        uuidBytes(state.sessionId),
        u32(state.appearanceSerial),
        v3(...DEFAULT_BODY_SIZE),
        u8(BAKE_FACES.length),
        wearables,
        u16(texture.length),
        texture,
        u8(VISUAL_PARAMS.length),
        Uint8Array.from(VISUAL_PARAMS),
      ])
    );
    emit({ type: 'appearance', serial: state.appearanceSerial });
    return true;
  }

  function datagram(bytes) {
    const packet = decodePacket(bytes);
    state.seen.set(packet.name, (state.seen.get(packet.name) || 0) + 1);
    if (packet.flags & 0x40) ack(packet.sequence);

    switch (packet.number) {
      case MSG.regionHandshake: {
        const handshake = readHandshake(packet.body);
        state.handshake = handshake;
        emit({ type: 'handshake', ...handshake });
        send(MSG.regionHandshakeReply, concat([uuidBytes(state.agentId), uuidBytes(state.sessionId), u32(0)]));
        // The region already has a presence for this client when it shakes hands,
        // so the body is described now — before CompleteAgentMovement, which is
        // when the simulator checks that it has an appearance to validate.
        setAppearance();
        break;
      }
      case MSG.agentMovementComplete:
        emit({ type: 'moved' });
        // Sent again on arrival, the way a viewer re-describes itself after a
        // teleport or a rebake; the serial makes the second one an update.
        setAppearance();
        break;
      case MSG.objectUpdate: {
        const object = firstObject(packet.body);
        if (!object) break;
        const isAvatar = object.pcode === PCODE_AVATAR;
        if (isAvatar && sameUuid(object.fullId, state.agentId)) state.avatar = object;
        emit({ type: 'object', ...object, avatar: isAvatar, self: isAvatar && sameUuid(object.fullId, state.agentId) });
        break;
      }
      case MSG.startPingCheck:
        send(MSG.completePingCheck, u8(packet.body[0] || 0));
        break;
      default:
        break;
    }
    return packet;
  }

  // Called once a frame by whoever owns the loop: this is where the circuit
  // does its timed work, so nothing here needs a timer of its own.
  function tick(time = now()) {
    if (!state.open) return;
    if (!state.openedAt) {
      state.openedAt = time;
      return;
    }
    // The simulator places the body only when it is asked to, and only after the
    // circuit has been open long enough for the region to have noticed it.
    if (!state.movedAt && time - state.openedAt >= MOVE_AFTER_MS) {
      send(MSG.completeAgentMovement, concat([uuidBytes(state.agentId), uuidBytes(state.sessionId), u32(state.circuitCode)]));
      state.movedAt = time;
      state.lastUpdateAt = time;
    }
    if (state.movedAt && time - state.lastUpdateAt >= AGENT_UPDATE_MS) {
      agentUpdate();
      state.lastUpdateAt = time;
    }
    flushAcks();
  }

  return { state, start, stop, tick, datagram, setAgent, setAppearance };
}
