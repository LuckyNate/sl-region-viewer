# physics — what is solid, and what falls

`public/physics/` — one module. It answers two questions for the walk, and moves
the one kind of prim that moves on its own.

## physics.js — the boxes and the fall

Every prim the region is drawing is a block: the avatar cannot walk through it,
can stand on top of it, and steps over anything low enough to be a kerb.
`main.js` steps the physics once a frame, **before** the walk, so the body meets
this frame's prims rather than last frame's.

The shape of a prim is its world box, measured from the mesh and turned into
region axes at the top of the frame. That is the exact answer for a box and a
generous one for a cylinder, which stops you at its rim instead of curving round
it. A prim in a region you are not standing in is not drawn and is not there, so
it cannot stop you from the next region over.

The body is a footprint of 0.3 m — under the skeleton's arms — and 1.7 m tall. Two
questions come out of that:

- `floorAt(x, y, feet)` — the top of the highest prim the body is over, within a
  step (0.35 m) of the feet. The sim takes the higher of this and the terrain, so
  what you build is floor you can stand on and a low lip is climbed rather than
  turned into a wall.
- `blockedAt(x, y, feet)` — whether the footprint is inside a prim that spans the
  body's height. Anything whose top is within a step of the feet is stepped onto,
  and anything wholly above the head is walked under. The walk tries each axis
  separately, so a wall is slid along rather than stuck to.

A prim with **Physical** on falls. It drops under the sim's own gravity until the
ground or the top of another prim holds it, and then it stops; two prims with the
flag settle into a stack. A prim in your hand does not fall — the builder marks it
held for the length of a drag and clears the mark when the handle is let go, so
dragging a physical prim never fights with gravity.

A fall moves the prim with `model.sync` and writes no history entry: undo is for
what you did, not for what gravity did. The region's file still gets it, because
the store saves whatever the model holds.

## What it does not do yet

- Rotated prims are met as their world box, not as themselves, so a box on the
  slant stops you slightly early at its corners.
- An avatar cannot push a prim, and a falling prim does not push another one
  aside — it only rests on what is already under it.
- There is no physics shape choice (Prim, Convex Hull, None), no material
  friction and no bounce; the record carries `physical` and nothing else.
- No ceilings: nothing stops a jump or a flight from rising through a prim from
  below.
