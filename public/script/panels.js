// ---------------------------------------------------------------------------
// The two lists that touch scripts: what is inside the prim being edited, and
// what is carried in personal inventory.
//
// Visible controls only, because the specification's rule is the viewer's own:
// gestures are a shortcut, never the only way to reach something. Every row
// therefore carries its actions rather than hiding them behind a long press,
// which on a phone is also the gesture most likely to be taken by a scroll.
//
// No state is kept here. Each render is drawn from the inventory it is given, so
// a rename, a deploy or a running change shows up by being asked for again.
// ---------------------------------------------------------------------------

function button(text, className, onclick) {
  const b = document.createElement('button');
  b.type = 'button';
  if (className) b.className = className;
  b.textContent = text;
  b.addEventListener('click', onclick);
  return b;
}

function row({ title, meta, running, onOpen, actions }) {
  const el = document.createElement('div');
  el.className = 'ss-row';

  const head = document.createElement('button');
  head.type = 'button';
  head.className = 'ss-name';
  const dot = document.createElement('span');
  dot.className = `ss-dot${running ? ' on' : ''}`;
  const label = document.createElement('span');
  label.textContent = title;
  head.append(dot, label);
  if (meta) {
    const note = document.createElement('span');
    note.className = 'ss-meta';
    note.textContent = meta;
    head.append(note);
  }
  head.addEventListener('click', onOpen);

  const bar = document.createElement('div');
  bar.className = 'ss-acts';
  for (const [text, fn, cls] of actions) {
    if (!fn) continue;
    bar.append(button(text, cls, (e) => {
      e.stopPropagation();
      fn();
    }));
  }

  el.append(head, bar);
  return el;
}

// The sheet that hangs off the bottom of build mode, under the tools bar and
// above the walk sticks — the same band the palette and the property panel use,
// which is why base.css caps it with the same variable.
export function createContentSheet({ onClose, onNew, onOpen, onRun, onReset, onTake, onDelete }) {
  const root = document.createElement('div');
  root.id = 'script-sheet';
  root.hidden = true;

  const head = document.createElement('div');
  head.className = 'ss-head';
  const title = document.createElement('span');
  title.id = 'ss-title';
  title.textContent = 'Content';
  head.append(title, button('×', 'ss-x', () => onClose()));

  const list = document.createElement('div');
  list.className = 'ss-list';

  const foot = document.createElement('div');
  foot.className = 'ss-foot';
  foot.append(button('+ New Script', 'ss-new', () => onNew()));

  root.append(head, list, foot);

  let prim = null;

  function show(next) {
    prim = next || prim;
    root.hidden = !prim;
    if (!prim) return;
    const contents = prim.contents || [];
    const scripts = contents.filter((item) => item.type === 'script');
    const others = contents.filter((item) => item.type !== 'script');

    title.textContent = `Content — ${prim.name}`;
    list.innerHTML = '';

    if (!scripts.length) {
      const empty = document.createElement('div');
      empty.className = 'ss-empty';
      empty.textContent = 'No scripts in this prim yet.';
      list.append(empty);
    }

    for (const item of scripts) {
      list.append(
        row({
          title: item.name,
          meta: item.running ? 'running' : 'stopped',
          running: item.running,
          onOpen: () => onOpen(item),
          actions: [
            ['Open', () => onOpen(item)],
            [item.running ? 'Stop' : 'Run', () => onRun(item), item.running ? 'on' : ''],
            ['Reset', () => onReset(item)],
            ['To inventory', () => onTake(item)],
            ['Delete', () => onDelete(item), 'danger'],
          ],
        })
      );
    }

    for (const item of others) {
      list.append(row({ title: item.name, meta: item.type, onOpen: () => {}, actions: [] }));
    }
  }

  function hide() {
    root.hidden = true;
    prim = null;
  }

  return { el: root, show, hide, get prim() { return prim; } };
}

// Personal inventory: the same row, drawn into the panel the tool bar already
// opens, so scripts appear where a viewer would keep them.
export function renderAgentInventory({ body, items, onNew, onOpen, onDeploy, onDelete }) {
  if (!body) return;
  body.innerHTML = '';

  const head = document.createElement('div');
  head.className = 'ss-inv-head';
  const label = document.createElement('span');
  label.textContent = `${items.length} script${items.length === 1 ? '' : 's'}`;
  head.append(label, button('+ New', 'ss-inv-new', () => onNew()));
  body.append(head);

  if (!items.length) {
    const empty = document.createElement('div');
    empty.className = 'ss-empty';
    empty.textContent = 'No scripts carried yet.';
    body.append(empty);
    return;
  }

  for (const item of items) {
    body.append(
      row({
        title: item.name,
        meta: 'script',
        onOpen: () => onOpen(item),
        actions: [
          ['Open', () => onOpen(item)],
          ['Deploy', () => onDeploy(item)],
          ['Delete', () => onDelete(item), 'danger'],
        ],
      })
    );
  }
}
