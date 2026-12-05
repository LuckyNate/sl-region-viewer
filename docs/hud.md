# hud — the map, the readouts and chat

`public/hud/` — four modules.

## hud.js — the readouts

The map chip's text (position, bearing, frame rate, save state), the toast, and
the note that appears when you walk into the edge of the ring. Nothing is
duplicated in a corner label: everything the viewer says about where you are is
printed here.

## minimap.js — the map

One region's heightfield painted once, with your dot and compass bearing on top.
It folds between a metadata chip and the map; crossing a border repaints it with
the region you walked into.

The map is furniture: drag it anywhere over the world and, let go within a
thumb's width of an edge or a corner, it docks there; anywhere else it stays
where you put it. It is docked to the world's box rather than the window's, so
the tool bar, the band above it and the pads are never under it — a map dropped
low sits above the pads rather than over a thumb. A chat bar opening, which
shortens the world, carries a docked map with the edge it sits on. The place is
remembered on the device, so the map is where you left it next time. A tap still
folds it to the chip and opens it again; a drag is told from a thumb that wobbles
by how far it travelled.

Folded, the chip is the same box as the map without the picture — same width,
same padding, the readouts wrapped the same way — so opening the map paints the
heightfield above the tag and moves nothing. A tag that reflowed as the map
opened read as a different tag, which is why it does not. The fold itself is
animated rather than switched: the picture closes up over 160ms and the tag rises
with it, and a docked map slides to its new place instead of jumping there when a
band opens or it snaps to an edge. Under a dragging hand that slide is turned
off, so the map is exactly where the finger is.

## chat.js — local chat

The line list and the input bar. Chat shows only your own lines, because nothing
is listening to a sim. The bar is docked in the band above the tool bar
([controls](controls.md)), so opening it makes the world shorter rather than
covering the bottom of it, and it rises into the band rather than appearing in
it: the panels there fade up and slip down as they go, over 140ms.

## location.js — where you arrive

The two rows at the foot of the map chip: **set home here**, and **start: last**
or **start: home**. They write through to `agent/place.js` and read the answer
back rather than remembering a press, so the lit option is the one the viewer
will use. Asking for a home there is not yet marks the place you are standing in
and selects it, because an option that refused would just be a dead one.

The chip's buttons belong to this module, not to the map: `minimap.js` ignores a
press that lands on one, so tapping a switch never also folds the map.

## The boundary

These modules read the agent and the ring and draw; they never move anything in
the world. The place rows record where you are and decide where the next launch
begins, but nothing here moves you now. What they do own is their own furniture: the folded state of the map,
the place it is docked, and the button that says which way it is folded — and
that button belongs to the toolbelt ([controls](controls.md)).
