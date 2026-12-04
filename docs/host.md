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
- `POST /api/scripts/<assetId>` — store a script's source and answer with what
  the stand-in compiler made of it.

A bad cell name is a 400, never a path: names are checked against `gx-gy` before
they become a file.

## tools/

- `gen-region.mjs` — writes `regions/`: the parent `0-0` and the eight stand-ins
  that touch it, each a 257×257 heightfield and a region description, plus an
  empty `objects.llsd.xml` of its own. The whole ring is sampled and normalised
  together, so neighbours meet on the shared edge with no seam and the same water
  level. `npm run gen` creates what is missing; `npm run regen` throws it away and
  draws a new one.
- `make-icons.mjs` / `make-icons.py` — cut the app icons from
  `assets/icon/regionview.png`; needs Python 3 with Pillow, and the Android
  workflow runs it on every build.
- `vendor-three.mjs` — fetches three.js into `public/vendor/` on first start.

## regions/

One directory per cell, `regions/<gx>-<gy>/`:

```
region.json          metadata: name, grid position, water height, spawn
terrain.raw          257×257 heightfield
objects.llsd.xml     that region's prims, one LLSD document per linkset
```

The parent also holds the journal and the directories a real region will fill
later (`scripts/`, `textures/`, `cache/`, `meshes/`).

A prim belongs to the region it stands in, so building next door writes next
door: what you build in a neighbour stays in that neighbour's file.

## What the host is not

It is not a simulator. Anything that would talk to one — the objects coming from
a capability, the journal being authoritative, scripts actually running — is a
stand-in here.
