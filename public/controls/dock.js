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
// measured here: it is lifted clear of the bar, the world's bottom edge rises to
// the top of it (--world-bottom, which style.css cuts #view by) and the pads
// stand on that edge (--pad-lift). Close the thing and the band goes away with
// it.
//
// Build mode is not touched: the builder docks its own furniture in its own two
// bands, and writing these variables while it is open would fight it.
// ---------------------------------------------------------------------------

const GAP = 6;
// The stylesheet already puts a panel 2px above the bar's rounded top (the bar's
// own 6px off the bottom edge, plus 8). These 6 more make that an 8px gap, the
// same air the panels leave at their sides.
const BAND_GAP = 6;

export function createDock({ tools, pieces }) {
  let signature = '';
  let applied = false;

  function clear() {
    const style = document.body.style;
    style.removeProperty('--world-bottom');
    if (applied) style.removeProperty('--pad-lift');
    applied = false;
    for (const p of pieces) if (p.el) p.el.style.marginBottom = '';
  }

  function sync() {
    const body = document.body;
    const building = body.classList.contains('build-mode');
    const open = pieces.filter((p) => p.el && p.open());

    // What is in the band, how big it got, whether the builder is up, and how tall
    // the screen is are the only things that can change the answer. How big it got
    // is part of it because a sheet is not a fixed shape: the inventory grows a
    // row every time something is filed, and a band measured when it had three
    // rows would leave the pads standing in the fourth.
    const kb = document.documentElement.style.getPropertyValue('--kb');
    const shapes = open.map((p) => `${p.el.id}:${Math.round(p.el.getBoundingClientRect().height)}`);
    const next = `${building ? 'b' : '-'}|${shapes.join(',')}|${window.innerHeight}|${kb}`;
    if (next === signature) return;
    signature = next;

    // The builder docks its own furniture in its own bands.
    if (building) return;

    if (!open.length) {
      clear();
      return;
    }

    // Lift what is in the band clear of the bar before measuring it, so the
    // world's edge is cut at the panel's real top and the pads stand on it.
    for (const p of pieces) {
      if (!p.el) continue;
      p.el.style.marginBottom = open.includes(p) ? `${BAND_GAP}px` : '';
    }

    // The panel's own box, not its bounding rect: an arriving panel is slid and
    // faded by a transform, and where it is *going* is the edge the world should
    // be cut at, not where the animation happens to have it this frame.
    const vh = window.innerHeight;
    let top = vh;
    for (const p of open) {
      if (p.el.offsetHeight > 0) top = Math.min(top, p.el.offsetTop);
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
