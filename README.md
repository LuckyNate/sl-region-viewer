# sl-region-viewer

A walkable Second Life region prototype that runs in a phone browser, Android
first, with no bundler and no dependencies. A region of terrain and water with the
stand-ins around it you can walk across, an avatar you can walk, crouch, run or fly,
local chat, a region map,
and a save journal that keeps your position between visits. What you build goes
into the region's own objects file, so it is still there the next time you open
the viewer.

It is a prototype of the client a full viewer would grow from: the sim connection
is the one piece deliberately left out, and everything that would talk to it goes
through stand-ins that behave the same way.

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
through. The body in front of it is a capsule with a head, a chest panel and a
stripe down its back, so the facing reads from any angle while there is no avatar
mesh yet.

Spreading two fingers walks that camera forward until it reaches your eyes, and
there it is Second Life's mouselook: the camera sits at eye height, the capsule
is hidden because you are inside the head, the right stick turns you instead of
orbiting, and the map chip says FIRST PERSON. Pinch the fingers back together
and the body comes back. There is no separate mode switch to press — SL gets
there by zooming in too, and a phone has no scroll wheel, so the two-finger
spread is the same gesture.

The tool bar along the bottom holds **chat**, **people**, **inventory**, **map**
and **fly**. Chat opens an input and the keyboard together and puts both away
when you tap the world again. The map folds between a metadata chip and the
heightfield with your position and compass bearing on it; the chip is also where
the position, bearing, frame rate and save state are printed, so nothing is
duplicated in a corner label.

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
**inventory** lists the scripts you carry. Either opens the same editor: tabs for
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

Each file owns one thing. `main.js` builds them and runs the loop; everything
else is asked a question or handed a job, and none of them know about each
other's insides.

- `server.mjs` — static host for `public/` and `regions/`, plus `POST /api/journal`,
  `GET /api/state`, and `GET`/`PUT /api/objects` for the objects files. A plain
  `GET` returns every region's documents joined together and names them in an
  `X-Region-Cells` header; `?cell=gx-gy` reads or writes just that one. No
  dependencies.
- `tools/gen-region.mjs` — writes `regions/`: the parent `0-0` and the eight
  stand-ins that touch it, each a 257×257 heightfield and a region description.
  The whole ring is sampled and normalised together, so neighbouring regions meet
  on the shared edge with no seam and the same water level. Every region also gets
  an empty `objects.llsd.xml` of its own, so each one fills up as you build in it.
- `public/main.js` — the wiring: builds the pieces below, hands each one what it
  needs, and runs one loop that steps the simulation and draws the picture. It
  holds no rules of its own.
- `public/stage.js` — the picture: renderer and its frame budget, camera, sky
  gradient, sun and shadow map, tone mapping, and the fog that hides the edge of
  the world (half a region away to one and a half).
- `public/world.js` — the ring: loading the parent and its stand-ins, the bilinear
  `heightAt` across all of them, and the terrain, sea and bounds meshes. The
  stand-ins are drawn at half resolution: past the fog their detail cannot be seen.
- `public/sim.js` — the simulation: agent state, walk/run/crouch/fly speeds,
  gravity, jumps, the ring's edge and the tile change that follows you across a
  border. No DOM, no camera.
- `public/crosstest.js` — the border test behind the **cross** button: for each of
  the eight neighbours it stands you six metres inside the border, steps the real
  simulation across it, and checks the ground height on every frame and the tile
  you end up in. It puts you back where you were standing afterwards.
- `public/avatar.js` — the body: the stand-in capsule, where it stands, and the
  eye heights the camera and the crouch share.
- `public/modes.js` — the switches: crouch, run queued, fly, inventory, and the
  tool bar buttons that flip them.
- `public/intents.js` — what a press means: the one switch that turns reported
  presses into things happening.
- `public/hud.js` — the readouts: the map chip, the toast and the edge note.
- `public/minimap.js` — the map: one region's heightfield painted once, the dot
  and the bearing on top, the panel and its folded state. Crossing a border
  repaints it with the region you walked into.
- `public/chat.js` — local chat: the line list and the input bar.
- `public/save.js` — the journal: agent ops, once a second and on page hide.
- `public/quality.js` — the frame budget governor: gives up resolution and then
  shadows until frames clear 20 fps.
- `public/controls.js` — the on-screen controls: the two analogue pads and the
  jump/crouch arrows. Reads presses and writes deflection numbers; never moves
  anything itself, and never touches the camera. A press belongs to the finger
  rather than to an event stream: it ends when the last contact holding it is
  gone, so a browser cancelling its pointer mid-drag cannot turn a hold into a
  tap, and a pad whose press was lost takes itself back on the next movement. The
  left pad's tap queues running. The controls are always on the page: nothing
  decides to hide them.
- `public/input.js` — the rest of the screen interaction layer: the two-finger
  pinch, the keyboard, and the two phone-only pieces of screen furniture (the
  floating browser chrome strip and the soft keyboard inset). It reports presses
  and never acts on them.
- `public/camera.js` — the camera rig: the third person orbit turned by the right
  stick, the pinch walk in to mouselook and back out, and the heading the
  simulation walks along.
- `public/coords.js` — the world frame and the few conversions that cross it,
  plus the clamp the others use.
- `public/script/index.js` — the scripting subsystem's wiring: opening, saving and
  running a script, plus the builder's Scripts button and the inventory handlers.
- `public/script/documents.js` — the open scripts: two revisions each, the buffers
  and the drafts, so an edit made during a save is not overwritten by the reply.
- `public/script/assets.js` — source in and out: the host's asset endpoints, or the
  device when the viewer is installed with no host to ask.
- `public/script/taskinventory.js` — the scripts inside a prim, kept on the prim's
  own record because contents belong to the object.
- `public/script/agentinventory.js` — the scripts carried in personal inventory.
- `public/script/runtime.js` — running, stopping and reset: a flag and a reset count
  on the item, because there is no simulator to ask.
- `public/script/diagnostics.js` — compiler results, tied to the revision they were
  about rather than to whatever is on screen now.
- `public/script/language.js` — LSL as data: tokens, completions, indentation, and
  the function names the checker accepts.
- `public/script/check.js` — the compiler stand-in, shared by the host and the phone
  so a script cannot pass in one place and fail in the other.
- `public/script/editor.js` — the editor: a real textarea for the Android keyboard
  with the colouring painted underneath it, tabs, symbol keys and the output list.
- `public/script/panels.js` — the prim contents sheet and the personal inventory
  list, both drawn from the inventories rather than keeping state of their own.
- `public/sw.js` — network-first cache of the app shell and region files, so the
  installed viewer opens offline. Never caches the journal API.
- `public/manifest.webmanifest` — installable as an app; installed, it runs with
  no browser chrome at all.

Everything is written in Second Life coordinates: metres, Z up, x east, y north,
region origin at a corner. The world hangs off one frame that carries the quarter
turn into three's Y-up space, so the terrain, the prims and the camera all speak
those numbers and nothing turns its own.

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
- Crossing is local. It moves you and the map into the next region, but nothing
  tells a sim — `onExitTile` / `onEnterTile` are the seam to hang that on.
- Chat shows only your own lines, because nothing is listening to a sim.
- Saving assumes one client. Two clients on one region share a journal with no
  ownership.
- The avatar is a stand-in capsule, not an avatar: no mesh, no attachments, no
  animation, and the crouch is a small squash rather than a pose.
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
