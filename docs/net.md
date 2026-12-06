# net — the grid

The viewer up to here has been a world of its own: a region generated at build
time, a body walking on terrain, everything invented. This system is the part
that stops inventing. It logs in to a grid, opens the circuit, and stands an
avatar in a real region.

## The split, and why

A viewer talks to a simulator two ways: a login over HTTP, then a UDP
conversation called the circuit. Neither is possible from a web view — a page has
no UDP socket at all, and the login reply has no CORS header — so the socket and
the login live in the Android app, and the protocol lives here.

```
public/net/lludp.js   the protocol: packets, message numbers, the circuit
public/net/sim.js     the page's half of the bridge: base64, poll, dispatch
android/…/net/SimBridge.kt   the native half: login POST, one UDP socket
```

The native half is deliberately narrow — log in, hold a socket, move bytes —
because the part that can be wrong in interesting ways is the protocol, and
`public/net/lludp.js` is code that runs in node as well as in the WebView. Every
claim below about the circuit was checked by running that same file against a
test region over a real socket.

## The bridge

`window.SLSim` is the native object, added in `MainActivity`. Four calls:

| call | what it does |
| --- | --- |
| `open({host, port, first, last, passwd})` | start the login and the socket; returns at once |
| `poll()` | a JSON array of everything that has happened since the last call |
| `send(base64)` | one packet out to the simulator |
| `close()` | stop and release the socket |

and four kinds of event come back out of `poll()`:

```js
{ type: 'login',  agentId, sessionId, circuitCode, simIp, simPort }
{ type: 'datagram', data }        // one packet, base64
{ type: 'error', message }
{ type: 'closed' }
```

The page polls instead of being called back. A callback from a background
thread into a WebView that is busy, paused, or reloading is a packet lost; a
queue that is drained once a frame just catches up. It also keeps the bridge
free of threading rules that would be easy to get wrong and hard to test.

`createSimLink()` in `public/net/sim.js` is the only thing the rest of the viewer
knows about. It turns each `datagram` event back into a `Uint8Array`, feeds it to
the circuit, and calls `update()` once a frame, which is when the circuit does
its timed work — nothing in `lludp.js` sets a timer of its own.

## The wire

Everything here is from the grid's message template, not from memory, because
guessing these is how a viewer ends up talking to itself:

```
header   flags | sequence (4, big-endian) | extra header length
flags    0x80 zerocoded, 0x40 reliable, 0x20 resent, 0x10 appended acks
number   Fixed FFFFFFxx | Low FFFFxxxx | Medium FFxx | High xx
body     little-endian
```

Runs of zero bytes are compressed as `00 <count>`, and a reliable packet is
resent by the simulator until it is acknowledged, so every one of them goes back
as `PacketAck`.

The messages that matter to open a circuit and stand a body in it:

| message | number | sent by |
| --- | --- | --- |
| `UseCircuitCode` | Low 3 | viewer |
| `CompleteAgentMovement` | Low 249 | viewer |
| `AgentUpdate` | High 4 | viewer, every 700 ms |
| `AgentSetAppearance` | Low 84 | viewer |
| `RegionHandshake` | Low 148 | simulator |
| `RegionHandshakeReply` | Low 149 | viewer |
| `AgentMovementComplete` | Low 250 | simulator |
| `ObjectUpdate` | High 12 | simulator |
| `LogoutRequest` | Low 252 | viewer |

Two of these were wrong the first time and the region was very clear about it:
the ping pair is **High** 1 and 2, not Low, so `StartPingCheck` arrived and was
never answered; and the region name in `RegionHandshake` counts its own NUL
terminator, so it came through as `"Test Region\u0000"`. Both are fixed, and the
circuit now answers pings for as long as it is open.

Leaving properly matters as much as arriving: a circuit that is dropped without
a `LogoutRequest` leaves the body in the region until the simulator times it out,
and the same account cannot log back in until it does.

## The body

A region does not treat an arrival as a person until the client has said what the
body looks like, and the message that does it is the one that is easy to get
wrong by name: `AvatarAppearance` travels *from* the simulator *to* a viewer. A
viewer describes itself with `AgentSetAppearance` (Low 84), and that is what this
sends.

- **When.** It goes out as soon as `RegionHandshake` is answered, before
  `CompleteAgentMovement`, because that is when the simulator validates baked
  textures. With nothing sent, the arrival died in
  `AvatarFactoryModule.ValidateBakedTextureCache` with a `NullReferenceException`
  that took the rest of `CompleteMovement` with it. It is sent again on
  `AgentMovementComplete`, the way a viewer re-describes itself after arriving.
- **The texture entry.** A `TextureEntry` is eleven fields, each written as the
  value every face gets, the faces that differ, and a zero byte that ends the
  list. The material ID comes last and has no terminator. An avatar in the region's
  default body differs on no face, so the entry is 63 bytes; stopping after the
  bump byte, as the first attempt did, earned `Index was outside the bounds of
  the array` from the simulator.
- **What it says.** Five baked-texture slots — head, upper, lower, eyes, hair —
  each with an all-zero cache ID because no bake has been uploaded; the body's
  size, the 0.45 × 0.6 × 1.9 m the region gives a new avatar; and the shape, as
  218 slider weights.
- **An empty array is not "no opinion".** The simulator copies whatever it is
  given straight over the shape it holds, so the first version of this — sending
  no visual params — left the avatar with a zero-length shape. The region's own
  avatar database showed it plainly: a stored appearance of 0 bytes, where an
  avatar in the default body has 218. The message now carries the real set: the
  218 weights of Second Life's default avatar, which are exactly the numbers
  OpenSim's own `SetDefaultParams` holds, and the same shape this viewer's rig is
  built to (its joints are the default avatar's proportions, 1.72 m to the eyes).
  A body of your own needs sliders to move and an inventory to dress it; neither
  exists here yet.

The region's log is the proof: `[AVFACTORY]: Received texture update for Test
Resident` on each send, `CompleteMovement` finishing instead of failing, and no
exception.

## The grid panel

A region is given to the viewer one of two ways, and both end in the same place:

```
index.html?sim=192.168.1.20:9000&first=Test&last=Resident&pass=testpass
```

is the desktop way in, and **grid** in the tool bar is the phone's. The panel
takes the region as `host:port` and the three account fields, connects, and keeps
the whole thing in local storage. Either route writes the same record, so the
next launch — which on a phone has no query string at all — rejoins the same
region instead of opening on the stand-in.

Open the app in a browser and there is no `SLSim`: the panel says the address
was saved and the offline region carries on as before.

## What it does not do

- No body of its own: what goes to the region is the default body — empty baked
  slots and no slider values — so the region knows a body is standing there, but
  not one this viewer made. Wearables, an appearance editor and uploaded baked
  textures are the next step, and they need an inventory the viewer does not have
  yet.
- No textures, meshes or other avatars' movement: `ObjectUpdate` is read only as
  far as the head of the first object — who it is, what shape, where it stands.
  Everything after that is left on the wire.
- No chat, no inventory over the circuit, no movement from the simulator: the
  body's position is what the local simulation says, pushed out every 700 ms.
  It is a presence, not yet a shared one.
- The native half has not been compiled or run on a device. It needs the
  Android build in `.github/workflows/android.yml`, and a region the phone can
  reach on its own network.
- The login is plain HTTP (`android:usesCleartextTraffic` is on), which is what
  a LAN region speaks. A grid over the internet needs TLS handling before it
  should be pointed at one.
