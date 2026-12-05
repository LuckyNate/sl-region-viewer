# inventory — the folders, and what is filed in them

`public/inventory/` — two modules.

The **inventory** button opens one tree rather than a list each owner draws for
itself: the scripts you carry and the landmarks saved from the map, in folders you
make yourself. An inventory in a viewer is a tree — folders inside folders, things
filed in them, and the same thing dragged somewhere else as it outgrows the place
it was put — so this is the one pane in the viewer that is.

## store.js — the shape

A folder is a name and a parent; an item is a key and the folder it sits in.
Nothing else: what a script *is* belongs to `script/agentinventory.js`, what a
landmark *is* belongs to `agent/landmarks.js`, and neither of them has any business
knowing which folder it is filed in — or that folders exist. The key is enough to
point at a thing (`script:item-3f2a`), and a key with no folder is at the top.

The root is the empty string, the way a path with no directory is a name on its
own, so there is one kind of answer to "which folder is this in" and no special
case at the top of the tree.

Folders are kept apart from what they hold on purpose. Deleting a folder moves
what was inside it up to its parent instead of taking it along, so no press in the
inventory can lose a script; and a folder cannot be moved inside itself, which is
checked by walking the parents up from the one it is going into rather than by
trusting the pane to know.

The folders are written to the device (`rv.inventory.v1`), so a tree built on the
phone is still there next time, the same way the place you were last and your
landmarks are. An item whose owner no longer has it leaves its key behind in the
stored shape and is simply never drawn, so a script deleted in the editor cannot
come back as an empty row.

## pane.js — the pane

Rows are drawn from the sources handed in, newest paint rebuilt from them rather
than patched, because a tree of a few dozen rows is not worth keeping in two
places. A source is small: `items()` says what it holds, `open`, `rename`,
`remove` and `actions` say what can be done to one of them, `create` says how to
make a new one, and `watch` says when to ask again. The two sources today are the
personal scripts (`script/index.js`) and the landmarks (`main.js`), and a new kind
of item is one more source rather than a change to the tree.

Every row carries its actions as buttons — a tap on the name opens or closes, and
**+**, **✎** and **×** sit at the end of it. That is the viewer's rule: a gesture is
a shortcut, never the only way to reach something, and on a phone a long press is
also the gesture most likely to be taken by a scroll.

So filing something is a **hold**, not a swipe: press a row for a quarter of a
second and it lifts, under the finger, and follows it; the folder under the finger
lights while it is over one; let go and the row is filed there. Let go over the
empty space under the tree and it goes back to the top, so nothing can be stuck in
a folder with no way back. A mouse has no scroll to protect, so a mouse drag lifts
as soon as it has moved a few pixels. Rename is an input that takes the place of
the name, and Enter or tapping away keeps it.

The tree is also the one sheet tall enough to need a ceiling: it scrolls inside
itself rather than pushing the band up the screen, and the pads stand on the band
`controls/dock.js` measures under it instead of being covered by it.

## The boundary

This system files things and does nothing else with them. Opening a script is the
script system's business, going to a landmark is `sim.teleport`'s (through
`main.js`, which is where the two are introduced), and what a folder contains is
answered by asking the owner each time it is drawn.
