# sl-region-viewer

A walkable Second Life region prototype that runs in a phone browser, Android
first, with no bundler and no dependencies. A region of terrain and water with the
stand-ins around it you can walk across, an avatar you can walk, crouch, run or
fly, local chat, a region map, a build mode that places solid prims inside a
region's own limits — 0.01 m to 64 m a side, 256 prims a linkset, all centres
within 64 m of each other — and a save journal that keeps your position between
visits. What you build goes into the region's own objects file, so it is still
there the next time you open the viewer.

It is a prototype of the client a full viewer would grow from: inside the Android
app it can log in to a grid and open the circuit that stands an avatar in a real
OpenSim region, and what is not wired to a simulator yet still runs on the
viewer's own simulation.

## Run it

```bash
npm start
```

Then open <http://localhost:3000>. The first start downloads three.js into
`public/vendor/` and generates the parent region and the eight stand-ins around it
from a seed, so a fresh clone needs nothing but Node 18 or newer.

The app icons are cut from `assets/icon/regionview.png` by `npm run icons`, which
needs Python 3 with Pillow; the Android workflow runs it on every build, so a
release always carries icons made from that one picture.

`npm run regen` throws the region away and draws a new one. `npm run gen` only
creates it if missing.

## The grid

Inside the Android app the viewer speaks the grid's own protocol: one HTTP login,
then the UDP circuit — `UseCircuitCode`, `RegionHandshake`, `AgentSetAppearance`,
`CompleteAgentMovement`, `AgentUpdate`, `PacketAck` — and an avatar stands in a real
region, described to it with the region's default body. A page has no
UDP socket, so the socket and the login are native and everything about the bytes
is in `public/net/`, where it runs in node as well as in the WebView. Given a
region to join:

```
index.html?sim=192.168.1.20:9000&first=Test&last=Resident&pass=testpass
```

On a phone there is no URL to type: **grid** in the tool bar takes the region and
the account, and either way it is remembered, so the next launch walks back into
the same place. [docs/net.md](docs/net.md) says how the two halves talk and what
is still left on the wire. In a browser, where there is no bridge, it says so and
the offline region carries on as before.

## Controls

Touch and keyboard work at the same time, so an Android phone, a tablet with a
keyboard, and a desktop can all drive the same session. Touch is the first-class
one; the keyboard is there for the desktop tests.

| | touch | keyboard and mouse |
| --- | --- | --- |
| walk | left stick | W A S D |
| run | tap the left stick, then move | Shift |
| turn the camera | right stick | — |
| first person | spread two fingers until the camera reaches your eyes | — |
| zoom | pinch | — |
| jump / rise | ↑ | Space |
| crouch on / off | ↓ | C |
| descend (while flying) | ↓ | C |
| fly | fly in the tool bar | F |
| chat | chat in the tool bar | Enter |
| skeleton or skin | skeleton in the tool bar | — |
| region bounds | — | B |

Running is queued, not held: tap the left stick and its ring lights up and reads
RUN, and pushing the stick now runs. Tap it again to walk. Crouch works the same
way: one press crouches, the next stands you up, and the down arrow stays lit
while you are down. Jumping stands you up. Taking off clears the crouch, and up
there the same arrow descends.

The camera is Second Life's default view rather than a shooter camera: it sits
behind the avatar and orbits it, and the right stick is the only thing that moves
it — nothing on the world itself turns the view. Walking goes where the camera
looks, and the body turns to face the way it is going. Its height follows the
crouch, and it lifts off the ground and out of the water instead of clipping
through. The body in front of it is a mesh skinned to Second Life's own rig: shorts, a
shirt with short sleeves, arms and legs that bend at the joints they bend at, and
eyes that point the way you face. It opens on the skeleton rather than the skin:
the same joints drawn as rods and balls, which is the one part of a body that is
really Second Life's, and **skeleton** in the tool bar swaps the two. It moves,
too: the default animations — stand,
walk, run, crouch and fly — are worked out on the bones, so the skin follows them,
the walk keeps pace with the ground you cover, and stopping straightens out of the
step.

Spreading two fingers walks that camera forward until it reaches your eyes, and
there it is Second Life's mouselook: the camera sits at eye height, the body
is hidden because you are inside the head, the right stick turns you instead of
orbiting, and the map chip says FIRST PERSON. Pinch the fingers back together
and the body comes back. There is no separate mode switch to press — SL gets
there by zooming in too, and a phone has no scroll wheel, so the two-finger
spread is the same gesture.

The tool bar along the bottom holds **build**, **chat**, **people**,
**friends**, **inventory**, **map**, **skeleton** and **grid**, and every one of them follows the same
rule: a press turns its thing on and lights the button, the next press turns both
off. The light is read from the thing rather than remembered, so a panel closed by
any other door — a tap on the world, a border crossing, **Done** in the builder —
darkens its button too. The row scrolls sideways a button at a time, with an
arrow at each end while there is more that way, so the bar holds as many tools as
it is ever given without a scrollbar or a button cut down to nothing. Chat and
the sheets dock in a band of their own above the
tool bar, so opening one makes the world shorter instead of covering the bottom
of it, the way build mode's rows do; one thing is in the band at a time. Chat
opens an input and the keyboard together and puts both away when you tap the
world again. The map folds between a metadata chip and the heightfield with your
position and compass bearing on it; the chip is also where the position, bearing,
frame rate and save state are printed, so nothing is duplicated in a corner label.
Long-pressing the map opens the place settings instead of folding it: **go home**
takes you there now, **request teleport** asks your friend yes or no and their yes
is a teleport offer, **accept teleport offer** takes it, **create landmark here**
saves the spot to your inventory, **set home here** marks it, and **start at last
place** or **start at home** decides where the next launch opens. The offer row
says so while none is waiting, rather than disappearing.

A region's contents are drawn only while you are standing in it. A prim belongs
to the region it stands in, so walking over a border takes the region you left
out of the picture — its ground stays, its prims do not — and walking back finds
them where they were. Nothing is unloaded, only hidden.

The border test is reachable from the console rather than the tool bar
(`__dbg.crossTest.run()`): it walks you over all eight region borders on rails, a
few metres either side of each seam, and the toast at the end says how many
crossed cleanly and the worst single-frame step in ground height. Running it again
stops the run and puts you back. It leaves you where you started.

## Scripting

Build mode's **Scripts** button opens the contents of the selected prim, and
**inventory** is one tree over everything you carry: the scripts and the
landmarks, in folders you make yourself. **+ folder** makes one — a folder's own
**+** makes one inside it — and a row pressed and held lifts under your finger and
is filed wherever you let go of it over another folder; let go below the tree and
it goes back to the top. **✎** renames any row, folder or not, and **×** deletes it,
a folder's × moving what is inside it up a level rather than taking it away. A tap
on a script opens the editor, a tap on a landmark goes there the way **go home**
does, and **rez** puts a carried script into the object you have selected. Either
opens the same editor: tabs for
the scripts that are open, colouring from `public/script/language.js`, a symbol
bar for the characters a phone keyboard hides, Run/Stop and Reset for object
scripts, and a compiler output list where tapping an error puts the caret on it.

Saving is a native-shaped upload: the source goes to `/api/scripts/<assetId>` and
the answer carries what the compiler made of it. Installed on a phone with no
host, the same call keeps the source on the device and runs the same check, and
the toast says which of the two happened. Drafts are written to local storage
while you type, so an activity restart, a rotation or a killed app gives the
source back marked `draft recovered` — a draft is never uploaded on its own.

The compiler is a stand-in (`public/script/check.js`), because there is no
simulator to compile anything: it reads the source and reports unterminated
strings and comments, unbalanced brackets, unknown `ll` functions and a missing
`default` state. It says nothing about whether a script would work. Running,
stopping and resetting are flags on the prim's record, journalled like every other
change; nothing executes.

## How it fits together

The code is one directory per system under `public/`, and every system has a page
in [`docs/`](docs/README.md) that says what it owns and what it hands out:

| system | where | what it is |
| --- | --- | --- |
| [app](docs/app.md) | `public/main.js`, `public/index.html` | the assembler and the frame loop |
| [device](docs/device.md) | `public/device/` | reading the hand: fingers, mice, pens — one reader for every mode |
| [controls](docs/controls.md) | `public/controls/` | pads, arrows, pinching, the keyboard, what a press means |
| [world](docs/world.md) | `public/world/` | the ring, the picture, and the one frame everything is measured in |
| [agent](docs/agent.md) | `public/agent/` | the body, the walking, the two cameras, the journal, the landmarks, the teleport offer |
| [hud](docs/hud.md) | `public/hud/` | the map, the readouts, chat, the question card |
| [inventory](docs/inventory.md) | `public/inventory/` | the folders, and what is filed in them |
| [build](docs/build.md) | `public/build/` | build mode: the editor, the handles, the building rules, the objects files |
| [physics](docs/physics.md) | `public/physics/` | what is solid, what falls: prims as blocks, gravity |
| [script](docs/script.md) | `public/script/` | the script editor and its stand-in compiler |
| [net](docs/net.md) | `public/net/`, `android/…/net/` | the grid: login, the UDP circuit, the bridge into the app |
| [host](docs/host.md) | `server.mjs`, `tools/`, `regions/` | the node host, the generators, the region data |

`main.js` builds them and runs one loop; everything else is asked a question or
handed a job, and none of them know about each other's insides.

Everything is written in Second Life coordinates: metres, Z up, x east, y north,
region origin at a corner. The world hangs off one frame that carries the quarter
turn into three's Y-up space, so the terrain, the prims and the camera all speak
those numbers and nothing turns its own.

**A change to a system updates that system's page in the same commit**, and a
change to how the systems fit together updates `docs/app.md` and this file.

## Known gaps

- `regions/<gx>-<gy>/objects.llsd.xml` is the viewer's own backup format, one LLSD
  document per linkset, one file per region: a prim belongs to the region it
  stands in, so what you build in a neighbour stays in that neighbour's file, and
  a build outlives the browser. It is not a simulator's dump yet — a real region's
  export (linksets with their assets, not just shapes and positions) is its own
  step.
- The ring is one deep. You walk from the parent into any of the eight stand-ins
  and back as ordinary movement, but the far edge of the ring is where you stop:
  nothing streams in beyond it. The stand-ins carry no textures of their own, and
  each region draws only its own prims; building works in any of the nine.
- The avatar goes to the region with the 218 slider weights of Second Life's
  default shape — the proportions the viewer's own rig is built to — and five
  empty baked-texture slots. The region knows a whole body is there and validates
  it, but nothing moves those sliders yet and nothing dresses it: a body of your
  own needs an appearance editor, wearables and baked texture upload. Prim
  textures, meshes and other avatars' movement are still unread on the wire.
- Chat is not carried over the circuit yet: it shows only your own lines, and
  nothing from the region is drawn.
- Saving assumes one client. Two clients on one region share a journal with no
  ownership.
- A teleport offer never leaves the phone: there is one viewer here and no other
  avatar, so the friend's question card stands in for the person asked, and the
  offer it makes leads back to the spot the request was made from.
- The friends sheet is empty, and there is no way to add a name to it yet: a
  friend would have to come from a sim, and there is none.
- Inventory is a tree with folders, but the only things that go in it are scripts
  and landmarks: there are no notecards or objects to file yet, because nothing
  in the viewer makes one.
- The avatar is the viewer's own default body: the three `.llm` meshes Second
  Life ships, weighted to the rig and standing in the skeleton file's rest pose.
  It is one flat colour — the region's baked textures are not decoded, so no skin,
  clothes, hair or face — and there are no attachments. The animations are
  arithmetic on the joints — stand, walk, run, crouch, fly — so no sits, gestures
  or uploaded animations.
- Physics is boxes and gravity: a rotated prim is met as its world box, an avatar
  cannot push a prim, and there is no physics shape choice, friction or bounce.
  A prim marked **Physical** falls, rests on the ground or on another prim, and
  stops there.
- Scripting has no simulator behind it: "compiled" means it got past the syntax
  check, and "running" is a flag rather than an execution. Script dialogs, text
  boxes, permission requests and the debug console are specified but not built.
- The editor paints its colours under an invisible textarea, which is what keeps
  the Android keyboard working but leaves the selection highlight faint.
- No mouselook key: mouselook is reached by spreading two fingers, which is how
  SL reaches it too, but the `M` shortcut is not wired up.
- The keyboard map is first-person-shooter shaped (A/D strafe, Shift run, Space
  jump) rather than Second Life's, and is deliberately not being touched while
  the phone is the only thing being tested.
