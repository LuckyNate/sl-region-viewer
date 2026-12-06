# The app

A walkable Second Life region prototype that runs in a phone browser, Android
first, with no bundler and no dependencies. Nine regions of terrain and water —
the parent and the eight stand-ins that touch it — an avatar you can walk,
crouch, run or fly, local chat, a region map, a build mode with its own handles,
a script editor, and a journal that keeps your position between visits. What you
build is written to the region's own `objects.llsd.xml`, so it outlives the
browser — and it is solid: you walk into it, stand on it, and a prim marked
**Physical** falls.

It is a prototype of the client a full viewer would grow from: the app can log
in to a grid and open the circuit that stands an avatar in a region, and what has
not been wired to a simulator yet still runs on the viewer's own simulation.

## How it is assembled

`public/main.js` is the only file that knows the app as a whole. It builds each
system, hands it what it needs, and runs one frame loop. Nothing below it imports
another system's insides, so a system can be replaced without touching the
viewer.

```
main.js
  ├─ world/     loadRing, createStage, buildScenery, createQuality
  ├─ agent/     createSim, createAvatar, createAnimations, createCameraRig, createSaver, createCrossTest
  ├─ device/    contacts            (one reader for every mode)
  ├─ controls/  createInput, createIntents, createModes, createToolbelt, createDock, createChip
  ├─ hud/       createHud, createMinimap, createChat
  ├─ inventory/ createInventoryTree, createInventoryPane
  ├─ build/     createBuild (handed the store in build/store.js)
  ├─ physics/   createPhysics (the prims as blocks, and the fall)
  ├─ script/    createScripting (rides on the builder)
  └─ net/       createSimLink, createGrid, createLogin (the grid, when there is one to join)
```

`main.js` is written as a list of what the app is made of: build the ring, the
stage, the simulation, the body, the camera; load the region's contents and seed
the builder with them; then loop.

## The loop

Each frame: read the contacts the device reader has already classified, turn
presses into intents, let the camera or the build camera take the turn the hand
asked for, step the physics, step the simulation, follow the agent across a
border (map and prims), ease the eye height, draw, and update the readouts. The
physics goes first so the body walks against this frame's prims — the boxes are
fresh, anything physical has fallen, and then the feet are moved. The circuit,
when the viewer has joined a region, takes its turn before the body is drawn: it
pushes the agent's position out to the simulator and collects whatever arrived
since the last frame. The tool bar is
lit at the end of the frame from what is actually on, so a button can never
outlive its panel. The band above the tool bar is measured there too, so an open
chat or sheet takes its space out of the world instead of covering it. The build
camera and the walking camera never run in the same frame — building holds the
frame while a handle is being dragged — and while building the sticks and arrows
fly that camera, with the body stepped as if nothing were pressed.

## Coordinates

Everything is written in Second Life coordinates: metres, Z up, x east, y north,
region origin at a corner. One frame carries the quarter turn into three's Y-up
space (`world/coords.js`), so terrain, prims and cameras all speak those numbers
and nothing turns its own.

## One screen, and where it ends

The app is one WebView on the viewer's own files, so everything the viewer does
happens inside it. The one thing that leaves is the sign-up page of a grid —
where an account is made, since a viewer cannot make one ([net](net.md)) — and
that is handed to the phone's browser rather than loaded here: a grid's website
inside the viewer would be a second app wearing the first one's window.

## What is a stand-in

- The sim connection: the circuit itself is real — login, handshake, the body
  described with `AgentSetAppearance`, the avatar standing in an OpenSim region,
  pings answered, a clean logout (`net.md`) — but nothing past the head of an
  `ObjectUpdate` is read, and the body described is the region's default rather
  than one the viewer made. Textures, meshes and other avatars' movement are
  still on the wire, unread.
- The script compiler: `script/check.js` reports syntax, never behaviour.
- Running a script: a flag on the record, journalled like any other change.
- The avatar: a mesh generated at startup and skinned to Second Life's rig, with
  no avatar asset behind it — no attachments, no cloth, no hair — and default
  animations that are joint angles worked out each frame rather than files.
- The inventory: a tree with folders, but the only things in it are the scripts
  you carry and the landmarks you save. There are no notecards or objects to file
  yet, because nothing in the viewer makes one.

## Where everything is

One directory per system under `public/`, and one page per system here in
`docs/`. Change a system, change its page in the same commit — that rule is in
[docs/README.md](README.md).
