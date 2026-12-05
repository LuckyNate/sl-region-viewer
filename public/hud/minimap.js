import { clamp } from '../world/coords.js';
import { contacts } from '../device/contacts.js';

// ---------------------------------------------------------------------------
// The minimap.
//
// A straight top-down drawing of one region's heightfield, with the agent on top.
// The base is painted once into an offscreen canvas; each update copies it and
// draws the dot, so an open map costs one blit and two shapes rather than a pixel
// loop. Walking over a border repaints it once, with the region you are in.
//
// The chip is furniture, not a fixed corner: it can be dragged anywhere over the
// world and dropped against an edge or a corner, where it docks and stays. It is
// docked to the world's own box rather than the window's, so the tool bar, the
// band above it and the pads are never underneath it, and a chat bar opening —
// which shortens the world — carries a docked map with the edge it sits on.
// ---------------------------------------------------------------------------

const REDRAW_MS = 200;
const LONG_MS = 500; // a hold this long is the viewer's right click
const EDGE = 10; // the margin a docked map keeps from the world's edge
const SNAP = 20; // how close a release has to be to the edge to dock
const SLOP = 6; // how far a finger must travel before it is a drag, not a tap
const STORE = 'rv.map.anchor';

function loadAnchor() {
  try {
    const raw = localStorage.getItem(STORE);
    if (!raw) return null;
    const at = JSON.parse(raw);
    if (!at || ![at.sx, at.sy, at.x, at.y].every((n) => Number.isFinite(n))) return null;
    return at;
  } catch {
    return null;
  }
}

export function createMinimap({ canvas, panel, label, ring, agent, onLongPress, menuOpen }) {
  const ctx = canvas.getContext('2d');
  const size = ring.size;
  // The world's box, which style.css already cuts by the bands and the safe
  // areas: the map is docked to it so it is never under the tool bar or the pads.
  const world = document.getElementById('view');

  let tile = ring.parent;
  let base = null;
  let open = false;
  let drawnAt = 0;
  let anchor = loadAnchor();
  let placedAt = 0;
  let shownAt = null;
  let drag = null;
  let hold = 0;

  function writeLabel() {
    if (!label) return;
    const which = tile.standIn ? 'stand-in' : 'region';
    label.textContent = `${which} ${tile.cell.gx}-${tile.cell.gy} · ${size} m`;
  }
  writeLabel();

  // --- where the chip is ---------------------------------------------------

  // The bottom of the world is not the bottom of the screen: the tool bar owns
  // that edge and the pads stand on it. So a map that is docked low sits above
  // them rather than over a thumb, and a press meant for the map is never also
  // a push on a stick underneath it.
  function stage() {
    const r = world.getBoundingClientRect();
    let bottom = r.bottom;
    const bar = document.getElementById('tools');
    if (bar) bottom = Math.min(bottom, bar.getBoundingClientRect().top);
    const pad = document.getElementById('pad-move');
    const pr = pad ? pad.getBoundingClientRect() : null;
    if (pr && pr.height > 0) bottom = Math.min(bottom, pr.top);
    // A band or the editor can leave very little world: fall back to the box
    // rather than docking the map to nothing.
    if (!(bottom > r.top + 120)) bottom = r.bottom;
    return { left: r.left, top: r.top, right: r.right, bottom };
  }

  function limits() {
    const s = stage();
    const own = panel.getBoundingClientRect();
    return {
      s,
      minX: s.left + EDGE,
      maxX: Math.max(s.left + EDGE, s.right - own.width - EDGE),
      minY: s.top + EDGE,
      maxY: Math.max(s.top + EDGE, s.bottom - own.height - EDGE),
    };
  }

  // The anchor says which edges the map is docked to and, when it is docked to
  // neither, the place it was left in. Written as edges rather than as a place
  // so a rotation or a band opening keeps a docked map on its edge.
  function frame() {
    const { minX, maxX, minY, maxY } = limits();
    const left = anchor.sx === -1 ? minX : anchor.sx === 1 ? maxX : clamp(anchor.x, minX, maxX);
    const top = anchor.sy === -1 ? minY : anchor.sy === 1 ? maxY : clamp(anchor.y, minY, maxY);
    return { left: Math.round(left), top: Math.round(top) };
  }

  function apply() {
    if (!anchor) return;
    const at = frame();
    if (shownAt && shownAt.left === at.left && shownAt.top === at.top) return;
    shownAt = at;
    // Inline, so the corner the stylesheet gives the map is a starting place
    // rather than a rule it has to fight.
    panel.style.right = 'auto';
    panel.style.left = `${at.left}px`;
    panel.style.top = `${at.top}px`;
  }

  function keep() {
    // Left alone until it is first dragged, so a fresh install keeps the corner
    // the stylesheet put it in.
    if (anchor) apply();
  }

  function save() {
    try {
      localStorage.setItem(STORE, JSON.stringify(anchor));
    } catch {
      // A viewer with no storage still drags the map; it just forgets where.
    }
  }

  // Where the release leaves it: an edge or corner if it is close enough to one,
  // otherwise the place it was let go, kept inside the world.
  function dock() {
    const own = panel.getBoundingClientRect();
    const { minX, maxX, minY, maxY } = limits();
    const left = clamp(own.left, minX, maxX);
    const top = clamp(own.top, minY, maxY);
    anchor = {
      sx: left <= minX + SNAP ? -1 : left >= maxX - SNAP ? 1 : 0,
      sy: top <= minY + SNAP ? -1 : top >= maxY - SNAP ? 1 : 0,
      x: Math.round(left),
      y: Math.round(top),
    };
    shownAt = null;
    apply();
    save();
  }

  function dragTo(left, top) {
    anchor = { sx: 0, sy: 0, x: Math.round(left), y: Math.round(top) };
    shownAt = null;
    apply();
  }

  // --- drawing -------------------------------------------------------------

  function paintBase() {
    const N = canvas.width;
    const heights = tile.heights;
    const T = tile.T;
    const rawToMetres = tile.rawToMetres;
    const off = document.createElement('canvas');
    off.width = N;
    off.height = N;
    const bctx = off.getContext('2d');
    const img = bctx.createImageData(N, N);
    const water = tile.meta.waterHeight;
    const land = Math.max(1, T.maxHeight - water);

    for (let py = 0; py < N; py++) {
      for (let px = 0; px < N; px++) {
        const sx = Math.min(T.width - 1, Math.round((px / (N - 1)) * (T.width - 1)));
        // Canvas y runs down, north runs up.
        const sy = Math.min(T.height - 1, Math.round(((N - 1 - py) / (N - 1)) * (T.height - 1)));
        const h = rawToMetres(heights[sy * T.width + sx]);
        const i = (py * N + px) * 4;

        let r;
        let g;
        let b;
        if (h < water) {
          const t = clamp((water - h) / 8, 0, 1);
          r = 44 - 20 * t;
          g = 98 - 42 * t;
          b = 110 - 32 * t;
        } else if (h < water + 0.8) {
          r = 186;
          g = 172;
          b = 126;
        } else {
          const t = clamp((h - water) / land, 0, 1);
          r = 74 + 62 * t;
          g = 106 + 24 * t;
          b = 52 + 46 * t;
        }

        img.data[i] = r;
        img.data[i + 1] = g;
        img.data[i + 2] = b;
        img.data[i + 3] = 255;
      }
    }
    bctx.putImageData(img, 0, 0);
    base = off;
  }

  function draw() {
    if (!base) paintBase();
    const N = canvas.width;
    ctx.drawImage(base, 0, 0);
    // Region coordinates are the ring's, so the map takes the dot's offset
    // inside the region being drawn rather than its position in the ring.
    const ox = agent.pos.x - tile.cell.gx * size;
    const oy = agent.pos.y - tile.cell.gy * size;
    const x = (ox / size) * N;
    const y = (1 - oy / size) * N;
    ctx.fillStyle = '#eaf2f5';
    ctx.strokeStyle = '#eaf2f5';
    ctx.lineWidth = Math.max(2, N * 0.012);
    ctx.beginPath();
    ctx.arc(x, y, N * 0.018, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.moveTo(x, y);
    // Yaw 0 faces +y (north), which is up on the map.
    ctx.lineTo(x + Math.sin(agent.yaw) * N * 0.075, y - Math.cos(agent.yaw) * N * 0.075);
    ctx.stroke();
  }

  // The region you are in changed: draw the new one. Stand-ins have terrain of
  // their own, so there is always a map to show.
  function setCell(cell) {
    const next = ring.tileAt(cell.gx, cell.gy);
    if (!next) return;
    if (next.cell.gx === tile.cell.gx && next.cell.gy === tile.cell.gy) return;
    tile = next;
    base = null;
    writeLabel();
    if (open) draw();
  }

  // Folding and unfolding is all this does. The button that says which it is is
  // the toolbelt's (controls/toolbelt.js), and it reads `open` rather than
  // remembering it, so folding the map by tapping the panel darkens it too.
  function setOpen(next) {
    open = !!next;
    panel.classList.toggle('compact', !open);
    if (open) draw();
    // The chip and the map are different sizes, so a docked map takes its edge
    // again with the panel it has just become.
    shownAt = null;
    keep();
  }

  // The panel redraws on its own clock, so a slow device does not pay for the map
  // on every frame. A docked map also re-takes its edge here, because the world
  // can change size under it — a chat bar opening, a rotation, the keyboard — and
  // because the map itself grows into a fold, which moves the edge it is on.
  function update(now) {
    // Often enough that a folding map takes its edge with it, and rarely enough
    // that the map costs nothing while nothing is moving.
    if (anchor && !drag && now - placedAt > 60) {
      placedAt = now;
      apply();
    }
    if (!open || now - drawnAt < REDRAW_MS) return;
    drawnAt = now;
    draw();
  }

  // --- dragging ------------------------------------------------------------

  // Tapping the panel folds it back to the metadata chip, and opens it again;
  // dragging it moves it. The two are told apart by whether the hand travelled
  // further than a thumb wobbles, so a tap that shakes by a pixel still folds.
  // A hold that travels nowhere is neither: long press is this viewer's right
  // click, so it opens the chip's menu instead of folding — the build editor
  // reads its long press the same way and at the same moment (build/gestures.js),
  // so one habit works on both.
  contacts.on('down', (c) => {
    if (!panel.contains(c.target)) return;
    // A menu over the map takes the press that closes it; the map must not fold
    // underneath on the same finger.
    if (menuOpen?.()) return;
    const r = panel.getBoundingClientRect();
    drag = { id: c.id, x: c.x, y: c.y, left: r.left, top: r.top, moved: false };
    clearHold();
    if (onLongPress) {
      hold = setTimeout(() => {
        hold = 0;
        if (!drag || drag.moved) return;
        // The release after this must not also fold the map, so the drag is
        // forgotten rather than left to be let go of.
        drag = null;
        onLongPress();
      }, LONG_MS);
    }
  });

  contacts.on('move', (c) => {
    if (!drag || c.id !== drag.id) return;
    const dx = c.x - drag.x;
    const dy = c.y - drag.y;
    if (!drag.moved) {
      if (Math.hypot(dx, dy) < SLOP) return;
      drag.moved = true;
      clearHold();
      panel.style.cursor = 'grabbing';
      // Under the hand the map is exactly where the hand is: the slide it gets
      // when a band moves it would only put it behind the finger.
      panel.style.transition = 'none';
    }
    dragTo(drag.left + dx, drag.top + dy);
  });

  const release = (c) => {
    clearHold();
    if (!drag || c.id !== drag.id) return;
    const moved = drag.moved;
    drag = null;
    panel.style.cursor = '';
    panel.style.transition = '';
    if (!moved) setOpen(!open);
    else dock();
  };
  contacts.on('up', release);
  contacts.on('cancel', release);

  function clearHold() {
    if (hold) clearTimeout(hold);
    hold = 0;
  }

  // A map that was already docked when the page opened takes its edge, and one
  // that never was keeps the corner the stylesheet gives it.
  if (anchor) {
    // After the first layout, so the size the frame is measured against is real.
    requestAnimationFrame(() => apply());
  }

  return {
    setOpen,
    setCell,
    update,
    draw,
    get open() {
      return open;
    },
    get cell() {
      return tile.cell;
    },
  };
}
