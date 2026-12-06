import * as THREE from '/vendor/three.module.js';

// ---------------------------------------------------------------------------
// The free camera.
//
// Building can fly round a region because the builder's camera is a camera of
// its own: it orbits a focus point rather than an avatar, the left stick flies
// it, the right stick swings it and the arrows climb and sink it
// ([build/camera.js](../build/camera.js)). None of that has anything to do with
// building — it needs the ground to keep out of and nothing else — so the same
// camera with nothing to build is a free camera in the open world: the body stays
// where it was left and you look at the region from outside it. One camera, two
// uses, which is why this file is a wrapper and not a camera.
//
// It is handed a camera rather than making one, so what a camera is made of lives
// in one place. A second instance, not the builder's own: flying out here must not
// move the view build mode opens on next time, which is saved and restored.
//
// Taking the frame is a pose, not a jump. The free camera opens exactly where the
// walking camera was pointing — the direction is read off the picture rather than
// rebuilt from the rig's numbers — so switching to it does not move the view.
// Leaving it does not move anything either: the walking rig never stopped holding
// its own numbers, so the frame it takes back is the one it gave up.
// ---------------------------------------------------------------------------

export function createFreecam({ cam, rig, camera }) {
  let active = false;
  const _forward = new THREE.Vector3();

  function setActive(on) {
    const next = !!on;
    if (next === active) return;
    active = next;
    if (!active) return;
    // Where the walking camera looks, this one looks; how far back it stands is
    // how far back that one stood, inside this camera's own limits.
    camera.getWorldDirection(_forward);
    cam.place(camera.position, _forward, rig.state.dist);
    // Put it there now rather than next frame: a switch that shows one frame of
    // the old view under the new camera is a flicker.
    cam.update();
    // The body was hidden if you were in mouselook. There is nobody's head to be
    // inside from out here.
    rig.release();
  }

  function toggle() {
    setActive(!active);
  }

  return {
    get active() {
      return active;
    },
    setActive,
    toggle,
    // The same four controls the builder is handed, and the same camera under
    // them: the right stick swings it, the left one flies it, the arrows climb
    // and sink it, a pinch zooms.
    look: (x, y, dt) => cam.orbit(x, y, dt),
    zoom: (factor) => cam.zoom(factor),
    move: (x, y, dt) => cam.fly(x, y, dt),
    rise: (dir, dt) => cam.rise(dir, dt),
    frame: () => cam.update(),
    cam,
  };
}
