// ---------------------------------------------------------------------------
// What a press means.
//
// The input layer reports presses without knowing the world; this is the only
// place that turns them into things happening. Keeping the switch on its own
// means the list of things a button can do can be read in one screen.
// ---------------------------------------------------------------------------

// How far one press moves you when it is not being held down, in metres.
const STEP = 2.5;

export function createIntents({ modes, sim, scenery, chat, hud }) {
  // Whether the press being handled right now is the one that jumped you. A tap
  // of the up arrow must not then take off from the jump it just did.
  let jumpedOnPress = false;

  return function handle({ type }) {
    switch (type) {
      case 'run':
        modes.toggleRun();
        break;
      case 'jump':
        // Jumping stands you up first, the way a viewer does.
        if (sim.jump()) modes.setCrouch(false);
        break;
      // Up jumps on the ground and climbs in the air, so a single press does
      // something either way. Holding it climbs faster; the step is what makes
      // a press that the system cuts short still worth having.
      case 'up':
        jumpedOnPress = false;
        if (sim.agent.fly) sim.vertical(STEP);
        else if (sim.jump()) {
          jumpedOnPress = true;
          modes.setCrouch(false);
        }
        break;
      // Down crouches on the ground and descends in the air, and lands you when
      // the descent reaches the floor.
      case 'down':
        if (sim.agent.fly) sim.vertical(-STEP);
        else modes.toggleCrouch();
        break;
      // A press that ended straight away, which is all a cut-short long press
      // looks like: off the ground it gets you flying, and in the air it steps
      // again, so flight is reachable by tapping alone.
      case 'upTap':
        if (!jumpedOnPress && !sim.agent.fly && !sim.state.grounded) modes.setFly(true);
        jumpedOnPress = false;
        break;
      case 'crouch':
        modes.toggleCrouch();
        break;
      case 'fly':
        modes.toggleFly();
        break;
      case 'bounds':
        scenery.bounds.visible = !scenery.bounds.visible;
        hud.toast(scenery.bounds.visible ? 'bounds shown' : 'bounds hidden');
        break;
      case 'chat':
        chat.setOpen(true);
        break;
      case 'escape':
      case 'tap-world':
        if (chat.isOpen()) chat.setOpen(false);
        break;
      default:
        break;
    }
  };
}
