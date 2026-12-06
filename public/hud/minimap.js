import { clamp } from '../world/coords.js';
import { createChip } from '../controls/dock.js';

// ---------------------------------------------------------------------------
// The minimap.
//
// A straight top-down drawing of one region's heightfield, with the agent on top.
// The base is painted once into an offscreen canvas; each update copies it and
// draws the dot, so an open map costs one blit and two shapes rather than a pixel
// loop. Walking over a border repaints it once, with the region you are in.
//
// The chip is furniture, not a fixed corner, and that part is not this file's:
// dragging it, docking it against an edge and remembering where it went are the
// chip rule in controls/dock.js, which the grid's chip obeys too. What this file
// adds is what the chip is for: a tap folds the metadata to the heightfield and
// back, and a hold — the viewer's right click — opens the place settings.
// ---------------------------------------------------------------------------

const REDRAW_MS = 200;

export function createMinimap({ canvas, panel, label, ring, agent, onLongPress, menuOpen }) {
  const ctx = canvas.getContext('2d');
  const size = ring.size;

  let tile = ring.parent;
  let base = null;
  let open = false;
  let drawnAt = 0;

  function writeLabel() {
    if (!label) return;
    label.textContent = `${tile.name} · ${size} m`;
  }
  writeLabel();

  const chip = createChip({
    panel,
    store: 'rv.map.anchor',
    onTap: () => setOpen(!open),
    onLongPress,
    menuOpen,
  });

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
    chip.keep();
  }

  // The panel redraws on its own clock, so a slow device does not pay for the map
  // on every frame; the chip re-takes its edge on that same clock, so a docked map
  // follows the world when a band opens under it.
  function update(now) {
    chip.update(now);
    if (!open || now - drawnAt < REDRAW_MS) return;
    drawnAt = now;
    draw();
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
