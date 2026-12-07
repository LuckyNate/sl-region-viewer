# script — the editor and its stand-in compiler

`public/script/` — fourteen modules. Build mode's **Scripts** button opens the
contents of the selected prim; **inventory** lists the scripts you carry. Either
opens the same editor.

## The editor

`editor.js` is a real textarea for the Android keyboard with the colouring
painted underneath it, tabs for the open scripts, a symbol bar for the characters
a phone keyboard hides, and a compiler output list where tapping an error puts
the caret on it.

`documents.js` keeps the open scripts: two revisions each, the buffers and the
drafts, so an edit made during a save is not overwritten by the reply. Drafts are
written to local storage while you type, so an activity restart gives the source
back marked `draft recovered`; a draft is never uploaded on its own.

`panels.js` draws the prim contents sheet from the task inventory rather than
keeping state of its own. `language.js` is LSL as
data: tokens, completions, indentation, and the function names the checker
accepts.

## Where it sits

The editor is a workspace panel rather than a page: it rises from the bottom of
the screen and takes a little over half of it, and the world is cut above it
rather than running behind it — measured by `controls/dock.js` when a script is
opened from inventory, and by the builder's own docking when it is opened from a
prim. The tool bar and the pads stand where the code is now, so they go with the
panel while it is open, and closing it gives all three back. With the soft
keyboard up the panel shrinks, keeping the code and a strip of world both
readable instead of pushing the picture off the top. It rises into place and
sinks back out over 150ms rather than appearing, the way the band under it does.

## Where scripts live

- `taskinventory.js` — the scripts inside a prim, kept on the prim's own record,
  because contents belong to the object.
- `agentinventory.js` — the scripts carried in personal inventory, and the
  watch that tells the inventory pane to draw itself again when one is made,
  renamed or taken out of a prim. `index.js` hands the pane the source it files
  them by ([inventory](inventory.md)); the folders are not its business.
- `assets.js` — source in and out: the host's asset endpoints
  (`/api/scripts/<assetId>`), or the device when the viewer is installed with no
  host to ask. The toast says which of the two happened.

## What "running" means

There is still no simulator, but there is now a real interpreter in the viewer.
`check.js` is the compiler stand-in, shared by the host and the phone so a script
cannot pass in one place and fail in the other: it reports unterminated strings
and comments, unbalanced brackets, unknown `ll` functions and a missing `default`
state. It reads source; it does not run it. `interpreter.js` does, below.
`runtime.js` still owns the prim's running flag, the reset count and the journal,
which is what the world keeps when the viewer is not the one running the script.

`diagnostics.js` ties compiler results to the revision they were about rather
than to whatever is on screen now, and `index.js` wires the lot together, hanging
it off the builder.

## interpreter.js — what runs now

A script that passes the checker can be started, and this is what starts it. It
is an AST walker over an LSL subset — no `eval`, no `new Function`, nothing that
turns a string into code — and it touches the world only through the `world`
object it is handed, which is why a Node test can run a whole script against a
fake world with no picture at all.

```js
createInterpreter({ objects, world, onSay, now })
  -> { start(id, source), stop(id), restart(id), touch(id, event),
       listen(id, message), tick(ms), status(id), errors(id) }
```

`start` compiles then fires `on_rez` and `state_entry`; a compile failure returns
`{ ok: false, errors }` in the checker's own shape, so the editor's error list
shows either one. `status(id)` answers `{ running, state, error, timer }`, and a
script that hit a limit reports it in `error` rather than throwing into the frame
loop.

The language: `default` and named states with `state X;`, events, typed globals,
functions with parameters (a bare name with no return type is accepted as one
that returns nothing), `if`/`else`, `while`, `do`/`while`, `for`, `return`,
`jump` with `@label;`, casts like `(string)n`, `++`/`--`, compound assignment,
list literals and indexing, and vector/rotation literals with component access.

Events wired: `state_entry`, `state_exit`, `on_rez` (before the first
`state_entry`), `touch_start`, `touch`, `touch_end`, `timer` and `listen`.
`state X;` runs `state_exit` then `state_entry`; `llResetScript` starts the script
over; `llDie` stops it and tells the world.

The natives are the ones a thing in a region can actually do: say and shout on a
channel, move and turn and resize, set text and colour and alpha, start and stop
timers, open and close listeners, read what was touched, and the string, list,
maths and vector/rotation functions the language documents. A name the language
lists but this file does not implement — sensors, HTTP, link messages,
permissions — stops the script with `… is not available in this viewer` instead
of quietly doing nothing, so the author is told rather than puzzled.

Limits are enforced, not hoped for: 100,000 statements per event call, 200,000
across every script in one `tick`, 64 nested calls, and a timer that missed its
moment fires at most 50 times at once. `llSleep` returns immediately rather than
blocking the viewer, which is the one deviation a phone forces.

Known gaps, plainly: `changed` and `attach` parse and are never raised; `llGetKey`
is derived from the prim id rather than being a region-wide identifier; a float that lands on a
whole number prints without decimals; sounds, particles and physics pushes are
accepted and do nothing. The interpreter and the checker agree on function names
because they read the same table, so a name the editor offers always compiles and
a name it colours red never does.

## host.js — the world a script touches

The interpreter is world-blind on purpose; `host.js` is the world. It is the one
file that knows both what `llSetPos` means to a script and what moving a prim or
a `.glb` prop means to the viewer, so no script reaches the scene graph, the DOM
or the network.

```js
createScriptHost({ model, props, say, hud, assets })
  -> { objects, interpreter, world, setRunning, runAll, tick, sync }
```

A prim is patched through `build.model` (`pos`, `size`, `quat`, `name`, `colour`,
`alpha`) and removed with it; a prop is moved by its holder, hidden rather than
deleted when a script dies, because the region file still says it is there. A
script id is `object#item`, cut from the right, because a prop's own id has a `#`
in it (`0-0:crate.glb#2`).

`runtime.js` still keeps the running flag — the record says what was asked — and
the host is told: `toggleRun` in the editor now compiles the source and starts it,
and a prim whose script was left running starts again with the region.
`main.js` calls `tick(dt)` each frame, so a timer that moves a prim is one frame
old at most. `llSetText` is kept on the object where the property panel can show
it: nothing draws floating text yet, and the host does not pretend otherwise.

Not raised yet: `touch_*` has no picking path in play mode, and `changed` and
`attach` parse but never fire. Sensors, HTTP and link messages stop the script
with `… is not available in this viewer`.

## objects.js — what a script can address

A prim and a `.glb` prop are made by different systems, and a script should not
have to know which is which. `createWorldObjects()` is the table it asks instead:
`{ add, get, has, remove, all, byCell, changed }`, where a record carries an id,
a `kind` of `prim` or `prop`, the cell it stands in, its position and name. Props
are named for where they came from — `propId(cell, model, index)` gives
`0-0:crate.glb#2` — because a region file has no ids of its own and a counter
would not survive a reload. The registry owns membership only; the object owns
its state, so there is never a second copy of a position to disagree with the
mesh.
