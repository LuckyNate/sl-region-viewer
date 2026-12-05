// ---------------------------------------------------------------------------
// The inventory pane: the tree, drawn.
//
// A viewer's inventory is not a list. It is folders with things in them, and
// things you drag from one folder to another — so this draws one tree over
// everything the viewer carries, from the sources it is handed rather than from
// a copy of them: the scripts in personal inventory and the landmarks saved from
// the map. A source says what it holds and how to open, rename, rez or delete one
// of its things; nothing here reads an item's inside.
//
// The folders are the pane's own shape (store.js). Two ways to build one, because
// a phone has no right-click: a folder's own **+** makes a folder inside it, and
// a row that is pressed and held lifts and follows the finger until it is let go
// over another folder — a hold rather than a swipe, because a swipe down a list on
// a phone is the list scrolling. Let go over the empty space under the tree and
// the row goes back to the top, so nothing is ever stuck in a folder.
//
// Every row carries its actions as buttons, the rule for the whole viewer: a
// gesture is a shortcut, never the only way to reach something. A tap on a name
// opens it, **✎** renames it, and **×** deletes it — a folder's × moves what is
// inside it up a level rather than taking it away.
// ---------------------------------------------------------------------------

const HOLD = 260; // ms of press before a row lifts under a finger
const SLIP = 6; // px a mouse travels before it lifts straight away
const ROOT = '';

export function createInventoryPane({ host, tree, sources = [] }) {
  if (!host || !tree) return null;

  const bar = document.createElement('div');
  bar.className = 'invbar';
  const list = document.createElement('div');
  list.className = 'invtree';
  const count = document.createElement('span');
  count.className = 'invcount';
  host.append(bar, list);

  // The row being dragged, and the press that lifted it.
  let drag = null;

  const byName = (a, b) => String(a.name).localeCompare(String(b.name), undefined, { sensitivity: 'base' });

  function itemsOf(source) {
    try {
      return source.items() || [];
    } catch (err) {
      console.warn('[inventory] a source did not answer', err);
      return [];
    }
  }

  const keyOf = (source, item) => `${source.key}:${item.id}`;

  function button(text, className, onclick) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = className;
    b.textContent = text;
    b.addEventListener('click', (e) => {
      e.stopPropagation();
      onclick(e);
    });
    return b;
  }

  // --- the rows ------------------------------------------------------------

  function startRename(label, value, commit) {
    const input = document.createElement('input');
    input.type = 'text';
    input.className = 'invnameinput';
    input.value = value;
    input.spellcheck = false;
    input.autocapitalize = 'sentences';
    input.setAttribute('enterkeyhint', 'done');
    label.replaceWith(input);
    input.focus();
    input.select();

    let done = false;
    const finish = (keep) => {
      if (done) return;
      done = true;
      const text = input.value.trim();
      input.replaceWith(label);
      if (keep && text && text !== value) commit(text);
      else paint();
    };
    input.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        finish(true);
      } else if (e.key === 'Escape') {
        e.preventDefault();
        finish(false);
      }
    });
    input.addEventListener('blur', () => finish(true));
  }

  function folderRow(f, depth) {
    const row = document.createElement('div');
    row.className = 'invrow folder';
    row.dataset.folder = f.id;
    row.style.setProperty('--depth', String(depth));

    const open = tree.isOpen(f.id);
    const tog = button(open ? '▾' : '▸', 'invtog', () => tree.toggleOpen(f.id));
    tog.setAttribute('aria-label', open ? 'close this folder' : 'open this folder');

    const label = document.createElement('button');
    label.type = 'button';
    label.className = 'invname';
    label.textContent = f.name;
    label.addEventListener('click', () => tree.toggleOpen(f.id));

    const acts = document.createElement('div');
    acts.className = 'invacts';
    acts.append(
      button('+', 'invact', () => tree.createFolder('New Folder', f.id)),
      button('✎', 'invact', (e) => {
        e.stopPropagation();
        startRename(label, f.name, (name) => tree.renameFolder(f.id, name));
      }),
      button('×', 'invact danger', () => tree.removeFolder(f.id))
    );

    row.append(tog, label, acts);
    lift(row, 'folder', { kind: 'folder', id: f.id, name: f.name });
    return row;
  }

  function itemRow(source, item, depth) {
    const row = document.createElement('div');
    row.className = 'invrow item';
    row.dataset.key = keyOf(source, item);
    row.style.setProperty('--depth', String(depth));

    const ghost = document.createElement('span');
    ghost.className = 'invtog ghost';

    const label = document.createElement('button');
    label.type = 'button';
    label.className = 'invname';
    label.append(document.createTextNode(item.name));
    if (item.meta) {
      const meta = document.createElement('span');
      meta.className = 'invmeta';
      meta.textContent = item.meta;
      label.append(meta);
    }
    label.addEventListener('click', () => source.open?.(item));

    const acts = document.createElement('div');
    acts.className = 'invacts';
    for (const act of source.actions?.(item) || []) acts.append(button(act.label, 'invact', () => act.run()));
    acts.append(
      button('✎', 'invact', (e) => {
        e.stopPropagation();
        startRename(label, item.name, (name) => {
          source.rename?.(item, name);
          paint();
        });
      })
    );
    if (source.remove) acts.append(button('×', 'invact danger', () => source.remove(item)));

    row.append(ghost, label, acts);
    lift(row, 'item', { kind: 'item', key: row.dataset.key, name: item.name });
    return row;
  }

  // --- painting ------------------------------------------------------------

  function paint() {
    list.innerHTML = '';
    drag = null;

    const kids = new Map();
    for (const f of tree.folders()) {
      const parent = f.parent || ROOT;
      if (!kids.has(parent)) kids.set(parent, []);
      kids.get(parent).push(f);
    }

    const held = new Map();
    let total = 0;
    for (const source of sources) {
      for (const item of itemsOf(source)) {
        const parent = tree.placeOf(keyOf(source, item)) || ROOT;
        if (!held.has(parent)) held.set(parent, []);
        held.get(parent).push({ source, item });
        total++;
      }
    }

    const walk = (parent, depth) => {
      for (const f of (kids.get(parent) || []).sort(byName)) {
        list.append(folderRow(f, depth));
        if (tree.isOpen(f.id)) walk(f.id, depth + 1);
      }
      for (const { source, item } of (held.get(parent) || []).sort((a, b) => byName(a.item, b.item))) {
        list.append(itemRow(source, item, depth));
      }
    };
    walk(ROOT, 0);

    if (!total && !tree.folders().length) {
      const empty = document.createElement('div');
      empty.className = 'invempty';
      empty.textContent = 'nothing carried yet — a script from the builder, or a landmark from the map';
      list.append(empty);
    }
    count.textContent = `${total} item${total === 1 ? '' : 's'}`;
  }

  function paintBar() {
    bar.innerHTML = '';
    bar.append(button('+ folder', 'invnew', () => tree.createFolder('New Folder', ROOT)));
    for (const source of sources) {
      if (!source.create) continue;
      bar.append(button(source.create.label, 'invnew', () => source.create.run()));
    }
    bar.append(count);
  }

  // --- the drag ------------------------------------------------------------

  // Where a lifted row would land: a folder's own row, anywhere else in the
  // inventory (the top), or nowhere worth dropping on.
  function targetAt(x, y) {
    const el = document.elementFromPoint(x, y);
    if (!el) return null;
    const folder = el.closest('.invrow.folder');
    if (folder) return { folder: folder.dataset.folder };
    if (el.closest('#invpanel')) return { folder: ROOT };
    return null;
  }

  function shade(to) {
    for (const row of list.querySelectorAll('.invrow.droptarget')) row.classList.remove('droptarget');
    if (!to || to.folder === ROOT) return;
    list.querySelector(`.invrow.folder[data-folder="${to.folder}"]`)?.classList.add('droptarget');
  }

  function drop(held, to) {
    if (!to) return;
    if (held.kind === 'folder') tree.moveFolder(held.id, to.folder);
    else tree.place(held.key, to.folder);
  }

  function lift(row, kind, payload) {
    row.addEventListener('pointerdown', (e) => {
      if (e.button) return;
      if (e.target.closest('.invact, .invtog, input')) return;

      const started = { ...payload, pointerId: e.pointerId, x: e.clientX, y: e.clientY, armed: false, ghost: null, mode: kind };
      drag = started;

      const chip = document.createElement('div');
      chip.className = 'invdrag';
      chip.textContent = started.name;

      const arm = (x, y) => {
        if (started.armed) return;
        started.armed = true;
        row.classList.add('lifting');
        document.body.append(chip);
        place(x, y);
      };

      const place = (x, y) => {
        chip.style.left = `${x}px`;
        chip.style.top = `${y - 22}px`;
      };

      const timer = setTimeout(() => arm(e.clientX, e.clientY), HOLD);

      const move = (ev) => {
        if (drag !== started || ev.pointerId !== started.pointerId) return;
        const far = Math.hypot(ev.clientX - started.x, ev.clientY - started.y);
        if (!started.armed) {
          // Before it lifts, travel is a scroll of the list; the hold is what
          // takes the row out of the list. A mouse has no scroll to protect, so
          // it lifts as soon as it is dragged.
          if (far > 10) clearTimeout(timer);
          if (ev.pointerType !== 'mouse' || far < SLIP) return;
          arm(ev.clientX, ev.clientY);
          return;
        }
        place(ev.clientX, ev.clientY);
        shade(targetAt(ev.clientX, ev.clientY));
        if (ev.cancelable) ev.preventDefault();
      };

      const end = (ev) => {
        clearTimeout(timer);
        window.removeEventListener('pointermove', move);
        window.removeEventListener('pointerup', end);
        window.removeEventListener('pointercancel', end);
        row.classList.remove('lifting');
        chip.remove();
        if (!started.armed) {
          if (drag === started) drag = null;
          return;
        }
        // A row that lifted is being dragged, not pressed: the click that follows
        // a release must not land on whatever the row was let go over — an
        // action button under the finger would delete the thing beside it.
        const swallow = (clickEvent) => {
          clickEvent.stopPropagation();
          clickEvent.preventDefault();
        };
        window.addEventListener('click', swallow, { capture: true, once: true });
        setTimeout(() => window.removeEventListener('click', swallow, { capture: true }), 400);

        const to = targetAt(ev.clientX, ev.clientY);
        shade(null);
        drag = null;
        drop(started, to);
      };

      window.addEventListener('pointermove', move, { passive: false });
      window.addEventListener('pointerup', end);
      window.addEventListener('pointercancel', end);
    });
  }

  // A held row must not also scroll the list underneath it, and a browser only
  // stops scrolling for a touch that says so at the moment it moves.
  list.addEventListener('touchmove', (e) => {
    if (drag?.armed) e.preventDefault();
  }, { passive: false });

  paintBar();
  paint();
  tree.watch(paint);
  for (const source of sources) source.watch?.(paint);

  return { paint };
}
