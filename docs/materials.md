# materials — textures and PBR

`public/materials/` — the surfaces a prim or a prop can be made of, and the spec
that describes them.

| file | what it is |
| --- | --- |
| `materials.json` | the material document: names, maps, PBR numbers |
| `materials.js` | reads it, decodes the maps, builds three materials |
| `tiff.js` | a baseline TIFF reader, because a browser has none |
| `textures/` | the maps the document names |

## The document

One JSON file holds every material, so adding a surface is an edit here and a
file in `textures/`. A material is a name and its fields:

```json
{
  "format": 1,
  "textures": "textures",
  "materials": {
    "rust": {
      "label": "Rusted plate",
      "baseColor": "#ffffff",
      "baseColorTexture": "rust.png",
      "normalTexture": "rust-normal.png",
      "normalScale": 1.1,
      "roughness": 0.86,
      "metalness": 0.15,
      "tiling": [1, 1]
    }
  }
}
```

The field names are glTF's metallic-roughness ones, spelled as the viewer's
editor spells them, so a material can be written by hand, copied out of a GLB, or
pointed at a texture set exported for one:

| field | meaning |
| --- | --- |
| `label` | what the Material tab shows; the key is what a prim or prop stores |
| `baseColor` | the colour the map is multiplied by — white leaves the map alone |
| `baseColorTexture` | the colour map, read as sRGB |
| `normalTexture`, `normalScale` | tangent-space normals and how strong they are |
| `roughness`, `roughnessTexture` | the roughness factor, and a map multiplied into it |
| `metalness`, `metalnessTexture` | the same pair for metalness |
| `occlusionTexture` | ambient occlusion, on the geometry's first UV set |
| `emissive`, `emissiveTexture`, `emissiveIntensity` | what the surface gives off |
| `alpha`, `alphaMode` | transparency: `opaque`, `mask` or `blend` |
| `tiling` | how many times the maps repeat across a face |

`textures` is the folder the map names are relative to, so a material can point at
a shared texture set outside `public/materials/` by using an absolute path.

## How a surface is built

A prim's geometry is generated rather than authored, so `build/volume.js` builds
its UVs too: one tile across each face, measured along the two axes the face's
normal is least aligned with. A box gets four whole faces, a cylinder wraps its
own width, and `tiling` repeats a map inside that face. A prop keeps the UVs its
model came with and `tiling` multiplies those.

Every prim and prop gets its own material instance, built from the library's
entry: the maps and the PBR numbers are shared, while colour and alpha stay
properties of the object — the primitive colour is the tint over the map, the way
a face's colour tints its texture in a region. A prim with no material named
keeps the colour-only surface in `build/prims.js`.

A prim can also carry its own roughness and metalness, set from the Material tab's
two sliders: they override the material's numbers on that prim alone, are written
to the object's record, and are saved in the objects file with everything else.

Metals need something to reflect. `world/stage.js` hands the renderer the same
sky gradient it draws as an equirectangular environment, so a metal surface
reflects sky above and ground below, and roughness scatters that reflection the
way it should instead of reading as flat grey.

Where a material is named:

- **A prim** stores it on its record (`material`), so it is saved, restored,
  copied and undone with everything else, and the Material tab lists the library.
- **A prop** names it in its region's `props.json` entry
  (`{ "model": "crate.glb", "material": "rust" }`); the model's geometry and UVs
  stay as they are and only the surface changes.

## An image from the phone

The Material tab's **Image** row takes a PNG, JPEG or TIFF from the device. The
file is decoded by the same path as a library texture — TIFF included — kept in
the device's image store (`materials/assets.js`, IndexedDB), and joined to the
library as a material named after the file. The prim records the material's name,
so the objects file stays a few hundred bytes and the picture lives where it was
picked. The list of picked materials is remembered on the device, so they are
still in the Material tab after a reload; a picture that has been cleared from the
store is a warning, not a broken prim.

Where the device has no IndexedDB the image lasts for the session and the console
says so.

## TIFF

PNG, JPEG and WebP are decoded by the browser. TIFF is not decoded by any browser,
so `tiff.js` reads it and the pixels are drawn into a canvas first — which means
a `.tif` texture works in a page and in the APK alike, with no host to convert
anything.

What it reads is baseline TIFF, which is what a texture from an editor is: 8 bits
a sample, strips, one plane, grey or RGB(A), uncompressed, LZW or PackBits, with
optional horizontal differencing (`Predictor 2`, which Adobe writes by default
next to LZW). Anything else — CMYK, palettes, 16 bits, deflate, separate planes —
is refused with the name of what it found, and the material falls back to a
missing channel with a warning rather than drawing noise.

## Where the starter maps come from

`tools/gen-textures.mjs` writes the first set — concrete, brushed steel, rust and a
neon panel, with the normal and roughness maps derived from the same height
fields — as tileable PNGs, from a seed and nothing else. `npm run textures`
regenerates them. Replace any file with a photographed or authored one of the same
name and the library picks it up: the document is the truth, not the script.

## What is not there yet

- No per-face materials: a prim has one surface, not six, even though its
  geometry carries a face number per group.
- No document editing in the viewer: the Material tab picks a material and
  adjusts the prim's own roughness and metalness; the document itself is a file.
- A picked image is one material with one tiling and no normal map of its own.
  Packaging it as a full texture set is an export away, not a panel away.
