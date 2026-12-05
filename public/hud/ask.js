// ---------------------------------------------------------------------------
// A question with two answers.
//
// Not every press is a switch you keep your eye on: a request for a teleport is
// a question put to one person, and it is answered yes or no before anything
// happens. So it is a card in the middle of the screen with the question on it
// and two buttons under it, and nothing is decided until one of them is pressed.
//
// It covers the screen the way the start card does, so while it is up the taps
// under it are not the pads' or the world's. A press outside the card is a no,
// the way a press outside the map's menu puts it away.
// ---------------------------------------------------------------------------

export function createAsk({ root = document.body } = {}) {
  let settle = null;
  let open = false;

  const card = document.createElement('div');
  card.id = 'ask';
  card.hidden = true;
  card.setAttribute('role', 'dialog');
  card.setAttribute('aria-modal', 'true');

  const body = document.createElement('div');
  body.className = 'askbody';

  const question = document.createElement('p');
  question.className = 'askq';

  const row = document.createElement('div');
  row.className = 'askrow';

  function answer(value) {
    if (!open) return;
    open = false;
    card.hidden = true;
    const resolve = settle;
    settle = null;
    resolve?.(value);
  }

  function button(label, value, yes) {
    const b = document.createElement('button');
    b.type = 'button';
    b.textContent = label;
    if (yes) b.className = 'yes';
    b.addEventListener('click', () => answer(value));
    return b;
  }

  row.append(button('no', false), button('yes', true, true));
  body.append(question, row);
  card.append(body);
  root.append(card);

  card.addEventListener('click', (e) => {
    if (e.target === card) answer(false);
  });

  // Asked while one is already up, the new question takes the card over: the
  // old one is answered no rather than left up with no way to answer it.
  function ask(text) {
    if (open) answer(false);
    question.textContent = text;
    card.hidden = false;
    open = true;
    return new Promise((resolve) => {
      settle = resolve;
    });
  }

  return {
    ask,
    get open() {
      return open;
    },
  };
}
