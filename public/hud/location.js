// ---------------------------------------------------------------------------
// The place settings in the map chip.
//
// Two rows, one fact each: the home you set by hand, and whether the next launch
// opens there or at the place you were last. Both live in agent/place.js; this
// only writes through to it and reads the answer back.
//
// The lit option is read from the place rather than remembered from the press,
// the same rule the tool bar follows, so a row cannot say one thing while the
// viewer does another.
// ---------------------------------------------------------------------------

export function createLocationControls({ place, agent, hud, homeEl, startEls }) {
  function paint() {
    const start = place.startAt;
    for (const b of startEls) {
      const on = b.dataset.start === start;
      b.classList.toggle('on', on);
      b.setAttribute('aria-pressed', String(on));
    }
    // A home that exists is a home you can arrive at, so the row is lit while it
    // does, like every other switch in the viewer.
    homeEl.classList.toggle('on', !!place.home);
    homeEl.title = place.home ? 'move home to where you are standing' : 'mark this place as home';
  }

  homeEl.addEventListener('click', () => {
    place.setHome(agent);
    hud.toast('home set here');
    paint();
  });

  for (const b of startEls) {
    b.addEventListener('click', () => {
      const want = b.dataset.start;
      // Asking to start at a home there is not yet marks this place, which is
      // the only sensible reading of the press — an option that refused would
      // just be a dead one.
      if (want === 'home' && !place.home) {
        place.setHome(agent);
        hud.toast('home set here');
      }
      place.setStart(want);
      hud.toast(want === 'home' ? 'start at home' : 'start at the last place');
      paint();
    });
  }

  paint();
  return { paint };
}
