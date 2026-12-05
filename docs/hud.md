# hud — the map, the readouts and chat

`public/hud/` — three modules.

## hud.js — the readouts

The map chip's text (position, bearing, frame rate, save state), the toast, and
the note that appears when you walk into the edge of the ring. Nothing is
duplicated in a corner label: everything the viewer says about where you are is
printed here.

## minimap.js — the map

One region's heightfield painted once, with your dot and compass bearing on top.
It folds between a metadata chip and the map; crossing a border repaints it with
the region you walked into. Folded, the chip is the same box as the map without
the picture — same width, same padding, the readouts wrapped the same way — so
opening the map paints the heightfield above the tag and moves nothing. A tag
that reflowed as the map opened read as a different tag, which is why it does
not.

## chat.js — local chat

The line list and the input bar. Chat shows only your own lines, because nothing
is listening to a sim. The bar is docked in the band above the tool bar
([controls](controls.md)), so opening it makes the world shorter rather than
covering the bottom of it.

## The boundary

These modules read the agent and the ring and draw; they never move anything.
The one thing they own is their own folded state — and the button that says which
way it is folded belongs to the toolbelt ([controls](controls.md)).
