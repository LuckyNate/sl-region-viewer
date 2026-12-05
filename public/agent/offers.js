// ---------------------------------------------------------------------------
// The teleport offers, waiting for an answer.
//
// A teleport is not made by the one who asks for it: the question goes to one
// friend, their yes is what makes an offer, and the offer is what moves you when
// it is accepted. So this is the offer that is waiting rather than the place it
// points at — a moment, not somewhere you go back to, which is why it is held
// here in memory and not on the device the way a landmark is.
//
// It never moves the agent: it keeps the point, and main.js hands it to
// sim.teleport when the offer is accepted.
// ---------------------------------------------------------------------------

function point(agent) {
  return {
    x: +agent.pos.x.toFixed(3),
    y: +agent.pos.y.toFixed(3),
    z: +agent.pos.z.toFixed(3),
    yaw: +agent.yaw.toFixed(4),
    pitch: +agent.pitch.toFixed(4),
    fly: !!agent.fly,
  };
}

export function createOffers() {
  let pending = null;

  // The spot the offer leads to is the one it was made from. There is one phone
  // here and no second viewer, so the friend's side is the question card and
  // their place is where you were when you asked.
  function send(agent) {
    pending = point(agent);
    return pending;
  }

  // Accepted or declined, the offer is over either way: an offer that stayed
  // after it was answered would be a second jump nobody asked for.
  function take() {
    const at = pending;
    pending = null;
    return at;
  }

  return {
    send,
    take,
    get pending() {
      return pending;
    },
  };
}
