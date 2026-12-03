// ---------------------------------------------------------------------------
// Frame budget governor.
//
// This runs in a phone webview whose GPU nobody chose, so the app settles on its
// own quality instead of being tuned by guesswork from another machine: while
// frames stay under 20 fps it gives up resolution first, then shadows. It never
// climbs back — a picture that oscillates is worse than one that settled low.
// ---------------------------------------------------------------------------

const STEPS = [
  { ratio: 1.5, shadows: true },
  { ratio: 1, shadows: true },
  { ratio: 0.75, shadows: true },
  { ratio: 0.75, shadows: false },
];

// How long it has to stay slow before it gives something up.
const HOLD_MS = 2500;
const FLOOR_FPS = 20;

export function createQuality({ renderer, scene }) {
  let step = 0;
  let slowSince = 0;

  function apply(index) {
    const q = STEPS[index];
    renderer.setPixelRatio(Math.min(Math.max(window.devicePixelRatio || 1, 1), q.ratio));
    renderer.setSize(window.innerWidth, window.innerHeight, false);
    if (renderer.shadowMap.enabled !== q.shadows) {
      renderer.shadowMap.enabled = q.shadows;
      // Shadow code is compiled into every program, so they have to rebuild.
      scene.traverse((o) => {
        if (o.material) o.material.needsUpdate = true;
      });
    }
  }

  function update(fps, now) {
    if (fps > 0 && fps < FLOOR_FPS && step < STEPS.length - 1) {
      if (!slowSince) {
        slowSince = now;
      } else if (now - slowSince > HOLD_MS) {
        slowSince = 0;
        step += 1;
        apply(step);
      }
    } else {
      slowSince = 0;
    }
  }

  return {
    update,
    get step() {
      return step;
    },
  };
}
