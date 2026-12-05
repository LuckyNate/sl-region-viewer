# script — the editor and its stand-in compiler

`public/script/` — eleven modules. Build mode's **Scripts** button opens the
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

There is no simulator. `check.js` is the compiler stand-in, shared by the host
and the phone so a script cannot pass in one place and fail in the other: it
reports unterminated strings and comments, unbalanced brackets, unknown `ll`
functions and a missing `default` state, and says nothing about whether a script
would work. `runtime.js` runs, stops and resets by putting a flag and a reset
count on the record, journalled like every other change. Nothing executes.

`diagnostics.js` ties compiler results to the revision they were about rather
than to whatever is on screen now, and `index.js` wires the lot together, hanging
it off the builder.
