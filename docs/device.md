# device — reading the hand

`public/device/contacts.js`

The one place in the app that listens to the device. Everything that reacts to a
finger, a mouse or a pen subscribes here instead of adding its own listeners.

This exists because phones do not agree: one Android WebView hands the page
touch events and no pointer events at all, another cancels a pointer a few pixels
into a drag, and a mouse says nothing until it is pressed. A mode that reads only
one family works everywhere it was tried and nowhere else. The build handles did
exactly that and were dead on Android while the pads beside them worked, because
the pads read both.

## What it reads

- **A finger** from its touch events (`touchstart`, `touchmove`, `touchend`,
  `touchcancel`). Its pointer events are ignored, so one thumb is never counted
  twice.
- **A mouse or a pen** from its pointer events. A mouse only counts while a
  button is held; hovering is not a contact.
- Touch events list every finger still down, so a finger the browser stops
  mentioning is dropped even if its end event never arrived.
- Losing the page to another app drops every contact.

All listeners are window-level and in the capture phase, so nothing above the
reader can swallow a press. It never cancels a browser default itself.

## What it publishes

One contact, whatever reported it:

```js
{ id: 'finger-3' | 'pointer-1', family: 'finger' | 'mouse' | 'pen', x, y, target, event }
```

- `target` is the element the contact came down on, so a mode can tell whether
  the hand landed on the world or on its own buttons even after the finger has
  wandered.
- `event` is the event that reported it, for a mode that must hold a gesture
  against the browser (`preventDefault`).

## Using it

```js
import { contacts } from '../device/contacts.js';

contacts.on('down', (c) => { if (c.target === canvas) start(c); });
contacts.on('move', (c) => { ... });
contacts.on('up', (c) => { ... });
contacts.on('cancel', (c) => { ... });
```

`contacts.on` returns a function that unsubscribes; `contacts.live` is a map of
the contacts still on the glass; `contacts.reset()` drops them all.

There is one instance per page, exported as `contacts`. A new mode imports it —
it does not create a second reader and it does not listen to the device for
itself.

## Subscribers today

`controls/controls.js` (pads and arrows), `controls/input.js` (pinch, start card),
`build/gestures.js` (build taps, drags, camera).
