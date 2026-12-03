import { clamp } from './coords.js';

// ---------------------------------------------------------------------------
// The minimap.
//
// A straight top-down drawing of the heightfield that is already in memory, with
// the agent on top. The base is painted once into an offscreen canvas; each
// update copies it and draws the dot, so an open map costs one blit and two
// shapes rather than a pixel loop.
// ---------------------------------------------------------------------------

const REDRAW_MS = 200;

export function createMinimap({ canvas, panel, button, label, meta, T, heights, rawToMetres, agent }) {
  const ctx = canvas.getContext('2d');
  const size = meta.size;

  if (label) label.textContent = `region ${meta.handle.gridX}-${meta.handle.gridY} · ${size} m`;

  let base = null;
  let open = false;
  let drawnAt = 0;

  function paintBase() {
    const N = canvas.width;
    const off = document.createElement('canvas');
    off.width = N;
    off.height = N;
    const bctx = off.getContext('2d');
    const img = bctx.createImageData(N, N);
    const water = meta.waterHeight;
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
    const x = (agent.pos.x / size) * N;
    const y = (1 - agent.pos.y / size) * N;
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

  function setOpen(next) {
    open = !!next;
    panel.classList.toggle('compact', !open);
    button?.classList.toggle('on', open);
    if (open) draw();
  }

  // The panel redraws on its own clock, so a slow device does not pay for the map
  // on every frame.
  function update(now) {
    if (!open || now - drawnAt < REDRAW_MS) return;
    drawnAt = now;
    draw();
  }

  button?.addEventListener('click', () => setOpen(!open));
  // Tapping the panel folds it back to the metadata chip, and opens it again.
  panel.addEventListener('click', () => setOpen(!open));

  return {
    setOpen,
    update,
    draw,
    get open() {
      return open;
    },
  };
}
