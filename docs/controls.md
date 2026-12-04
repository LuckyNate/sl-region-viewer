# controls — the pads, the arrows, and what a press means

`public/controls/` — four modules, one job each.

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

## modes.js — the switches

Crouch on and off, running queued rather than held, flying, inventory, and the
tool bar buttons that flip them.

## The boundary

Nothing here moves the avatar or the camera. `controls.js` writes numbers,
`input.js` queues presses, and the caller decides — camera turning lives in
`agent/camera.js` and movement in `agent/sim.js`.
