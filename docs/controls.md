# controls — the pads, the arrows, and what a press means

`public/controls/` — six modules, one job each.

## controls.js — the on-screen controls

The only file that knows a thumb exists. Two analogue pads and four arrow
buttons, hit-tested at the window against their own rectangles rather than
listened for on the elements, so a press inside a pad works no matter what is on
top of it — and a press that lands over the build sheet or the script editor
belongs to that sheet, not to a stick underneath it.

- A pad writes normalised deflection (`x` right, `y` forward, in `[-1, 1]`). A
  lift leaves one reading behind for the next frame, so a push that began and
  ended between two frames is not lost.
- An arrow reports its press straight away, holds its name in `held`, and
  reports a tap when the press was short.
- A press belongs to its contact: it ends when that contact lifts or is
  cancelled, and nothing else ends it.

It reads the hand from `device/contacts.js` and never from the device.

## input.js — the rest of the screen

Dragging the view, pinching, the start card, the keyboard, and the two pieces of
furniture a phone adds (the floating browser chrome strip and the soft-keyboard
inset, published as `--chrome-*` and `--kb` for the stylesheets).

Two contacts on the world are the zoom: spreading walks the camera in to
mouselook, pinching back walks it out. One contact only says you have stopped
talking. A contact that came down on a pad never reaches this, because it did not
come down on the canvas.

It reports, it does not act: `takePinch()` drains the zoom for the frame and
`takeIntents()` drains the queued presses, in order.

## intents.js — what a press means

The one switch that turns a reported press into something happening: jump, crouch,
fly, chat, the region bounds, the border test.

## While building

Build mode borrows the same furniture instead of adding its own. The left stick
flies the build camera, the right stick swings it, and the up and down arrows
climb and sink it; the turn arrows join the swing. `main.js` routes those presses
and deflections to the builder rather than to `intents.js`, and steps the
simulation with nothing pressed, so the avatar stands where it was left while the
camera goes where you point it.

The right stick means one thing in every mode: right turns the view right, up
lifts it, at the same rates, whichever camera it is driving — behind the avatar,
at your eyes, or orbiting the build. Each camera has its own limits on how far it
may swing; none of them has its own sign.

## The free camera

**freecam** in the tool bar hands the frame to the build camera in the open world:
the same one `build/camera.js` makes, with nothing to build ([agent](agent.md)).
The left stick flies it, the right stick swings it round the point it is looking
at, the up and down arrows climb and sink it, and a pinch zooms — the four
controls build mode gets, at the same rates, because it is the same camera under
them. The avatar is stepped with nothing pressed and stands where it was left,
which is what makes this a camera rather than a way of walking.

It opens where you were looking: the pose is read off the walking camera's own
picture, so taking the frame does not move it, and leaving it gives back the view
the walking rig never stopped holding. One at a time — opening freecam closes the
builder and opening the builder closes freecam, because two cameras cannot both
have the frame.

## toolbelt.js — the row along the bottom

The tools along the bottom edge — build, freecam, chat, people, friends,
inventory, map —
under one rule, which is the whole reason the module exists:

**The toolbelt contract**

1. **Every button is a toggle.** A press turns its thing on; the next press turns
   it off. A button that only ever does its thing once is a bug.
2. **A button is lit exactly while its thing is on** — the `on` class, and
   `aria-pressed` for a reader — and dark while it is off.
3. **The light is read, never remembered.** The button asks its owner whether the
   thing is on, after every press and once a frame. So the light cannot disagree
   with the thing, whichever door changed it: the button itself, the keyboard, a
   tap on the world closing chat, a border crossing closing the builder.
4. **One press, one state.** Nothing here acts on release, so a lost finger
   cannot leave a switch half on.

Each switch is handed in as a pair — how to ask whether its thing is on, and how
to flip it — so this file knows no more about chat, the map, the sheets or build
mode than that each of them can be on or off. A new button is one more row in the
list in `main.js`; there is no other way to light one.

The bar scrolls, so it holds as many tools as it is given. The switches sit on a
strip of their own (`#toolstrip`), one slot each, and the strip snaps to a whole
button — a fling stops at the next one rather than sailing past three — so a new
tool is one more button in `index.html` and nothing here needs to learn about it.
The arrows at the ends step the strip by exactly one button, sliding it the way a
thumb would: the slot is measured from the buttons themselves, not written down,
so a change to their spacing is still one button a press. They are hidden with
`visibility` rather than `display`, so an arrow coming or going never changes the
strip's width under a finger already moving it; each is hidden at its own end of
the row, and both are hidden while every button already fits. No scrollbar is
drawn — the arrows are the only mark of where the row is.

The three sheets share the one band above the bar, so opening people, friends or
inventory closes the other two, and the builder puts them all away as it opens:
a lit button never stands for a panel you cannot see.

## dock.js — the band and the chips

Chat and the sheets dock above the tool bar in one band, the way build mode
docks its rows: what is open in it is lifted 8px clear of the bar's rounded top
(the same air the panels leave at their sides), so it never sits on the bar.
While something is open in the band the world's box ends at its top edge
(`--world-bottom`, which style.css cuts `#view` by) and the pads stand on that
edge (`--pad-lift`). Nothing is drawn over the picture, and closing the last
thing in the band gives the world its edge back.

It measures only when the answer can have changed — what is open, whether the
builder is up, the height of the screen, the keyboard inset — and it does nothing
at all while building, where the builder measures its own two bands. One thing is
in the band at a time: opening chat closes a sheet, opening a sheet closes chat.

A panel in the band is measured by its own box (`offsetTop`) rather than by where
it is drawn, because a panel on its way in is slid and faded by a transform: the
edge the world should be cut at is where the panel is going, not where the
animation happens to have it on that frame.

The script editor is docked by the same rule, with one difference: it is a
workspace rather than a strip, so it takes the tool bar and the pads with it
while it is open and the world is cut above the code. Opened from a prim, the
builder's own docking measures it, so build mode cuts its world above it too.

The other furniture is the chip, and this file owns that too. The map's chip
([hud](hud.md)) and the grid's ([net](net.md)) are dragged anywhere over the
world and, let go within a thumb's width of an edge or a corner, dock there;
anywhere else they stay where they were put. The world's box is the box they
dock to, never the window's, so the tool bar, the band above them and the pads
are never underneath one, and a band opening that shortens the world carries a
docked chip with the edge it sits on. The place is kept as edges rather than as
a place, so a rotation keeps a docked chip on its edge, and it is remembered on
the device under the chip's own key. A tap is the chip's own — the map folds, the
grid opens its form — a drag moves it, and a hold that travels nowhere is the
viewer's right click, which is how the map reaches its place settings.

## modes.js — the switches

Crouch on and off, running queued rather than held, flying, and the people,
friends and inventory sheets. It flips state and toasts what it now says; the
tool bar's buttons belong to toolbelt.js.

## The boundary

Nothing here moves the avatar or the camera. `controls.js` writes numbers,
`input.js` queues presses, and the caller decides — camera turning lives in
`agent/camera.js` and movement in `agent/sim.js`.
