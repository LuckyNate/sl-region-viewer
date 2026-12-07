# host — the node server, the generators and the region data

`server.mjs`, `tools/`, `regions/`. No dependencies, Node 18 or newer.

## server.mjs

Static host for `public/` and `regions/`, plus:

- `POST /api/journal` — append an op to the parent region's journal.
- `GET /api/state` — the journal's view of the agent.
- `GET /api/objects` — every region's objects documents joined into one LLSD
  document, with the regions it read named in an `X-Region-Cells` header.
- `GET /api/objects?cell=gx-gy` — one region's document.
- `PUT /api/objects?cell=gx-gy` — replace one region's document.

A bad cell name is a 400, never a path: names are checked against `gx-gy` before
they become a file.

## tools/

- `gen-textures.mjs` — writes the starter texture maps in
  `public/materials/textures/`, procedurally and from a seed ([materials](materials.md)).
- `gen-region.mjs` — writes `regions/`: the parent `0-0` and the eight stand-ins
  that touch it, each a 257×257 heightfield and a region description, plus an
    empty `objects.llsd.xml` and an empty `props.json` of its own. Terrain comes
  from `public/world/heightfield.js` — one seeded function in absolute metres,
  no normalisation pass — so a cell is a window on the world and two neighbours
  meet on the shared edge because both ask for the same coordinates. Every cell
  is encoded in the same band, so a height means the same thing in any of them.
  `npm run gen` creates what is missing; `npm run regen` throws it away and draws
  a new one.
- `make-icons.mjs` / `make-icons.py` — cut the app icons from
  `assets/icon/regionview.png`; needs Python 3 with Pillow, and the Android
  workflow runs it on every build.
- `vendor-three.mjs` — fetches three.js into `public/vendor/` on first start, and
  the two addons the prop loader needs beside it, `GLTFLoader.js` and
  `BufferGeometryUtils.js`, with their bare `three` imports rewritten to the local
  copy.
- `dress.mjs` — bakes the default avatar's shirt and trousers into the body's
textures, `public/agent/textures/avatar_{upper,lower}_dressed.png`
([agent](agent.md#the-clothes--the-default-shirt-and-trousers)). It reads the
two library wearables and the viewer's garment masks out of a local OpenSim
install (`OMV_ASSETS` / `OMV_DATA` say where), and `--dump` writes the masks and
the garment over the body's footprint to `/tmp` to be looked at. The bakes are
checked in, so it runs only when the outfit changes.
- `llm.mjs` — prints what the viewer's body meshes hold, for checking the files
before anything is drawn from them ([agent](agent.md#the-body-meshes)).

## regions/

One directory per cell, `regions/<gx>-<gy>/`:

```
region.json          metadata: name, cell position, water height, spawn, light
terrain.raw          257×257 heightfield — the host's copy; the viewer draws the seed
objects.llsd.xml     that region's prims, one LLSD document per linkset
props.json           the .glb models it places, if it places any
```

The viewer's ground is generated, so `terrain.raw` is not fetched by it at all:
the file is kept so a cell has a heightfield on disk for anything else that wants
one (a host tool, an export, a comparison against the seed), and so the region
folder is a complete description of a cell rather than half of one.

`props.json` names models that live in `public/models/`, which the host serves at
`/models/` and the APK carries with the rest of `public/`. A prop is placed in
region metres; leave its height out and it stands on the terrain
([world](world.md#propsjs--the-authored-models)).

The parent also holds the journal and the directories a real region will fill
later (`scripts/`, `textures/`, `cache/`, `meshes/`).

A prim belongs to the region it stands in, so building next door writes next
door: what you build in a neighbour stays in that neighbour's file.

## What the host is not

It is not a simulator. Anything that would talk to one — the objects coming from
a capability, the journal being authoritative, scripts actually running — is a
stand-in here.
