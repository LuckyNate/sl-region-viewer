import { PRIMS, primLabel } from './prims.js';
import { shapeControls } from './volume.js';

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

// How much air the world keeps between itself and the bands its tools are docked
// in, and the shortest world worth looking at: past this a sheet stops growing
// and scrolls instead of squeezing the picture away.
const DOCK_GAP = 6;
const MIN_WORLD = 180;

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
  // The material library the viewer loaded, if any: the Material tab lists what
  // it holds and nothing else. A build with no library keeps the colour fields.
  const materials = cb.materials || null;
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
  // Docking the tools, never floating them.
  //
  // The furniture does not sit over the world: the world's own box is cut short
  // by the two bands it is docked in (style.css takes --world-top and
  // --world-bottom off #view), so a palette opening pushes the bottom of the
  // world up rather than covering it. The sticks then stand on the bottom edge of
  // what is left, which is where a thumb already is.
  //
  // The top band is measured here because only this file knows how many rows the
  // tool bar wrapped to. The bottom band is the tallest thing docked there: an
  // open sheet, or the viewer's own tool bar when the builder has none open.
  // -------------------------------------------------------------------------

  let docked = false;
  // Sheets that live outside this file — the script list is one — so a panel
  // built elsewhere is docked like the rest instead of being drawn over the world
  // by whoever added it.
  const extraSheets = [];

  function dock() {
    const style = document.body.style;

    if (root.hidden) {
      if (!docked) return;
      docked = false;
      style.removeProperty('--world-top');
      style.removeProperty('--world-bottom');
      style.removeProperty('--build-top');
      style.removeProperty('--build-sheet-max');
      return;
    }
    docked = true;

    const vh = window.innerHeight;
    const tools = bar.getBoundingClientRect();
    // Read by the hint, so it hangs just inside the top of the world.
    style.setProperty('--build-top', `${Math.round(tools.bottom)}px`);
    style.setProperty('--world-top', `${Math.round(tools.bottom + DOCK_GAP)}px`);

    // A sheet may use everything under the tool bar except a world worth seeing:
    // a short screen gets a short sheet, which scrolls, rather than one that
    // squeezes the picture away.
    const room = vh - tools.bottom - DOCK_GAP - MIN_WORLD;
    style.setProperty('--build-sheet-max', `${Math.round(Math.max(88, Math.min(vh * 0.52, room)))}px`);

    // Both sheets hang off the bottom edge with the same left and right, so where
    // they are both open they overlap: the tallest one is the band. The viewer's
    // own tool bar owns that edge whenever no sheet is covering it.
    let bottom = 0;
    for (const el of [document.getElementById('tools'), palette, props, ...extraSheets]) {
      if (!el || el.hidden) continue;
      const r = el.getBoundingClientRect();
      if (r.height > 0) bottom = Math.max(bottom, vh - r.top + DOCK_GAP);
    }
    style.setProperty('--world-bottom', `${Math.round(bottom)}px`);
  }

  const reband = () => dock();
  addEventListener('resize', reband);
  addEventListener('orientationchange', reband);
  window.visualViewport?.addEventListener('resize', reband);

  // A sheet that grows or shrinks — a tab with more fields in it, a rotation
  // reflowing its layout, a selection arriving through a door that never called
  // sync — has to carry the world's edge with it, or the tools end up over the
  // picture again. The observer watches the sheets themselves, so no caller can
  // forget.
  const watcher = typeof ResizeObserver === 'function' ? new ResizeObserver(() => dock()) : null;
  watcher?.observe(palette);
  watcher?.observe(props);

  function observeSheet(el) {
    if (!el || extraSheets.includes(el)) return;
    extraSheets.push(el);
    watcher?.observe(el);
    dock();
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
    dock();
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

    // A sheet just opened or closed, so the bands the world is cut by changed.
    dock();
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

      // Physics is the one switch here that changes what the prim does rather
      // than what it looks like: on, it falls; off, it stands where it was put.
      const physical = document.createElement('input');
      physical.type = 'checkbox';
      physical.checked = sel.every((r) => !!r.physical);
      physical.addEventListener('change', () =>
        cb.onField({ tab: 'general', key: 'physical', value: physical.checked })
      );
      field('Physical', physical);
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

      // The shape block, one slider per parameter this prim's shape has. The
      // readout sits in the label so dragging shows the number without the panel
      // being rebuilt: a control recreated mid-drag would drop the finger.
      const shape = o.shape || {};
      for (const [key, label, min, max, step] of shapeControls(o.type)) {
        const words = (v) =>
          `${label} ${Number(v).toFixed(step < 1 ? 2 : 0)}${key === 'twist' ? '\u00b0' : ''}`;
        const range = document.createElement('input');
        range.type = 'range';
        range.min = String(min);
        range.max = String(max);
        range.step = String(step);
        range.value = String(shape[key] ?? min);

        const line = document.createElement('label');
        line.textContent = words(range.value);

        range.addEventListener('input', () => {
          line.textContent = words(range.value);
          cb.onField({ tab: 'geometry', key: 'shape', axis: key, value: Number(range.value), live: true });
        });
        // Letting go records one history entry and redraws the panel in step with
        // the shape that was just made.
        range.addEventListener('change', () => {
          cb.onField({ tab: 'geometry', key: 'shape', axis: key, value: Number(range.value) });
        });

        const wrap = document.createElement('div');
        wrap.className = 'xyz';
        wrap.append(range);
        propsBody.append(line, wrap);
      }
    } else if (currentTab === 'material') {
      const list = materials?.list?.() || [];
      if (list.length) {
        const select = document.createElement('select');
        select.append(new Option('colour only', ''));
        for (const item of list) select.append(new Option(item.label, item.name));
        select.value = o.material || '';
        select.addEventListener('change', () =>
          cb.onField({ tab: 'material', key: 'material', value: select.value || null })
        );
        field('Material', select);
      }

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

      // The PBR numbers, over the material's own: a roughness or metalness of
      // its own is what makes one prim stand out from the wall it came from.
      const roughness = document.createElement('input');
      roughness.type = 'range';
      roughness.min = '0';
      roughness.max = '1';
      roughness.step = '0.01';
      roughness.value = String(Number.isFinite(o.roughness) ? o.roughness : 0.7);
      roughness.addEventListener('input', () =>
        cb.onField({ tab: 'material', key: 'roughness', value: Number(roughness.value), live: true })
      );
      field('Roughness', roughness);

      const metalness = document.createElement('input');
      metalness.type = 'range';
      metalness.min = '0';
      metalness.max = '1';
      metalness.step = '0.01';
      metalness.value = String(Number.isFinite(o.metalness) ? o.metalness : 0.1);
      metalness.addEventListener('input', () =>
        cb.onField({ tab: 'material', key: 'metalness', value: Number(metalness.value), live: true })
      );
      field('Metalness', metalness);

      // An image from the phone, as a material of its own: PNG, JPEG or TIFF,
      // read here and kept on the device ([materials](materials.md)).
      if (cb.onTexture) {
        const image = document.createElement('input');
        image.type = 'file';
        image.accept = 'image/png,image/jpeg,image/webp,image/tiff,image/*';
        image.addEventListener('change', () => {
          const file = image.files && image.files[0];
          if (file) cb.onTexture(file);
          image.value = '';
        });
        field('Image', image);
      }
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
      dock();
      return;
    }
    props.hidden = false;
    renderProps(sel);
    dock();
  }

  function hideProps() {
    props.hidden = true;
    dock();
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
