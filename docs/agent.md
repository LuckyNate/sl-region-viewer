# agent — the body, the walking, the cameras, the journal

`public/agent/` — ten modules.

## sim.js — the simulation

Agent state and the rules of movement: walk, run and crouch speeds, flying,
gravity, jumps, the ring's edge, and the tile change that follows you across a
border. No DOM and no camera, so movement can be reasoned about — and fixed —
without either of them present.

The rates are the simulator's published ones — 3.2 m/s walking, 5.13 running,
2.0 crouch walking, 16.0 flying and 22.87 descending — quoted rather than tuned,
so a stride matches the ground the grid actually covers. The jump impulse is the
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
surfaces over it are `skeleton.js` (the rig as rods) and `body.js` (the skin).

## body.js — the skin

The mesh the rig is skinned to, generated rather than downloaded: there is no
avatar asset, so the body is built once, at startup, in the rest pose the joints
are made in.

Limbs are tubes down a chain of cross-sections — shorts over the hips, a waist,
a chest wider than it is deep, shoulders held out to where the arms hang, a sleeve
that ends on the upper arm, a hem on the thigh — and the head, the hands and the
feet are an ellipsoid, two ellipsoids and a box. A cross-section can sit between
two joints as well as on one, which is where a hem lands. Every vertex carries up
to four bones and how much of each moves it; the skin at a knee is part thigh and
part shin, handing over over the part of the bone nearest the joint, so a bend is
a bend rather than a crease. Colour is per vertex, so one material draws skin,
shirt, shorts and shoes together.

three.js deforms it on the GPU from those weights. Nothing is written back to the
geometry while it runs: the animations turn joints, and the skin follows.

## skeleton.js — the rig drawn

The bones are empty nodes, so something has to give them thickness. The plain
surface is this one: a rod from each joint back to the one above it, and a ball
where they meet — what a viewer's skeleton display looks like.

Each rod and ball hangs on the bone it belongs to rather than on the root, so the
drawing is never animated separately: turn a hip and the thigh's rod comes round
with it, because the bone it is parented to did. A rod is a unit cylinder scaled
to the length of the bone and turned to point back at the joint above, so those
lengths stay in the rig where they were written.

The viewer opens on the skeleton. The region sends no avatar model — a viewer
builds a body from the sliders and the baked textures, and the skin here is a
generated stand-in for the asset it does not have — while the rig underneath is
Second Life's own. **skeleton** in the tool bar swaps the skeleton and the skin,
and the button's light is read from whichever is showing.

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
handed in by `main.js`, because the ring is not this module's to read — so two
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
