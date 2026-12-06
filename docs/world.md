# world — the ring, the picture, and the frame everything is measured in

`public/world/` — five modules.

## world.js — the ring

`loadRing({ root })` reads the parent region and the eight stand-ins that touch
it, and returns them with one bilinear `heightAt` across all nine and the bounds
of the ring. Each tile carries the name the viewer prints for it — `region 0-0`,
`stand-in 1-0` — so the map, a landmark and the readouts say the same words for
the same place. `buildScenery({ world, ring })` builds the terrain, sea and bounds
meshes; the stand-ins are drawn at half resolution, because past the fog their
detail cannot be seen.

`RING` is the list of the nine cells, so anything that needs to know which
regions exist (`build/store.js`) asks here rather than keeping its own list.

The ring is one deep: walking off the far edge stops you, nothing streams in
beyond it.

## props.js — the authored models

`loadProps({ world, ring })` reads each tile's `props.json` and stands its `.glb`
models in the world. A model is named relative to `public/models/` and parsed
once; every copy of it is a clone over the same buffers, so a street of identical
lamps costs transforms rather than meshes.

A prop is placed like a prim — x east, y north, z up in region metres, `heading`
clockwise from north in degrees — and leaving `z` out stands it on the terrain
instead, which is what anything that was never meant to float wants. Each model
is turned upright once on the way in: glTF is Y-up and this frame is Z-up.

A region with no `props.json`, a model that is not there and an entry with no
`model` are all skipped with a warning. A missing prop never costs you the world.

## stage.js — the picture

Renderer, its frame budget, camera, sky gradient, sun and shadow map, tone
mapping, and the fog that hides the edge of the world (half a region away to one
and a half).

The canvas box is the picture, not the window: build mode docks its tools in
bands the world does not extend into, so a `ResizeObserver` on the canvas
reshapes the lens. Turning the phone shows more of the region rather than
stretching the same picture.

## quality.js — the frame budget governor

Gives up resolution first, then shadows, until frames clear 20 fps.

## coords.js — the frame

Second Life coordinates everywhere: metres, Z up, x east, y north, region origin
at a corner. `createSlFrame` is the one place that carries the quarter turn into
three's Y-up space, with `toSl`, `toThree` and `toThreeQuat` for the conversions
that cross it, and `clamp` for the rest of the app.

Because prims, terrain and cameras all speak those numbers through this frame,
no module turns its own.
