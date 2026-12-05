# hud — the map, the readouts and chat

`public/hud/` — five modules.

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

A hold that never travels is this viewer's right click, so on the chip it opens
the place settings rather than folding the map. A tap still folds it and a drag
still moves it; the hold is only told apart from them by time.

## chat.js — local chat

The line list and the input bar. Chat shows only your own lines, because nothing
is listening to a sim. The bar is docked in the band above the tool bar
([controls](controls.md)), so opening it makes the world shorter rather than
covering the bottom of it, and it rises into the band rather than appearing in
it: the panels there fade up and slip down as they go, over 140ms.

## location.js — where you arrive

The map's long-press menu, in three groups with a line between them: **go home**
with **send teleport offer** and **accept teleport offer**, **create landmark
here**, then **set home here**, **start at last place** and **start at home**. It
writes through to `agent/place.js` and reads the answer back rather than
remembering a press, so the lit row is the one the viewer will use. Until a home
exists the two home rows say so and are disabled rather than disappearing, so the
menu is also the thing that tells you why you cannot go there.

**go home** is one thing here that moves you now: it asks `main.js`, which
hands the point to `sim.teleport`, so the map, the region's prims and the camera
follow the same path a border crossing takes. The menu does not walk you and does
not move the agent itself.

A teleport offer is between two people — one sends it and the other accepts it —
and there is nobody else in the region, so those two rows are greyed rather than
hidden: the menu is also where the viewer says what it cannot do.

## landmarks.js — the landmark directory

A landmark is made from the map and kept in the inventory, so the sheet is where
they are listed: under inventory's own head there is a directory of their own,
newest first, one row per landmark, and a tap goes there the way **go home**
does — `main.js` hands the point to `sim.teleport`.

The rows are read from `agent/landmarks.js` rather than held here, so the sheet
cannot list a landmark that is no longer kept, and an empty directory says how to
make one rather than being an empty box.

Long press is the menu gesture for the whole viewer — the builder opens its
object menu the same way — so a setting that is not a switch you watch belongs
here rather than in the chip, which is why the tag is only readouts again.

The menu is built here and owned here, not by the map: `minimap.js` reports the
hold and does nothing else with it, so the map's tap and drag are unchanged.

## The boundary

These modules read the agent and the ring and draw; they never move anything in
the world. The place rows record where you are, decide where the next launch
begins, the landmark rows ask for a jump, and the moving is `sim.teleport`'s. What they do own is their own furniture: the folded state of the map,
the place it is docked, and the button that says which way it is folded — and
that button belongs to the toolbelt ([controls](controls.md)).
