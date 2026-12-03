// ---------------------------------------------------------------------------
// Modes and the tools bar.
//
// The switches a viewer has rather than the buttons: crouched or standing, run
// queued or not, flying or walking, which panel is up. The agent object is the
// state — this module only flips it and keeps the buttons and the toasts honest
// about what it now says.
// ---------------------------------------------------------------------------

export function createModes({ agent, hud, chat, tool, invPanel, movePadEl, crouchEl }) {
  let runQueued = false;

  // Flying is switched by the fly button, but also by holding the up arrow until
  // you leave the ground and by coming down onto it, so it has to be settable to
  // a known state rather than only toggled.
  function setFly(on) {
    const next = !!on;
    // Set the button and the crouch even when the state already agrees: taking
    // off by holding the up arrow is decided in the simulation, which flips the
    // agent first, and the button still has to catch up with it.
    const changed = next !== agent.fly;
    agent.fly = next;
    agent.vy = 0;
    tool.fly.classList.toggle('on', next);
    // There is no crouching in the air: up there the down arrow is the descent
    // control, so switch the crouch off on the way up.
    if (next) setCrouch(false);
    if (changed) hud.toast(next ? 'flying' : 'walking');
  }

  function toggleFly() {
    setFly(!agent.fly);
  }

  // Crouch switches on with one press and off with the next, and the down arrow
  // stays lit while you are down, so the mode is readable at a glance.
  function setCrouch(on) {
    const next = agent.fly ? false : !!on;
    if (next === agent.crouch) return;
    agent.crouch = next;
    crouchEl?.classList.toggle('on', next);
    hud.toast(next ? 'crouched' : 'standing');
  }

  function toggleCrouch() {
    if (agent.fly) return;
    setCrouch(!agent.crouch);
  }

  // Running is latched on the pad rather than held: a tap on the left stick
  // queues it, the ring lights up, and moving now runs. Another tap walks.
  function setRun(on) {
    const next = !!on;
    if (next === runQueued) return;
    runQueued = next;
    movePadEl?.classList.toggle('run', next);
    hud.toast(next ? 'run queued' : 'walking');
  }

  function toggleRun() {
    setRun(!runQueued);
  }

  // Inventory: a compact panel, empty until there is a sim to hand it objects.
  function toggleInventory() {
    invPanel.hidden = !invPanel.hidden;
    document.body.classList.toggle('inv-open', !invPanel.hidden);
    tool.inv.classList.toggle('on', !invPanel.hidden);
  }

  tool.fly.classList.toggle('on', agent.fly);
  tool.fly.addEventListener('click', toggleFly);
  tool.chat.addEventListener('click', () => chat.toggle());
  tool.people.addEventListener('click', () => hud.toast('1 in region: you'));
  tool.inv.addEventListener('click', toggleInventory);

  return {
    toggleFly,
    setFly,
    setCrouch,
    toggleCrouch,
    setRun,
    toggleRun,
    toggleInventory,
    get runQueued() {
      return runQueued;
    },
  };
}
