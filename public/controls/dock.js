// ---------------------------------------------------------------------------
// The band.
//
// Build mode taught the viewer one thing worth keeping: furniture that has its
// own band along an edge takes that band out of the world's box, so nothing is
// drawn over the picture. Chat and the two sheets were the exception — they
// floated over the bottom of the world, over the pads, and the world carried on
// behind them.
//
// So there is one band above the tool bar, and whatever is open in it is
// measured here: the world's bottom edge rises to the top of it (--world-bottom,
// which style.css cuts #view by) and the pads stand on that edge (--pad-lift).
// Close the thing and the band goes away with it.
//
// Build mode is not touched: the builder docks its own furniture in its own two
// bands, and writing these variables while it is open would fight it.
// ---------------------------------------------------------------------------

const GAP = 6;

export function createDock({ tools, pieces }) {
  let signature = '';
  let applied = false;

  function clear() {
    const style = document.body.style;
    style.removeProperty('--world-bottom');
    if (applied) style.removeProperty('--pad-lift');
    applied = false;
  }

  function sync() {
    const body = document.body;
    const building = body.classList.contains('build-mode');
    const open = pieces.filter((p) => p.el && p.open());

    // What is in the band, whether the builder is up, and how tall the screen is
    // are the only things that can change the answer, and all of them are cheap
    // to read — so the expensive measurement only happens when one of them does.
    const kb = document.documentElement.style.getPropertyValue('--kb');
    const next = `${building ? 'b' : '-'}|${open.map((p) => p.el.id).join(',')}|${window.innerHeight}|${kb}`;
    if (next === signature) return;
    signature = next;

    // The builder docks its own furniture in its own bands.
    if (building) return;

    if (!open.length) {
      clear();
      return;
    }

    const vh = window.innerHeight;
    let top = vh;
    for (const p of open) {
      const r = p.el.getBoundingClientRect();
      if (r.height > 0) top = Math.min(top, r.top);
    }
    if (top >= vh) {
      clear();
      return;
    }

    // The band runs from the top of the open furniture to the bottom of the
    // window; the pads are lifted clear of the tool bar by all of it but the bar.
    const band = Math.round(vh - top);
    const bar = Math.round(tools.getBoundingClientRect().height) || 52;
    body.style.setProperty('--world-bottom', `${band + GAP}px`);
    body.style.setProperty('--pad-lift', `${Math.max(0, band - bar)}px`);
    applied = true;
  }

  return { sync };
}
