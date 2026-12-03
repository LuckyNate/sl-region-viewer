// ---------------------------------------------------------------------------
// The clock.
//
// A viewer that moves at whatever rate the screen happens to run at feels
// different on every phone: walking is faster on a 120 Hz panel, a stutter
// throws you a metre forward, and two machines cannot be compared. So time is
// not handed to the simulation raw. It is counted into fixed steps of 1/60 s,
// and the simulation only ever sees that one number.
//
// Drawing is locked to the same step. A screen that refreshes faster than the
// cap waits until a whole step has been counted, so the GPU is asked for sixty
// pictures a second rather than a hundred and twenty, and the picture always
// shows a fresh step. A screen that cannot keep up runs the steps it owes in one
// go (up to a limit) and still draws once, so being slow makes you jerky, never
// late.
// ---------------------------------------------------------------------------

export const STEP_HZ = 60;
export const STEP_DT = 1 / STEP_HZ;

const STEP_MS = 1000 / STEP_HZ;

// A millisecond of slack. A display nominally running at 60 Hz usually delivers
// frames a hair early or late; without this, a frame arriving 0.05 ms under the
// step would be held back every other time and a locked 60 would read as a
// stuttering 30.
const SLACK_MS = 1;

// A long frame owes several steps, but never more than this many at once: past
// it, time is dropped rather than chased, because chasing it is how a slow
// machine ends up slower. Six steps is a tenth of a second, the same ceiling the
// loop used to put on dt, so a viewer down to 10 fps still moves at real speed.
const MAX_STEPS = 6;

// A tab that was asleep for a minute is not owed a minute of movement.
const MAX_STALL_MS = 250;

const FPS_WINDOW_MS = 500;

export function createLoop({ tick, paint }) {
  let raf = 0;
  let running = false;
  let last = 0;
  let carry = 0; // real time counted but not yet spent on a step
  let frames = 0;
  let fpsAt = 0;
  let fps = 0;

  function frame(t) {
    raf = requestAnimationFrame(frame);
    if (!last) {
      last = t;
      fpsAt = t;
      return;
    }

    const elapsed = Math.min(t - last, MAX_STALL_MS);
    last = t;
    carry = Math.min(carry + elapsed, MAX_STEPS * STEP_MS);

    // This refresh arrived before a whole step was counted. Drawing now would
    // paint a step that has already been seen.
    if (carry < STEP_MS - SLACK_MS) return;

    let steps = 0;
    while (carry >= STEP_MS - SLACK_MS && steps < MAX_STEPS) {
      carry = Math.max(0, carry - STEP_MS);
      tick(STEP_DT);
      steps += 1;
    }

    frames += 1;
    if (t - fpsAt >= FPS_WINDOW_MS) {
      fps = Math.round((frames * 1000) / (t - fpsAt));
      frames = 0;
      fpsAt = t;
    }

    paint(t, fps);
  }

  return {
    start() {
      if (running) return;
      running = true;
      last = 0;
      carry = 0;
      frames = 0;
      fpsAt = 0;
      raf = requestAnimationFrame(frame);
    },
    stop() {
      running = false;
      cancelAnimationFrame(raf);
    },
    get fps() {
      return fps;
    },
  };
}
