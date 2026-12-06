# net — the grid

The viewer up to here has been a world of its own: a region generated at build
time, a body walking on terrain, everything invented. This system is the part
that stops inventing. It logs in to a grid, opens the circuit, and stands an
avatar in a real region.

## The login

The viewer opens on a sheet that asks for a grid, a name and a password, because
a viewer is not open until an account is ([login.js](../public/net/login.js)).
Two grids are offered: **OpenSim**, which is what this build speaks to, and
**Second Life**, listed and disabled — its login is another service, with its own
terms and its own TLS, and nothing here has been pointed at it yet. The sheet is
over a world that is already built, so leaving it unsigned-in is a door too: the
stand-in region needs no grid.

### Where an account comes from

A viewer cannot make one. Every grid's accounts are made by the grid, on its own
website, by a form somebody fills in and an email they confirm — there is no
login-service call that creates an avatar, in OpenSim or anywhere else. So the
sheet carries the two things a person with no account needs: a grid that will
take them today, and the page that takes them. **Neverworld**
(`hg.neverworldgrid.com:8002`) and **ZetaWorlds** (`login.zetaworlds.com:80`) are
one tap each to fill in, and the line under the address becomes the link to
their sign-up page for whichever of the two is in it. A grid this build has no
page for gets no link: a link to the wrong grid's sign-up is worse than none.

The third button is **SteezLand**, a private OpenSim run by its owner, and it is
the one address here that is deliberately not written down: nobody else has it.
The button fills whatever address was last used with it — typed into the field by
hand, kept after a login with it worked, so a typo is not what the next tap hands
back — and until something has been kept it says so and puts the cursor in the
field. A private grid makes its accounts at its own console (`create user`), not
on a website, so there is no sign-up link under it either. It is kept in its own
record, `sl.viewer.grid.mine`, apart from the account in `sl.viewer.grid`: one is
where your grid answers, the other is who you are on it.

That link is the only thing on the sheet that leaves the viewer. In the app,
`shouldOverrideUrlLoading` in `MainActivity` hands anything outside `appassets`
to the phone's browser, where a half-filled sign-up survives the viewer being
backgrounded; in a page it is an ordinary new tab. Nothing here writes an
account and nothing keeps the password: it goes to the grid.

OSgrid is deliberately absent. Its registration has been closed since October
and the grid shuts down at the end of 2026, so pointing anybody at it would be
pointing them at a door that is already shut.

The sheet is one field per line — the address, the first name, the last name, the
password — so every field is full width under a thumb. Side by side, two name
fields on a phone are narrower than the words that go in them.

The address is a host and port — what a region's own grid listens on — or the
login URI a grid publishes, because that is what a grid on the internet is
reached by. Either way the login is the grid's own: the viewer's LLSD document,
posted to the grid, answered with `login` true or with the grid's refusal.

- **In the app** the bridge posts it (`android/…/net/SimBridge.kt`) and opens the
  circuit, so a good login ends with the avatar standing in the region and the
  region's own handshake as the confirmation.
- **In a page** there is no socket at all, so `POST /api/login` on the host posts
  the same document — the same fields, the same `application/llsd+xml` — and
  answers with who you are on that grid and where you would have appeared. The
  account is the grid's; the world under the sheet stays the stand-in.
- **The place has no name here.** A login reply names the region only as a
  position (`region_x`, `region_y`); the region's name arrives in the handshake,
  which a page has no circuit to hear, so the sheet says `region 1000-1000` where
  the app says the region's name.

What the grid says is what is shown: a wrong password on the test region comes
back `Could not authenticate your avatar`, and a second login while the first
still holds presence comes back `You appear to be already logged in`. Nothing in
this path invents an answer.

Whatever is typed is written to one record (`sl.viewer.grid`), which is the record
the grid chip reads — so the sheet and the chip are two doors to one account, the
same way a URL and the chip already were.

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

## The grid chip

A region is given to the viewer one of two ways, and both end in the same place:

```
index.html?sim=192.168.1.20:9000&first=Test&last=Resident&pass=testpass
```

is the desktop way in, and **grid** in the tool bar is the phone's.

The address is not a sheet over the bottom of the screen: it is a chip in the
world, the map's chip in another corner ([hud](hud.md)). Its **connect** is the
same sign-in the login sheet makes — the bridge's in the app, the host's in a
page — so a chip can log in as well as read who is logged in. It reads `host:port`
over the account it would join as, with the state of the connection underneath,
so the thing that says whether you are on a grid is also the thing you set one
on. A tap folds the form open under those readouts — the region as `host:port`,
first, last, password, **connect** and **leave** — and a tap that is not on the
form folds it away again; dragging it moves it, and letting go within a thumb's
width of an edge or a corner docks it there, by the chip rule the map obeys too
([controls](controls.md)), remembered on the device under the chip's own key.
The **grid** button in the tool bar is the switch on the form, lit while it is
open, so a chip parked out of the way stays where it was put and nothing gets
changed under a thumb that meant to walk.

Either route — typed here or handed in by the URL — writes the same record, so
the next launch, which on a phone has no query string at all, rejoins the same
region instead of opening on the stand-in.

Open the app in a browser and there is no `SLSim`: the chip's **connect** goes to
the host instead, which posts the login and answers with the account, and the
offline region carries on under it as before.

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
