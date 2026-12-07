# build — build mode

`public/build/` — eleven modules. The builder is the largest system: it owns the
region's objects, the handles that edit them, its own camera, and the files they
are written to.

## editor.js — the editor

The only thing that changes a prim. Builds the rest of the system, decides what a
tap, a drag, a long press and a double tap mean, holds selection, undo and redo
(40 entries), and owns the build camera. Exposed as:

```js
{ toggle, setActive, frame, look, zoom, pan, move, rise, nudge, active, state, selection, gestures, ui, model, _debug }
```

`frame(dt)` replaces the walking camera for the frame, so the two never both run.

## model.js — the prims

Records, their meshes, and the region grouping: which prim is in which region
follows from where it stands, and only the region you are standing in is drawn.
Nothing is unloaded, so walking back finds everything where it was. Also `pick`
and `pointAt` for the ray, `serialize`/`restore` for history and saving, and a
device copy in local storage. A record also carries `physical`: the one flag that
changes what a prim does rather than what it looks like, read by
[physics](physics.md).

## limits.js — the building rules

The region's own limits, in one place and as arithmetic, so the editor and the
model ask the same question and get the same answer. A prim is 0.01 m to 64 m on
each axis. A linkset holds 256 prims at most. And every prim centre in a linkset
has to fit inside one sphere 64 m across, which Second Life writes as
`LINKABLE = D < 64 and N <= 256` — D being the diameter of the smallest sphere
holding the centres, which is why a wide flat group links where a long thin one
the same length does not. The size limit was 10 m an axis until 2011 and the
linking distance 54 m until June 2023; these are the numbers a region uses now.

Sizes are clamped rather than refused, because a handle dragged past the limit
should stop at it and a number typed into the sheet should land on the biggest
prim the region would allow: `model.js` clamps every size it is given, so a record
made, patched or loaded from an older file is inside the rules, and the handles
and the size fields come through it. Linking is the one thing refused out loud —
in the hint line under the tool rows, because the toast is hidden there — and
the refusal carries the measurement — "too far apart to link — 78.4 m across,
64 m at most" — so the next attempt is a shorter one rather than a guess. The
editor is the only module that links, so it is the only one that asks.

## gestures.js — reading the hand

Tap, long press, drag, and two fingers for the camera, classified once per
gesture so a handle drag stays a handle drag. It reads contacts from
`device/contacts.js` — never the device — which is what fixed the handles being
dead on Android.

## gizmo.js — the handles

Move, rotate and scale handles sized to the working context: a handle reaches as
far as the selection does, so a bolt gets a bolt-sized gizmo and a wall a
wall-sized one. There is one guard and it is a floor: the handles are never drawn
smaller than a fingertip's share of what the camera sees at that distance, so a
small prim seen from far off still has something to catch. There is no ceiling. A
big prim seen close gets handles that run off the glass, and the handles stay on
the prim's own corners instead of shrinking into a screen-sized widget floating
round its origin — you work with the part that shows, because a build has to be
possible at every scale. In local and reference axes each handle is also stretched
along its own axis to the prim's proportions, so a long slab gets a long gizmo and
a plate a flat one; in world axes the three arms stay equal, because the frame is
not the prim's. Every handle also carries invisible hit geometry a good deal
fatter than what is drawn — a finger is not a pixel, and a thin ring that is easy
to see is still impossible to catch.

A ring is turned by the angle of the finger around the gizmo on screen, measured
from the handles' own place in the world's box, rather than by where the ray
lands on a ring seen edge-on. The drag maths lives here too, so a transform stays
a few vectors and an angle, and a drag is read against the reach of the axis it
was grabbed on — a stretched arm moves as far as it is drawn, so the same finger
travel means the same thing on a small prim and a large one.

## ui.js — the furniture

The tool row, the modifier row, the coordinate and snapping switches, the
primitive palette, the property sheet and the long-press menu. The sheet's
**General** tab carries **Physical**, the switch that lets a prim fall; its
**Material** tab carries the colour, the transparency, the viewer's materials
([materials](materials.md)), roughness and metalness sliders over the material's
own numbers, and an image picked from the device — so a prim can be made of
concrete or rusted plate, made duller or shinier, or made of a photograph. It reports that like any other field and the
editor writes it onto the record. It reports presses and prints state; it never
edits a prim. It also docks
everything: the world's box is cut short by the bands the tools sit in, so a
sheet opening pushes the bottom of the picture up rather than covering it. The
viewer's own band above the tool bar works the same way, from
`controls/dock.js`.

## prims.js, volume.js — the shapes

The primitive list and its default dimensions; the geometry each primitive's
shape parameters (cut, hollow, twist, taper, dimple…) actually build, and the UVs
that geometry carries so a material's maps have somewhere to go: one tile across
each face, measured along the two axes the face's normal is least aligned with.

Hollow is the share of the profile taken out of the middle, measured from the
centre line outwards, so it runs the way the viewer's slider does: 0 is a solid
prim, 0.05 is a pinhole bored through a nearly solid one, and 0.95 is a shell
whose wall is 2.5% of the prim's width at each side. The inside wall is the same
contour scaled about its own centre, joined to the outside by the rim at each
end. Box, cylinder and prism have it; a ring's hole is a separate parameter and
a sphere is a surface rather than a solid.

The profile cut — the two Slice sliders — does the same thing to the profile that
the Cut sliders do to the path: it keeps a range of the contour's length and
throws the rest away, which turns a cylinder into a C and a box into a wedge. A
trimmed profile is open, so its two flat faces are drawn separately, each running
along the path from the centre of the profile out to one end of the arc and
facing into the gap the material came from. Hollow and Slice work together: the
inside wall is the same trimmed contour pulled in towards the centre, so the flat
faces there run from the inside wall out to the outside one and the cut shows the
wall's thickness, which is what makes a sliced hollow cylinder a thick C rather
than a sheet.

## camera.js — the build camera

Orbits a focus point of its own, pans, zooms, frames a selection, and never sits
inside the hill or under the sea.

Its right stick is the walking camera's right stick: push right and the view
swings right, push up and it lifts, at the same two rates (2.6 and 1.7 rad/s), so
a hand that has learned one camera has learned them all. What it may swing
through is wider — about −77° to +81° instead of the walking camera's −26° to
+66° — because a builder looks at a prim from underneath as well as from above.
The range is the mode's business; the direction the stick turns is not, and there
is one sign for it everywhere.

It also flies. The left stick moves the focus point along the camera's own
heading — forward is whatever you are looking at, with its tilt taken out — and
the right stick swings round that same point, so the picture slides rather than
turns and what you are building stays in frame while you get round to its far
side. The up and down arrows climb and sink it in the region's own z, which is
the third axis a two-axis stick cannot give. Flight speed is a share of the orbit
distance, so a walking pace close in and a brisk one when the whole region is in
frame.

It can also be put somewhere looking one way (`place`), which is how the free
camera in the open world opens on the view it took over instead of on a default
([agent](agent.md)).

## llsd.js, store.js — where the objects live

`llsd.js` reads and writes the region's own backup format, one LLSD document per
linkset — shape, colour and transparency, the material and its PBR overrides, the
**Physical** flag and the scripts inside it, so every field the panel can set
survives the file. `store.js` decides which file a prim belongs to: the host answers a
`GET` with every region's documents and names them in `X-Region-Cells`, and takes
a `PUT ?cell=gx-gy` for one region at a time. Installed on a phone with no host,
the device copy is the record, and which of the two answered is reported rather
than hidden.

## Known limits

A prim's contents (scripts) ride on its record; a real region's export — linksets
with their assets, not just shapes and positions — is a separate step.
