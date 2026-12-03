# sl-region-viewer

A walkable Second Life region prototype that runs in a phone browser, Android
first, with no bundler and no dependencies. One region tile of terrain and water,
an avatar you can walk, crouch, run or fly, local chat, a region map,
and a save journal that keeps your position between visits.

It is a prototype of the client a full viewer would grow from: the sim connection
is the one piece deliberately left out, and everything that would talk to it goes
through stand-ins that behave the same way.

## Run it

```bash
npm start
```

Then open <http://localhost:3000>. The first start downloads three.js into
`public/vendor/`, draws the app icons, and generates `regions/0-0/` from a seed,
so a fresh clone needs nothing but Node 18 or newer.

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
| turn | right stick | mouse drag (orbits instead) |
| orbit the camera | drag the view | mouse drag |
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
behind the avatar, and moving pulls it back behind you, so drag to orbit is a
temporary look and the stick is what turns you. Its height follows the crouch,
and it lifts off the ground and out of the water instead of clipping through.
The body in front of it is a capsule with a head, a chest panel and a stripe down
its back, so the facing reads from any angle while there is no avatar mesh yet.

Mouselook (`M` in SL) and the scroll-wheel zoom are not wired up yet: the whole
view is the third-person one for now, which is what makes the body worth having.

The tool bar along the bottom holds **chat**, **people**, **inventory**, **map**
and **fly**. Chat opens an input and the keyboard together and puts both away
when you tap the world again. The map folds between a metadata chip and the
heightfield with your position and compass bearing on it; the chip is also where
the position, bearing, frame rate and save state are printed, so nothing is
duplicated in a corner label.

## How it fits together

- `server.mjs` — static host for `public/` and `regions/`, plus `POST /api/journal`
  and `GET /api/state`. No dependencies.
- `tools/gen-region.mjs` — writes `regions/0-0/`: a 257×257 heightfield, the
  region description, an empty prim document and the directories a real region
  will fill later.
- `public/main.js` — loads the region files, builds the scene, runs the avatar,
  saves through the journal, and owns the tool bar.
- `public/sw.js` — network-first cache of the app shell and region files, so the
  installed viewer opens offline. Never caches the journal API.
- `public/manifest.webmanifest` — installable as an app; installed, it runs with
  no browser chrome at all.

Everything simulates in Second Life coordinates: metres, Z up, x east, y north,
region origin at a corner. The renderer converts to three's Y-up space in one
place, so the movement maths never has to think about it.

## Known gaps

- No prims yet: `objects.llsd.xml` and `scene.json` are empty placeholders. The
  next piece is the viewer's own prim geometry (`LLVolume.cpp`) and the LLSD
  ingest that fills it.
- One region, loaded once and clamped at the edge; border crossing is stubbed at
  `onEnterTile` / `onExitTile` for the handoff.
- Chat shows only your own lines, because nothing is listening to a sim.
- Saving assumes one client. Two clients on one region share a journal with no
  ownership.
- The avatar is a stand-in capsule, not an avatar: no mesh, no attachments, no
  animation, and the crouch is a small squash rather than a pose.
- No mouselook and no camera zoom, so a viewer cannot yet switch to the avatar's
  own eyes or pull the camera in and out the way SL does.
- The keyboard map is first-person-shooter shaped (A/D strafe, Shift run, Space
  jump) rather than Second Life's, and is deliberately not being touched while
  the phone is the only thing being tested.
