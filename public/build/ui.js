import { PRIMS, primLabel } from './prims.js';

// ---------------------------------------------------------------------------
// The builder's furniture.
//
// Everything you can press in build mode, built here and nowhere else: the tool
// row, the modifier row, the coordinate and snapping switches, the primitive
// palette, the property panel and the long-press menu. It reports presses and
// prints state; it never edits an object, which keeps the editor the only thing
// that changes the region.
// ---------------------------------------------------------------------------

const TOOLS = [
  ['select', 'Select'],
  ['translate', 'Move'],
  ['rotate', 'Rotate'],
  ['scale', 'Scale'],
  ['create', 'Create'],
  ['edit', 'Edit'],
];

const MODS = [
  ['multi', 'Multi'],
  ['copy', 'Copy'],
  ['snap', 'Snap'],
  ['center', 'Centre'],
  ['uniform', 'Uniform'],
  ['uv', 'Stretch UV'],
  ['linked', 'Linked'],
  ['face', 'Face'],
];

const TABS = [
  ['general', 'General'],
  ['transform', 'Transform'],
  ['geometry', 'Geometry'],
  ['material', 'Material'],
];

const SPACES = { world: 'World', local: 'Local', reference: 'Reference' };

// The walk sticks are the builder's feet, so they belong to the world and never
// under the furniture. These are the measurements the band below the tools bar is
// worked out from, and they match style.css: the pad is a 124px circle and the
// bottom sheets keep 6px off the screen edge.
const PAD_SIZE = 124;
const SHEET_MARGIN = 6;
const PAD_GAP = 10;

function button(text, onclick, id) {
  const b = document.createElement('button');
  b.type = 'button';
  b.textContent = text;
  if (id) b.id = id;
  b.addEventListener('click', onclick);
  return b;
}

function row(id) {
  const r = document.createElement('div');
  r.className = 'build-row';
  if (id) r.id = id;
  return r;
}

export function createBuildUI(cb) {
  const root = document.getElementById('build');
  root.innerHTML = '';

  const bar = document.createElement('div');
  bar.id = 'build-toolbar';

  // --- tools ---------------------------------------------------------------

  const toolsRow = row('build-tools');
  const toolButtons = new Map();
  for (const [id, label] of TOOLS) {
    const b = button(label, () => cb.onTool(id));
    b.dataset.tool = id;
    toolsRow.append(b);
    toolButtons.set(id, b);
  }

  // --- modifiers -----------------------------------------------------------

  const modsRow = row('build-mods');
  const modButtons = new Map();
  for (const [id, label] of MODS) {
    const b = button(label, () => cb.onModifier(id));
    b.dataset.mod = id;
    modsRow.append(b);
    modButtons.set(id, b);
  }

  // --- coordinate, snapping, history, camera -------------------------------

  const metaRow = row('build-meta');
  const spaceBtn = button('World', () => cb.onSpace());
  const snapBtn = button('Snap 0.25 m', () => cb.onSnap());
  const undoBtn = button('Undo', () => cb.onUndo());
  const redoBtn = button('Redo', () => cb.onRedo());
  const focusBtn = button('Focus', () => cb.onFocus());
  const resetBtn = button('Reset', () => cb.onReset());
  const doneBtn = button('Done', () => cb.onClose());
  metaRow.append(spaceBtn, snapBtn, undoBtn, redoBtn, focusBtn, resetBtn, doneBtn);

  bar.append(toolsRow, modsRow, metaRow);

  // --- primitive palette ---------------------------------------------------

  const palette = document.createElement('div');
  palette.id = 'build-palette';
  palette.hidden = true;

  const primRow = document.createElement('div');
  primRow.className = 'prim-row';
  const primButtons = new Map();
  for (const p of PRIMS) {
    const b = button(p.label, () => cb.onPrimitive(p.id));
    b.dataset.prim = p.id;
    primRow.append(b);
    primButtons.set(p.id, b);
  }
  const keepBtn = button('Keep creating', () => cb.onKeep());
  keepBtn.dataset.keep = '1';
  palette.append(primRow, keepBtn);

  // --- property panel ------------------------------------------------------

  const props = document.createElement('div');
  props.id = 'build-props';
  props.hidden = true;

  const propsHead = document.createElement('div');
  propsHead.id = 'build-props-head';
  const tabButtons = new Map();
  for (const [id, label] of TABS) {
    const b = button(label, () => cb.onPropsTab(id));
    b.dataset.tab = id;
    propsHead.append(b);
    tabButtons.set(id, b);
  }
  const propsClose = button('×', () => cb.onPropsClose());
  propsHead.append(propsClose);

  const propsBody = document.createElement('div');
  propsBody.id = 'build-props-body';
  props.append(propsHead, propsBody);

  // --- long-press menu -----------------------------------------------------

  const menu = document.createElement('div');
  menu.id = 'build-menu';
  menu.hidden = true;

  const hint = document.createElement('div');
  hint.id = 'build-hint';
  hint.hidden = true;

  root.append(bar, palette, props, menu, hint);

  // -------------------------------------------------------------------------
  // Keeping the sticks out of the furniture.
  //
  // The tools bar runs along the top and the palette or property panel rises
  // from the bottom, which leaves a band of world in between. The sticks are put
  // in that band: the sheets are capped so the band is never shorter than a pad,
  // and the pads and arrow buttons are slid up into it whenever a sheet is open.
  // A pad half behind a palette is a thumb that presses a primitive when it meant
  // to walk, which is the same bug as a stolen touch, only quieter.
  // -------------------------------------------------------------------------

  let padLift = 0;
  let banded = false;
  // Sheets that live outside this file — the script list is one — so a panel
  // built elsewhere still counts towards the band instead of being drawn over a
  // stick by whoever added it.
  const extraSheets = [];

  function keepPadsClear() {
    const style = document.body.style;

    if (root.hidden) {
      if (!banded) return;
      banded = false;
      padLift = 0;
      style.setProperty('--build-lift', '0px');
      style.removeProperty('--build-sheet-max');
      style.removeProperty('--build-top');
      return;
    }
    banded = true;

    const vh = window.innerHeight;
    const tools = bar.getBoundingClientRect();
    // Read by the hint, so it hangs under the tool rows instead of over the pads.
    style.setProperty('--build-top', `${Math.round(tools.bottom)}px`);

    // A sheet may use everything under the tools bar except one pad and the air
    // around it. Short screens get a short sheet, which scrolls, rather than one
    // that eats the band and leaves the sticks nowhere to stand.
    const room = vh - tools.bottom - PAD_SIZE - PAD_GAP * 3;
    style.setProperty('--build-sheet-max', `${Math.round(Math.max(88, Math.min(vh * 0.52, room)))}px`);

    // Both sheets hang off the bottom edge with the same left and right, so where
    // they are both open they overlap: the taller one is what the sticks clear.
    const sheet = [palette, props, ...extraSheets]
      .filter((el) => !el.hidden)
      .reduce((tallest, el) => Math.max(tallest, el.offsetHeight), 0);

    const pad = document.getElementById('pad-move');
    // How far the pads already stand off the bottom edge, lift included. The rest
    // of that number is the stylesheet's business — the tool bar, the keyboard,
    // the browser's own chrome — so it is measured rather than worked out twice.
    const standing = pad ? vh - pad.getBoundingClientRect().bottom : SHEET_MARGIN + 52;
    const natural = Math.max(0, standing - padLift);

    // Clear the tallest open sheet, but never climb into the tools bar: when the
    // two cannot both be had, the sticks win and the sheet scrolls.
    const clear = sheet ? Math.max(natural, SHEET_MARGIN + sheet + PAD_GAP) : natural;
    const ceiling = vh - tools.bottom - PAD_GAP - PAD_SIZE;
    padLift = Math.max(0, Math.min(clear, Math.max(ceiling, natural)) - natural);
    style.setProperty('--build-lift', `${Math.round(padLift)}px`);
  }

  const reband = () => keepPadsClear();
  addEventListener('resize', reband);
  addEventListener('orientationchange', reband);
  window.visualViewport?.addEventListener('resize', reband);

  // A sheet that grows or shrinks — a tab with more fields in it, a rotation
  // reflowing its grid, a selection arriving through a door that never called
  // sync — has to carry the sticks with it, or they end up under it again. The
  // observer watches the sheets themselves, so no caller can forget.
  const watcher = typeof ResizeObserver === 'function' ? new ResizeObserver(() => keepPadsClear()) : null;
  watcher?.observe(palette);
  watcher?.observe(props);

  function observeSheet(el) {
    if (!el || extraSheets.includes(el)) return;
    extraSheets.push(el);
    watcher?.observe(el);
    keepPadsClear();
  }

  // -------------------------------------------------------------------------
  // State, printed back.
  // -------------------------------------------------------------------------

  let currentTab = 'transform';
  let records = [];

  function setActive(on) {
    root.hidden = !on;
    if (!on) {
      menu.hidden = true;
      hint.hidden = true;
      props.hidden = true;
      palette.hidden = true;
    }
    keepPadsClear();
  }

  function sync(state) {
    for (const [id, b] of toolButtons) b.classList.toggle('on', state.tool === id);
    for (const [id, b] of modButtons) b.classList.toggle('on', !!state.modifiers[id]);
    spaceBtn.textContent = SPACES[state.space] || 'World';
    snapBtn.textContent = state.modifiers.snap
      ? `Snap ${state.snap.translate} m · ${state.snap.rotate}° · ${state.snap.scale} m`
      : 'Snap off';
    snapBtn.classList.toggle('on', !!state.modifiers.snap);
    undoBtn.disabled = !state.canUndo;
    redoBtn.disabled = !state.canRedo;
    currentTab = state.propsTab || currentTab;
    for (const [id, b] of tabButtons) b.classList.toggle('on', id === currentTab);

    palette.hidden = !(state.tool === 'create');
    for (const [id, b] of primButtons) b.classList.toggle('on', id === state.prim);
    keepBtn.classList.toggle('on', !!state.keep);

    props.hidden = !(state.propsOpen && records.length > 0);
    if (!props.hidden) renderProps(records);

    // A sheet just opened or closed, so the band under the tools bar changed.
    keepPadsClear();
  }

  // -------------------------------------------------------------------------
  // The property panel: numbers as another way to hold the same handles.
  // -------------------------------------------------------------------------

  function field(label, ...inputs) {
    const l = document.createElement('label');
    l.textContent = label;
    const wrap = document.createElement('div');
    wrap.className = 'xyz';
    wrap.append(...inputs);
    propsBody.append(l, wrap);
  }

  function num(value, onchange, step = '0.05') {
    const i = document.createElement('input');
    i.type = 'number';
    i.step = step;
    i.value = String(value);
    i.addEventListener('change', () => {
      const n = Number(i.value);
      if (Number.isFinite(n)) onchange(n);
      else i.value = String(value);
    });
    return i;
  }

  function triple(obj, onchange, step) {
    // Three decimals is finer than a handle can drag, and a field of twenty digits
    // is a field you cannot read.
    return ['x', 'y', 'z'].map((axis) => {
      const raw = obj[axis] ?? 0;
      return num(Math.round(raw * 1000) / 1000, (v) => onchange(axis, v), step);
    });
  }

  function renderProps(sel) {
    records = sel;
    if (!sel.length) return;
    const o = sel[0];
    propsBody.innerHTML = '';

    const head = document.createElement('label');
    head.textContent = sel.length > 1 ? `${sel.length} selected` : o.name;
    propsBody.append(head, document.createElement('span'));

    if (currentTab === 'general') {
      const name = document.createElement('input');
      name.type = 'text';
      name.value = sel.length > 1 ? '' : o.name;
      name.placeholder = sel.length > 1 ? 'multiple' : '';
      name.addEventListener('change', () => cb.onField({ tab: 'general', key: 'name', value: name.value }));
      field('Name', name);
    } else if (currentTab === 'geometry') {
      const select = document.createElement('select');
      for (const p of PRIMS) {
        const opt = document.createElement('option');
        opt.value = p.id;
        opt.textContent = p.label;
        select.append(opt);
      }
      select.value = o.type;
      select.addEventListener('change', () => cb.onField({ tab: 'geometry', key: 'type', value: select.value }));
      field('Primitive', select);
    } else if (currentTab === 'material') {
      const color = document.createElement('input');
      color.type = 'color';
      color.value = o.color;
      color.addEventListener('input', () => cb.onField({ tab: 'material', key: 'color', value: color.value }));
      field('Colour', color);

      const alpha = document.createElement('input');
      alpha.type = 'range';
      alpha.min = '0.05';
      alpha.max = '1';
      alpha.step = '0.01';
      alpha.value = String(o.alpha);
      alpha.addEventListener('input', () => cb.onField({ tab: 'material', key: 'alpha', value: Number(alpha.value) }));
      field('Transparent', alpha);
    } else {
      field('Position', ...triple(o.pos, (axis, v) => cb.onField({ tab: 'transform', key: 'pos', axis, value: v }), '0.01'));
      field('Rotation', ...triple(o.rot, (axis, v) => cb.onField({ tab: 'transform', key: 'rot', axis, value: v }), '1'));
      field('Dimensions', ...triple(o.size, (axis, v) => cb.onField({ tab: 'transform', key: 'size', axis, value: v }), '0.05'));
    }
  }

  function showProps(sel) {
    records = sel;
    if (!sel.length) {
      props.hidden = true;
      keepPadsClear();
      return;
    }
    props.hidden = false;
    renderProps(sel);
    keepPadsClear();
  }

  function hideProps() {
    props.hidden = true;
    keepPadsClear();
  }

  function showMenu(items) {
    menu.innerHTML = '';
    for (const item of items) {
      const b = button(item.label, () => {
        menu.hidden = true;
        item.action();
      });
      if (item.disabled) b.disabled = true;
      menu.append(b);
    }
    menu.hidden = false;
  }

  function hideMenu() {
    menu.hidden = true;
  }

  function showHint(text) {
    if (!text) {
      hint.hidden = true;
      return;
    }
    hint.textContent = text;
    hint.hidden = false;
  }

  function hideHint() {
    hint.hidden = true;
  }

  function toastPrim(type) {
    showHint(`${primLabel(type)} — tap the world to place`);
    setTimeout(() => {
      if (hint.textContent.startsWith(primLabel(type))) hint.hidden = true;
    }, 1600);
  }

  return {
    setActive,
    sync,
    observeSheet,
    showProps,
    hideProps,
    showMenu,
    hideMenu,
    showHint,
    hideHint,
    toastPrim,
    get tab() {
      return currentTab;
    },
  };
}
