# The app

A walkable world prototype that runs in a phone browser, Android first, with no
bundler and no dependencies. Terrain and water streamed in cells around you from
a seed — no edge to walk into — an avatar you can walk, crouch, run or fly, local
chat, a region map, a build mode with its own handles, a script editor, textures
and PBR materials, and a journal that keeps your position between visits. What
you build is written to the objects file of the cell it stands in, so it outlives
the browser — and it is solid: you walk into it, stand on it, and a prim marked
**Physical** falls.

It is a world of its own: nothing to log in to, no server to reach, no account.
The startup screen is the whole of the opening — press start and you are in it —
and a material gives what you build a texture and a PBR surface
([materials](materials.md)).

## How it is assembled

`public/main.js` is the only file that knows the app as a whole. It builds each
system, hands it what it needs, and runs one frame loop. Nothing below it imports
another system's insides, so a system can be replaced without touching the
viewer.

```
main.js
  ├─ world/     loadWorld, createChunks, createStage, createQuality
  ├─ agent/     createSim, createAvatar, createAnimations, createCameraRig, createSaver, createCrossTest
  ├─ device/    contacts            (one reader for every mode)
  ├─ controls/  createInput, createIntents, createModes, createToolbelt, createDock, createChip
  ├─ hud/       createHud, createMinimap, createChat
  ├─ inventory/ createInventoryTree, createInventoryPane
  ├─ build/     createBuild (handed the store in build/store.js)
  ├─ physics/   createPhysics (the prims as blocks, and the fall)
  ├─ script/    createScripting (rides on the builder)
  └─ materials/ loadMaterials (textures and PBR for prims and props)
```

`main.js` is written as a list of what the app is made of: read the world's
metadata, build the stage, put the first ground under the spawn, create the
simulation, the body and the camera; load the region's contents and seed the
builder with them; then loop.

## The loop

Each frame: read the contacts the device reader has already classified, turn
presses into intents, let the camera or the build camera take the turn the hand
asked for, step the physics, step the simulation, build the ground around where
the agent now stands (map and prims follow across a border), ease the eye height,
draw, and update the readouts. The
physics goes first so the body walks against this frame's prims — the boxes are
fresh, anything physical has fallen, and then the feet are moved. The tool bar is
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

## One screen

The app is one WebView on the viewer's own files, and it opens on a startup
screen: the name, one line about what this is, the controls, and **start**. It is
a screen and not a card because it is the only thing between the app opening and
the world, so it says what the world is and then gets out of the way — a press
anywhere on it starts, in the page and in the APK alike. Nothing leaves the
viewer: there is no login to post, no grid to reach and no second window.

## What is a stand-in

- The material library's maps: the starter set is generated from noise rather
  than authored, so it reads as concrete, steel, rust and neon without being a
  photograph of any of them ([materials](materials.md)).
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
