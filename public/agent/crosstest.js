// ---------------------------------------------------------------------------
// The border test.
//
// Walking over a region border is ordinary movement here, which makes it easy to
// rely on and awkward to check: the interesting part is a few metres of ground
// two minutes' walk away. So the test drives the walk itself. For each of the
// eight neighbours it stands you six metres inside the border, faces you at it,
// and steps the simulation forward until you are six metres past it, watching
// the ground under your feet the whole way across. A step in height at the seam,
// or a tile that never changes, fails that crossing.
//
// It is a test rather than a mode: when it is done it puts you back where you
// were standing, with the camera where it was too.
// ---------------------------------------------------------------------------

const INSET = 6; // metres either side of the border
const SETTLE = 0.5; // seconds standing still before each run
const LIMIT = 12; // seconds one crossing may take before it counts as stuck
// Walking down a slope drops you as fast as you move along it, so the height a
// frame may step scales with the distance walked. Past this it is a seam, not a
// hill.
const SLOPE = 1.5;

const NO_KEYS = new Set();
const NO_HELD = new Set();

// The eight neighbours of the parent, in the order the ring lists them.
const DIRS = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
  [1, 1],
  [1, -1],
  [-1, 1],
  [-1, -1],
];

export function createCrossTest({ sim, ring, modes, rig, hud }) {
  const { agent } = sim;
  const size = ring.size;
  const originX = ring.parent.cell.gx * size;
  const originY = ring.parent.cell.gy * size;
  const centreX = originX + size / 2;
  const centreY = originY + size / 2;
  const water = ring.waterHeight;

  let running = false;
  let phase = 'settle';
  let timer = 0;
  let current = null;
  let last = null;
  let saved = null;
  const results = [];
  let report = null;

  // Standing still, with the sticks ignored: what the test asks for between and
  // outside its runs.
  function hold() {
    return {
      movePad: { x: 0, y: 0 },
      heading: current ? current.yaw : agent.yaw,
      running: false,
      keys: NO_KEYS,
      held: NO_HELD,
    };
  }

  function past(value, origin, d) {
    if (d === 0) return true;
    const border = origin + (d > 0 ? size : 0);
    return d > 0 ? value >= border + INSET : value <= border - INSET;
  }

  function startCrossing(i) {
    const [dx, dy] = DIRS[i];
    current = {
      dx,
      dy,
      yaw: Math.atan2(dx, dy),
      gx: ring.parent.cell.gx + dx,
      gy: ring.parent.cell.gy + dy,
      maxStep: 0,
      jumps: 0,
      frames: 0,
      timedOut: false,
    };
    // Six metres inside the border on every axis, at ground level, walking.
    agent.pos.x = centreX + dx * (size / 2 - INSET);
    agent.pos.y = centreY + dy * (size / 2 - INSET);
    agent.pos.z = Math.max(ring.heightAt(agent.pos.x, agent.pos.y), water - 0.6);
    agent.vy = 0;
    agent.fly = false;
    agent.crouch = false;
    agent.yaw = current.yaw;
    // Face the border, so the crossing is watched from behind the avatar rather
    // than from wherever the camera happened to be pointing.
    if (rig) rig.state.yaw = current.yaw;
    last = null;
    phase = 'settle';
    timer = 0;
    hud.toast(`crossing into ${current.gx},${current.gy}`);
  }

  function restore() {
    if (!saved) return;
    agent.pos.x = saved.x;
    agent.pos.y = saved.y;
    agent.pos.z = saved.z;
    agent.yaw = saved.yaw;
    agent.pitch = saved.pitch;
    agent.vy = saved.vy;
    agent.fly = saved.fly;
    agent.crouch = saved.crouch;
    if (rig && saved.rigYaw !== null) rig.state.yaw = saved.rigYaw;
    saved = null;
  }

  function finishCrossing() {
    const tile = sim.state.tile;
    const wrongTile = tile.gx !== current.gx || tile.gy !== current.gy;
    const ok = !current.timedOut && !wrongTile && current.jumps === 0;
    const reason = ok
      ? ''
      : current.timedOut
        ? 'did not cross'
        : wrongTile
          ? 'wrong tile'
          : 'height step at the seam';
    results.push({
      cross: `${current.dx},${current.dy}`,
      into: `${tile.gx},${tile.gy}`,
      ok,
      maxStep: +current.maxStep.toFixed(3),
      jumps: current.jumps,
      frames: current.frames,
      reason,
    });
    console.log(
      `[cross] ${current.dx},${current.dy} → ${tile.gx},${tile.gy} ${ok ? 'ok' : 'FAIL'} · ` +
        `max step ${current.maxStep.toFixed(3)} m · ${current.frames} frames` +
        (reason ? ` · ${reason}` : '')
    );

    const next = results.length;
    if (next >= DIRS.length) end();
    else startCrossing(next);
  }

  function end() {
    restore();
    running = false;
    const bad = results.filter((r) => !r.ok);
    const worst = results.reduce((m, r) => Math.max(m, r.maxStep), 0);
    report = { ok: bad.length === 0, worst: +worst.toFixed(3), crossings: results.slice() };
    console.table(results);
    hud.toast(
      report.ok
        ? `cross test: ${results.length}/${results.length} ok · worst step ${report.worst.toFixed(2)} m`
        : `cross test: ${bad.length} of ${results.length} failed`
    );
  }

  function run() {
    if (running) {
      cancel('cross test stopped');
      return;
    }
    saved = {
      x: agent.pos.x,
      y: agent.pos.y,
      z: agent.pos.z,
      yaw: agent.yaw,
      pitch: agent.pitch,
      vy: agent.vy,
      fly: agent.fly,
      crouch: agent.crouch,
      rigYaw: rig ? rig.state.yaw : null,
    };
    running = true;
    results.length = 0;
    report = null;
    // A crossing test on foot: flying would step over the border without the
    // ground being read at all.
    modes?.setFly(false);
    startCrossing(0);
  }

  function cancel(text) {
    restore();
    running = false;
    if (text) hud.toast(text);
  }

  // One frame of the test, if it is running: what the sticks and the keys would
  // have said this frame. The host steps the simulation with this in place of the
  // player's input, so the walk it measures is the real one.
  function update(dt) {
    if (!running) return null;
    timer += dt;

    if (phase === 'settle') {
      if (timer < SETTLE) return hold();
      phase = 'walk';
      timer = 0;
      last = { x: agent.pos.x, y: agent.pos.y, z: agent.pos.z };
    }

    // The state read here is what the previous frame's step produced, so this
    // measures the ground actually walked over rather than the ground ahead.
    if (last) {
      const step = Math.hypot(agent.pos.x - last.x, agent.pos.y - last.y);
      const dz = Math.abs(agent.pos.z - last.z);
      if (dz > step * SLOPE + 0.02) current.jumps++;
      if (dz > current.maxStep) current.maxStep = dz;
      current.frames++;
      last = { x: agent.pos.x, y: agent.pos.y, z: agent.pos.z };
    }

    if (past(agent.pos.x, originX, current.dx) && past(agent.pos.y, originY, current.dy)) {
      finishCrossing();
      return running ? hold() : null;
    }
    if (timer > LIMIT) {
      current.timedOut = true;
      finishCrossing();
      return running ? hold() : null;
    }

    return {
      movePad: { x: 0, y: 1 },
      heading: current.yaw,
      running: true,
      keys: NO_KEYS,
      held: NO_HELD,
    };
  }

  return {
    run,
    cancel,
    update,
    get active() {
      return running;
    },
    get report() {
      return report;
    },
    get crossings() {
      return DIRS.length;
    },
  };
}
