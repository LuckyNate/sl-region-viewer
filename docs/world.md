# world — the seed, the streamed ground, and the frame everything is measured in

`public/world/` — ten modules.

## heightfield.js — the height of the world

`heightAt(x, y)` answers in absolute metres anywhere, from a seed and nothing
else: no chunk has to exist and no file has to be read. That is what makes a
streamed world possible — a cell is a window on this function, so two neighbours
agree on their shared edge because both evaluate the same coordinates, rather
than because something normalised them together.

It is layered the way land is: a continental field decides sea from shore (the
height crosses the waterline where the continent does, which is where beaches come
from), a warped field for hills, ridged noise squared for mountain crests where a
slower range mask allows them, and a terrace where a plateau mask says so.
`SEA_LEVEL` is the water everywhere and one band, `FLOOR` to `CEIL`, is the
encoding range for the region files, so a height means the same thing in any cell.
The spawn shelf is blended in last, so the prototype still lands somewhere flat.

## chunks.js — the ground that streams

`createChunks({ world, heightAt, waterHeight, size, radius })` keeps a disc of
cells built around the player. A cell is a 256 m square sampled at 64 quads a side (4 m), vertex-coloured by the
biome it lands in — the same biome the sticks and stones come from — and it is
dropped when you walk more than `radius` cells plus one away from it. Building is
capped at two chunks and a few milliseconds a frame, nearest first, so walking into
new ground costs a few frames of one chunk at a time rather than a hitch — the fog
hides the edge while the queue catches up.

Every cell samples the same absolute coordinates, so a neighbour's edge is the
same vertices as yours: no seam is stitched, no chunk has a height band of its own,
and a cell you have never visited costs nothing until you get there. The sea is one
large plane kept centred on your cell, so looking outward always ends in water
rather than at the edge of the ground. The `bounds` box (B) is the loaded cells,
which is the honest answer to "how far does the world go".

What stands on the ground is a streaming problem of its own, and it comes in two
halves. `scatter.js` places the seeded half — sticks and stones — from the biome
table with no file and no load; the authored half is `props.js`, which still reads
the authored cells' `props.json` files and does not stream yet. Prims work
anywhere — a region's objects file is written for the cell a prim stands in,
whether or not it existed before you built there.

## biomes.js — what a place is

A biome is a row in a table, not a branch in a terrain function: a name, a ground
colour, and how many sticks and stones a 32 m cell of it holds. Six rows — water,
shore, meadow, forest, rock, snow — and the ground never asks which one it is in
so much as how much of each it is.

`biomeWeights(height, slope, moisture, waterHeight, out)` reads the world's own
numbers and returns the mix, normalised. Height over the water gives water → shore
→ green land → snow; slope and high ground pull rock out of the vegetation;
moisture — one slow seeded field — splits the green into meadow and forest, which
is why a wood can border a meadow on flat ground. Nothing switches at a line: the
bands are smoothsteps, so a boundary is a blend of colours and of counts.

`mixColour(weights, out)` writes the blended colour into a `THREE.Color` the
caller owns (a chunk asks this once per vertex and may not allocate), and
`cellItems(weights)` returns the fractional sticks and stones a cell of that mix
holds. Colour and population are therefore one decision read twice.

The bands are set against this world's heights — land runs from the waterline to
about 76 m over it — so the snow line at 52 is the top of the highest island and a
textbook line at 2,400 m would never be seen.

## rng.js — the one seeded hash

`seededUnit(seed, ...parts)` is FNV-1a over the joined key, finished with a murmur
step so neighbouring keys do not give neighbouring answers. Same seed and same
parts, the same number on every device, in every session, whatever order chunks
were built in — which is what lets a cell you walked away from come back exactly
as you left it. No `Math.random` and no clock anywhere in placement.

## scatter.js — the seeded ground cover

`createScatter({ world, heightAt, waterHeight })` keeps the cells within 160 m of
the agent, in a fixed 32 m grid. A cell asks `biomeWeights` about its own centre,
turns the answer into counts with `cellItems`, spends the fraction with
`seededUnit(…, 'count')`, and places each item at `seededUnit(…, 'x:' + i)` — so
the whole cell is a pure function of `(seed, cell, kind, slot)` and nothing has to
be written down.

Placement rules are the ground's own: nothing below the waterline, nothing on
relief that falls away more than a metre within a metre, and a scale and turn
drawn from the same hash so a hundred sticks do not line up. Building is one cell
a frame, nearest first, and cells that leave the radius are dropped instance by
instance.

Instances are not meshes. Each kind draws from a growable `InstancedMesh` batch —
sticks in one, stones in another — so a thousand of them are a couple of draw
calls, and a hole left by an unloaded cell is filled by the last instance, the way
a packed array handles a removal. A batch is never frustum-culled: its instances
are spread across the world, and the geometry's own bounds would hide it.

`update(x, y)` returns `{ moved, built, queued, loaded, instances }`, the same
shape `chunks.js` returns, so the frame loop reads the same way for both.
Harvesting, and the refill that follows one, are not here yet: a cell that comes
back holds its sticks again, and a stick taken is not remembered. A tolerance and
a respawn delay per kind are the next slice.

## world.js — the world's metadata

`loadWorld({ root })` reads `regions/0-0/region.json` for the light, the spawn and
the cell size, and returns one `heightAt` — the seed — plus `tileAt(gx, gy)`, which
names any cell (`region 4-3`) whether or not a file was ever written for it. That
is what lets the map, a landmark and the readouts name a place you have never
visited.

The nine authored cells are still listed (`RING`): that is where props and prims
come from, and what [build](../docs/build.md) writes back to. The ground does not
depend on any of them, and a missing region file is not fatal — the seed still
draws the world, with a built-in grade for the light.

## props.js — the authored models

`loadProps({ world, ring, materials })` reads each authored cell's `props.json` and
stands its `.glb` models in the world. A model is named relative to
`public/models/` and parsed once; every copy of it is a clone over the same
buffers, so a street of identical lamps costs transforms rather than meshes.

A prop is placed like a prim — x east, y north, z up in region metres, `heading`
clockwise from north in degrees — and leaving `z` out stands it on the terrain
instead, which is what anything that was never meant to float wants. The height it
asks is the seed's, so a prop sits on the ground the viewer draws. Each model is
turned upright once on the way in: glTF is Y-up and this frame is Z-up.

A prop entry may also name a material from the viewer's library (`"material":
"rust"`), which replaces the surface the model came with and leaves its geometry
and UVs alone ([materials](materials.md)).

A region with no `props.json`, a model that is not there and an entry with no
`model` are all skipped with a warning. A missing prop never costs you the world.

## stage.js — the picture

Renderer, its frame budget, camera, sky gradient, sun and shadow map, tone
mapping, and the fog that hides the edge of what is loaded (half a region away to
one and a half).

The sky is also the light a metal reflects: the same gradient is handed to the
renderer as an equirectangular environment, so a metallic surface reflects sky
above and ground below instead of reading as flat grey.

The canvas box is the picture, not the window: build mode docks its tools in
bands the world does not extend into, so a `ResizeObserver` on the canvas
reshapes the lens. Turning the phone shows more of the world rather than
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
