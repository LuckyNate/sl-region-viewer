// ---------------------------------------------------------------------------
// Modes and the sheets.
//
// The switches a viewer has rather than the buttons: crouched or standing, run
// queued or not, flying or walking, which sheet is up. The agent object is the
// state — this module only flips it and keeps the furniture and the toasts
// honest about what it now says.
//
// The tool bar's own buttons are not wired here: every button in it follows the
// toolbelt contract (toolbelt.js), and this module is only the thing two of them
// flip.
// ---------------------------------------------------------------------------

export function createModes({ agent, hud, invPanel, peoplePanel, friendsPanel, movePadEl, crouchEl, closeChat }) {
  let runQueued = false;

  // Flying is switched by holding the up arrow until you leave the ground, by
  // coming down onto it, and by the F key, so it has to be settable to a known
  // state rather than only toggled.
  function setFly(on) {
    const next = !!on;
    const changed = next !== agent.fly;
    agent.fly = next;
    agent.vy = 0;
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

  // The sheets share the one band above the tool bar, so opening one closes the
  // others: drawn over each other, the one on top would hide the button that
  // turned the other on, and two lit buttons for one visible panel is a lie.
  function setSheet(which) {
    // One thing in the band at a time: opening a sheet puts chat away.
    if (which !== 'none') closeChat?.();
    invPanel.hidden = which !== 'inventory';
    peoplePanel.hidden = which !== 'people';
    friendsPanel.hidden = which !== 'friends';
    document.body.classList.toggle('inv-open', which === 'inventory');
    document.body.classList.toggle('people-open', which === 'people');
    document.body.classList.toggle('friends-open', which === 'friends');
  }

  function toggleInventory() {
    setSheet(invPanel.hidden ? 'inventory' : 'none');
  }

  // People is a sheet like inventory: it is empty until there is a sim to say
  // who else is here, and it opens and closes rather than toasting once.
  function togglePeople() {
    setSheet(peoplePanel.hidden ? 'people' : 'none');
  }

  // Friends is a sheet too: the names a teleport request can be put to, listed
  // rather than kept on the phone, so it opens and closes like the others.
  function toggleFriends() {
    setSheet(friendsPanel.hidden ? 'friends' : 'none');
  }

  // The builder covers the ground the sheets stand on, so it puts them away
  // rather than leaving a lit button for a panel nobody can see.
  function closeSheets() {
    setSheet('none');
  }

  return {
    toggleFly,
    setFly,
    setCrouch,
    toggleCrouch,
    setRun,
    toggleRun,
    toggleInventory,
    togglePeople,
    toggleFriends,
    closeSheets,
    get runQueued() {
      return runQueued;
    },
    get inventoryOpen() {
      return !invPanel.hidden;
    },
    get peopleOpen() {
      return !peoplePanel.hidden;
    },
    get friendsOpen() {
      return !friendsPanel.hidden;
    },
  };
}
