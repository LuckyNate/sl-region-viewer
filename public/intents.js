// ---------------------------------------------------------------------------
// What a press means.
//
// The input layer reports presses without knowing the world; this is the only
// place that turns them into things happening. Keeping the switch on its own
// means the list of things a button can do can be read in one screen.
// ---------------------------------------------------------------------------

export function createIntents({ modes, sim, scenery, chat, hud }) {
  return function handle({ type }) {
    switch (type) {
      case 'run':
        modes.toggleRun();
        break;
      case 'jump':
        // Jumping stands you up first, the way a viewer does.
        if (sim.jump()) modes.setCrouch(false);
        break;
      // The up arrow jumps, the way a tap of SL's jump key does. Holding it is
      // handled by the simulation: an arrow still down once you are airborne
      // takes you off the ground rather than letting you drop.
      case 'up':
        if (sim.jump()) modes.setCrouch(false);
        break;
      // The down arrow crouches on the ground and descends in the air; only the
      // first is a mode change, so the flying case does nothing here.
      case 'down':
        if (!sim.agent.fly) modes.toggleCrouch();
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
