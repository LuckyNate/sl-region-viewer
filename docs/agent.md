# agent — the body, the walking, the cameras, the journal

`public/agent/` — ten modules.

## sim.js — the simulation

Agent state and the rules of movement: walk, run and crouch speeds, flying,
gravity, jumps, the world's edge, and the tile change that follows you across a
border. No DOM and no camera, so movement can be reasoned about — and fixed —
without either of them present.

The rates are the simulator's published ones — 3.2 m/s walking, 5.13 running,
2.0 crouch walking, 16.0 flying and 22.87 descending — quoted rather than tuned,
so a stride matches the ground the region actually covers. The jump impulse is the
one number in it not yet checked against a real jump height.

It reports `tile` (`{ gx, gy }`, the region you are in), `tileChanged` for one
frame, `edgeHit`, `tookOff` and `landed`; `main.js` turns those into a map
repaint and a mode change.

What it walks on is handed in rather than looked up: the terrain is its floor,
and `supportAt` / `blockedAt` let [`physics/`](physics.md) put prim tops under its
feet and prim sides in its way without the sim ever learning what a prim is.

`teleport(point)` is the one jump in it: the map's **go home** and a landmark's
row apply the same shape a launch restores, and the tile it lands in is
announced the way a walked crossing is, so the map and the region's prims follow
one path whichever way you arrived.

## avatar.js — the rig

Second Life's avatar skeleton: mPelvis up through the chest and neck to the
skull, out along the collars, shoulders, elbows and wrists, and down the hips,
knees and ankles to feet that point the way the body faces, with the two eyes as
the last bones. It is the simulator's rig at the simulator's proportions.

The joints are a hierarchy — a bone hangs off the joint above it and carries its
children with it — so turning a hip takes the knee, the shin and the foot along,
the way the same bone in the simulator does. The group's origin is the ground
under the feet; it carries where the body stands and faces, and the two eye
heights (standing, crouching) the camera eases between.

Nothing is drawn here. What a vertex can be weighed against is this file; the two
surfaces over it are `slbody.js` (the body, dressed, out of the viewer's own meshes)
and `skeleton.js` (the rig as rods).

## The body — the viewer's own meshes

The default avatar is neither downloaded nor generated. The region sends the 218
slider weights and the baked textures; the shape they deform ships with the
viewer, as `indra/newview/character/avatar_{head,upper_body,lower_body}.llm`,
named by `avatar_lad.xml`. Those three files are in `meshes/` beside this page's
modules, so the body on screen is the avatar asset a viewer already carries.

`llm.js` reads the format — the header, the arrays, the fixed-width names, the
morphs, and the one compressed float per vertex that holds a joint index and the
weight it blends with the next joint. `slbody.js` turns the three files into
skinned surfaces: two influences per vertex, a quarter turn out of avatar space
(x forward, y left) into the view's (x left, y forward), and every joint the rig
does not carry — a spine bone, a finger — folded into the nearest one it does, so
every vertex is weighted to something that moves.

The bones in `avatar.js` are at the skeleton file's own joint positions, turned
the same way, so the skin binds in the rest pose the files were written in: the
default avatar stands with its arms out, 1.873 m at the crown and 0.006 m at the
sole, until an animation poses it. The shape is the real one, and so is the skin
over it — see below.

three.js deforms it on the GPU from those weights. Nothing is written back to the
geometry while it runs: the animations turn joints, and the skin follows.

## The skin — the default avatar's own bakes

The default avatar's colour is three textures, one per body part, and they are
baked art rather than something to be shaded: the torso and arms on one 512²
sheet with the navel and the breasts on it, the legs and feet on another with the
toes drawn in, and the face on a third with the ears, the nostrils and the mouth
inside. A viewer draws them straight onto the mesh, because the mesh's texture
coordinates are already in that layout.

They come from OpenSim's own asset library, `bin/assets/Avatar/Newruth` — the
set the region's default appearance is drawn from. The five files there (body,
bottom, face, eyes, hair base) are JPEG 2000 in a JP2 wrapper, which browsers and
node cannot read, so they were decoded once and saved as PNG in `textures/`:

| file | bake | drawn on |
| --- | --- | --- |
| `avatar_upper.png` | female body | `avatar_upper_body.llm` |
| `avatar_lower.png` | female bottom | `avatar_lower_body.llm` |
| `avatar_head.png` | female face | `avatar_head.llm` |

`slbody.js` fetches each one beside its mesh, marks it sRGB, and swaps the flat
colour for it the moment it decodes — the part shows in skin colour while the
mesh is loading and takes the bake when it lands, and a bake that fails leaves
that part flat instead of taking the body down. The mesh's UVs are used exactly
as the file stores them: sampling each mesh's triangles into its bake gives the
face upright, the arms with their fingers and the legs with their toes, so no
flip or offset is needed.

The set also carries the eye iris and the hair base, and neither is used yet:
the eyes are painted into the face bake, and the hair base is only meaningful
with the hair mesh, which the viewer does not load.

## The clothes — the default shirt and trousers

A garment is not geometry in Second Life either. It is a layer over the body's
own texture: a clothing image, tinted by the wearable's colour parameters, and
cut to size by alpha masks the viewer ships in `character/` beside the meshes —
`shirt_sleeve_alpha.tga`, `shirt_bottom_alpha.tga`, `shirt_collar_alpha.tga`,
`shirt_collar_back_alpha.tga`, `pants_waist_alpha.tga`, `pants_length_alpha.tga`,
every one of them named by `avatar_lad.xml`.

[`tools/dress.mjs`](../tools/dress.mjs) does that compositing once, offline,
and writes the result beside the skin: the shirt over `avatar_upper.png` as
`avatar_upper_dressed.png`, the trousers over `avatar_lower.png` as
`avatar_lower_dressed.png`. Those two are what `slbody.js` loads, so the body on
screen is drawn dressed in one texture per part, the same way it is drawn bare.
A second texture layer would keep the skin underneath, but that needs a shader
with two maps in it and there is no outfit to change into yet.

| bake | garment | tint | cut by |
| --- | --- | --- | --- |
| `avatar_upper_dressed.png` | the library's shirt | `0.50 0.50 0.60` | Sleeve Length `.65`, Shirt Bottom `1`, Collar Front and Back `.78` |
| `avatar_lower_dressed.png` | the library's trousers | `0.80 0.20 0.20` | Waist Height `1`, Pants Length `.9` |

Both garments are OpenSim's own default ones, `assets/ClothingAssetSet/newshirt.dat`
and `newpants.dat` — `LLWearable version 22`, the text file a viewer reads, and
the one library item per garment that the region's default appearance wears. Both
name the library's blank white texture (`5748decc-f629-461c-9a36-a35a221fe21f`),
which is what the default shirt and trousers really are: a plain white sheet, so
the colour comes from the tint parameters — the shirt's `shirt_red/green/blue`,
the trousers' `pants_red/green/blue` — and the whole look is that colour on the
body's own shape. The trousers are a dusty red, the shirt a grey-blue.

A mask is a field over the body's layout and its parameter is a length along it,
so a pixel is cloth while the field is on the garment's side of the setting. The
mask files are drawn from different ends — the sleeve mask is brightest at the
shoulder and darkens to the wrist, the hem and cuff masks are brightest where the
garment always reaches and darken towards the end a longer setting uncovers — so
the tool records which way each one is read, and one rule cuts all six over the
`0.05` soft edge the definition asks for. The masks multiply, which is the
viewer's `multiply_blend`: the cuff, the hem, the collar and the waistband each
cut the garment in their own place.

Two lengths are worn at another stop than the library lists. At the library's own
Shirt Bottom `.82` and Pants Length `.8` the masks put the hem at the navel and
the cuff at the calf — a band of bare waist and bare shins — so the shirt is
worn at its own bottom stop and the trousers at `.9`, and the two meet over the
hip with the cuff just above the ankle. Everything else, the tint included, is
the wearable's own number.

The tool prints what the bake came out covering, by body part and by height,
which is how those cuts were placed rather than guessed: the torso, the collar
and the shoulders at 100%, the elbows at 30% (the sleeve ends on the upper arm),
the wrists at 0%, the hips at 100%, the legs at 100% from the hip to below the
knee, and the feet at 0%.

What the clothes do not have: shoes, socks, underwear or hair (the library's
shirt and trousers are the outfit), the wrinkle normal map
(`bump_shirt_wrinkles.tga`), and any shading of their own — the cloth is a flat
tint and its form comes from the body's normals, which is how a blank-textured
layer in a viewer looks too.

## skeleton.js — the rig drawn

The bones are empty nodes, so something has to give them thickness. The plain
surface is this one: a rod from each joint back to the one above it, and a ball
where they meet — what a viewer's skeleton display looks like.

Each rod and ball hangs on the bone it belongs to rather than on the root, so the
drawing is never animated separately: turn a hip and the thigh's rod comes round
with it, because the bone it is parented to did. A rod is a unit cylinder scaled
to the length of the bone and turned to point back at the joint above, so those
lengths stay in the rig where they were written.

The viewer opens on the skeleton and swaps to the skin the moment the body files
have landed — three megabytes is not a first frame — unless the rig was asked
for first. **skeleton** in the tool bar swaps the two, and the button's light is
read from whichever is showing.

## animations.js — what the bones are doing

The default set: a stand with breath and a shift of weight in it, a walk and a run
that keep pace with the ground you cover, a squat that puts your eyes where the
crouch says they are, and a hover with the arms out and the legs trailing. There
are no animation files, so a clip is a handful of joint angles worked out each
frame from the phase of a stride — the same bones SL moves, moved by arithmetic,
with the skin over them following.

Nothing cuts. Each clip carries a weight eased towards what the simulation is up
to, and the pose is the sum of the clips that weigh anything, so letting go of the
walk straightens into the stand over about a fifth of a second and taking off
spreads the arms out rather than snapping them there. The stride's phase keeps
running through a change, so the legs do not jump back to the start of a step; a
joint that no playing clip mentions goes straight, rather than staying in whatever
pose last moved it.

## camera.js — the walking camera

Second Life's default view rather than a shooter camera: it sits behind the
avatar and orbits it, the right stick is the only thing that moves it, walking
goes where it looks, and spreading two fingers walks it in until it is
mouselook. No separate mode switch.

## freecam.js — the build camera, in the open world

The tool bar's **freecam** hands the frame to the builder's camera without the
builder: `build/camera.js` orbits and flies a focus point of its own and needs
nothing but the ground to keep out of, so none of it is about building
([build](build.md)). `main.js` makes a second instance for it — flying out here
must not move the view build mode opens on, which is saved and restored — and
this module is the wrapper that takes the frame and hands it back.

Taking it is a pose rather than a jump: the camera's own look direction and the
rig's orbit distance go to `camera.place()`, so the free camera opens on exactly
the view that was there. Handing it back needs no work at all — the walking rig
never stopped holding its numbers — except for `release()`, which brings the body
back out of a mouselook head, since a camera standing outside the body should not
inherit the invisibility that belongs to being inside one.

## crosstest.js — the border test

Behind the **cross** button: for each of the eight neighbours it stands you six
metres inside the border, steps the real simulation across, and checks the ground
height on every frame and the tile you end up in. It puts you back afterwards.

## save.js — the journal

Position and ops, sent to the host's journal once a second and again as the page
goes. Two clients on one region share a journal with no ownership — saving
assumes one.

## place.js — where you arrive

The journal is the host's answer to where you were, and an install with no host
has no journal to ask. `place.js` keeps the same answer on the device: the place
you were last, written once a second while you move and once more as the page
goes, and a home you choose with **set home here** in the map's long-press menu.

Which of the two the viewer opens at is a setting rather than a fact about the
world, so it is kept beside them: **start: last** or **start: home**. At launch
the device's answer comes first, then the host's journal, then the low ground —
so the setting decides where the viewer opens, and a phone with no host still
resumes where it was left.

The point is handed back in the shape the simulation already restores the
journal in, so where you arrive is one code path whichever of the two kept it.
This module never moves the agent; it answers before the first frame and takes
note of where it is handed afterwards.

## landmarks.js — the landmarks

A landmark is a spot you go back to: made from the map and kept on the device
afterwards, the same way your home and the place you were last are, so it
survives a reload. It is named for the region and the spot — the region is
handed in by `main.js`, because the ground is not this module's to read — so two
landmarks in one region are still told apart, and a second one at the same spot
is the same landmark rather than a duplicate.

Each one carries an id as well as a name, because the inventory files it by the
id ([inventory](inventory.md)): a landmark renamed in the tree stays in the folder
it was put in rather than moving to the top. It never moves you: it keeps the
point, and `main.js` hands it to `sim.teleport` when you tap its row.

## offers.js — the teleport offer

A teleport is not made by the one who asks for it: the question goes to one
friend, their yes is what makes an offer, and the offer is what moves you when it
is accepted. So this keeps the offer that is waiting, not the place it points at —
a moment rather than somewhere you go back to, which is why it is in memory and
not on the device the way a landmark is. An offer answered is an offer over:
`take()` hands it back once and forgets it.

There is one phone here and no second viewer, so the friend's side is the question
card ([hud](hud.md)) and their place is where you were when you asked. It never
moves you; `main.js` hands the point to `sim.teleport` when the offer is accepted.

## The build camera is not here

Building has its own camera with its own focus point, in `build/camera.js`. The
two never run in the same frame, so swapping between them cannot drag one's
numbers into the other.

## The body meshes

The default avatar is neither downloaded nor generated: Second Life draws it from
the meshes shipped beside the viewer, `indra/newview/character/*.llm`, named by
`avatar_lad.xml`. They are the shape the region's avatar actually has, so they
are what the body is drawn from — and they are read in the viewer by
[`public/agent/llm.js`](../public/agent/llm.js), and in a terminal by
[`tools/llm.mjs`](../tools/llm.mjs), which prints what is in them:

```
node tools/llm.mjs path/to/avatar_upper_body.llm
```

| mesh | vertices | faces | skin joints | morphs |
| --- | --- | --- | --- | --- |
| `avatar_head.llm` | 1132 | 1844 | 2 | 95 |
| `avatar_upper_body.llm` | 2211 | 3688 | 12 | 30 |
| `avatar_lower_body.llm` | 977 | 1654 | 7 | 24 |

The layout is the "Linden Binary Mesh 1.0" one described on the Second Life wiki
under *Avatar Appearance*, and implemented in libopenmetaverse as
`OpenMetaverse/Rendering/LindenMesh.cs`; the tool follows both and refuses to
print a number it could not read. All three files are consumed to their last
byte with no face pointing past the last vertex, and their bounds land between
the feet at −0.006 m and the crown at 1.873 m — the proportions the rig in
[`avatar.js`](../public/agent/avatar.js) already uses. The joint names in the
files (`mPelvis`, `mChest`, `mWristLeft` …) are the rig's own, so the mesh is
already skinned to the bones the viewer moves.
