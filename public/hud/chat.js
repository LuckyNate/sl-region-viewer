// ---------------------------------------------------------------------------
// Local chat.
//
// Lines are journalled like any other op, so the region keeps its own record of
// what was said. Chat and the keyboard are one control: opening chat focuses the
// input, which is what raises the soft keyboard, and closing it puts both away.
// ---------------------------------------------------------------------------

const KEEP_LINES = 4;
const FADE_MS = 20000;

export function createChat({ input, bar, log, onSay, onOpen }) {
  function addLine(who, text) {
    const line = document.createElement('div');
    line.className = 'line';
    const name = document.createElement('b');
    name.textContent = `${who}: `;
    line.append(name, document.createTextNode(text));
    log.append(line);
    while (log.children.length > KEEP_LINES) log.firstElementChild.remove();
    // Lines expire on their own: the chat stays a glance, not a permanent panel.
    setTimeout(() => {
      line.classList.add('gone');
      setTimeout(() => line.remove(), 600);
    }, FADE_MS);
  }

  function isOpen() {
    return document.body.classList.contains('chat-open');
  }

  // Opening and closing is all this does: the button that says so is the
  // toolbelt's (controls/toolbelt.js), which reads this state rather than
  // remembering it, so a close from any other door darkens it too.
  function setOpen(open) {
    document.body.classList.toggle('chat-open', open);
    // Chat and the sheets share one band above the tool bar, so opening this
    // one puts the other away rather than stacking on it.
    if (open) onOpen?.();
    if (open) input.focus();
    else input.blur();
  }

  bar.addEventListener('submit', (e) => {
    e.preventDefault();
    const text = input.value.trim();
    if (!text) return;
    input.value = '';
    addLine('you', text);
    onSay?.(text);
    // Keep the caret in the box: on Android that keeps the keyboard up, so a
    // second line costs one tap instead of two.
    input.focus();
  });

  return { setOpen, isOpen, toggle: () => setOpen(!isOpen()), addLine };
}
