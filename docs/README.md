# The docs

One page per system, plus one for the app as a whole. The code is split into the
same systems, one directory each under `public/`, so a directory and its page
have the same name.

| page | the system it describes | where the code is |
| --- | --- | --- |
| [app](app.md) | the whole viewer: what it is, how it is assembled, the frame loop | `public/main.js`, `public/index.html` |
| [device](device.md) | reading the hand: fingers, mice, pens | `public/device/` |
| [controls](controls.md) | pads, arrows, screen furniture a phone adds | `public/controls/` |
| [world](world.md) | the seed, the streamed ground, the picture, the frame everything is measured in | `public/world/` |
| [agent](agent.md) | the body, the walking simulation, the two cameras, the journal, the landmarks, the teleport offer | `public/agent/` |
| [hud](hud.md) | map, readouts, chat, the question card | `public/hud/` |
| [build](build.md) | build mode: the editor, the handles, the prims, the objects files | `public/build/` |
| [physics](physics.md) | what is solid, what falls: prims as blocks, gravity | `public/physics/` |
| [inventory](inventory.md) | the folder tree, and what is filed in it | `public/inventory/` |
| [materials](materials.md) | textures and PBR: the material spec, the library, TIFF | `public/materials/` |
| [script](script.md) | the script editor and its stand-in compiler | `public/script/` |
| [host](host.md) | the node host, the generators, the region data | `server.mjs`, `tools/`, `regions/` |

## The rule

**A change to a system updates that system's page in the same commit, and a
change to how the systems fit together updates [app](app.md) and the root
README.** A page that describes code that no longer exists is worse than no page,
so this is not a follow-up task: it belongs in the change.
