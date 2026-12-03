// ---------------------------------------------------------------------------
// The compiler stand-in.
//
// Second Life compiles LSL in the simulator; this viewer has no simulator, so
// the host answers the upload with a check from here instead. It is a syntax
// checker, not a compiler: it reads the source the way the language service does
// and reports what is certainly wrong — an unterminated string, a brace that
// never closes, a function that does not exist, a script with no default state.
// It never runs anything and never claims a script works; only the simulator can
// say that.
//
// Shared by server.mjs (the hosted stand-in) and by the client when the viewer is
// installed and has no host to ask. One checker, so a script does not pass on the
// phone and fail on the desktop.
// ---------------------------------------------------------------------------

import { KEYWORDS, FUNCTION_NAMES, tokenize } from './language.js';

const KNOWN = new Set(FUNCTION_NAMES);
const OPENERS = { '{': '}', '(': ')', '[': ']' };
const CLOSERS = { '}': '{', ')': '(', ']': '[' };

// A script's first line already tells the reader what to write next; the same
// template the desktop viewer starts a new script with.
export const DEFAULT_SOURCE = `default
{
    state_entry()
    {
        llSay(0, "Hello, Avatar!");
    }

    touch_start(integer total_number)
    {
        llSay(0, "Touched.");
    }
}
`;

export function check(source) {
  const errors = [];
  const tokens = tokenize(source || '');

  const report = (line, column, message, severity = 'error') =>
    errors.push({ severity, line, column, message });

  // Strings and block comments first: a stray one swallows the rest of the file
  // and every brace after it would be reported twice.
  for (const token of tokens) {
    if (token.type === 'string') {
      const closed = token.text.length > 1 && token.text.endsWith('"');
      if (!closed) report(token.line, token.column, 'Unterminated string.');
    }
    if (token.type === 'comment' && token.text.startsWith('/*')) {
      if (!token.text.endsWith('*/')) report(token.line, token.column, 'Unterminated comment.');
    }
  }

  const stack = [];
  // Once a closer has met the wrong opener the stack no longer describes the
  // source, so the leftovers below are not reported: one clear mistake is worth
  // more than the three knock-on ones it causes.
  let mismatches = 0;
  for (const token of tokens) {
    if (token.type !== 'punct') continue;
    if (OPENERS[token.text]) {
      stack.push(token);
      continue;
    }
    if (!CLOSERS[token.text]) continue;
    const open = stack.pop();
    if (!open) {
      report(token.line, token.column, `Unexpected "${token.text}".`);
      continue;
    }
    if (open.text !== CLOSERS[token.text]) {
      mismatches++;
      report(
        token.line,
        token.column,
        `"${token.text}" does not close the "${open.text}" opened on line ${open.line}.`
      );
    }
  }
  if (!mismatches) {
    for (const open of stack) report(open.line, open.column, `"${open.text}" is never closed.`);
  }

  // Names: an ll-call the language does not have is a typo the reader wants now,
  // not after a round trip. Only one report per name, so a misspelt function used
  // six times is one mistake.
  const unknown = new Set();
  for (const token of tokens) {
    if (token.type !== 'fn' || KNOWN.has(token.text)) continue;
    if (unknown.has(token.text)) continue;
    unknown.add(token.text);
    report(token.line, token.column, `Function "${token.text}" is not defined.`);
  }

  const hasDefault = tokens.some((t) => t.type === 'keyword' && t.text === 'default');
  if (!hasDefault && source && source.trim()) {
    report(1, 1, 'No "default" state: an LSL script needs one to compile.');
  }

  errors.sort((a, b) => a.line - b.line || a.column - b.column);

  return {
    ok: errors.length === 0,
    errors: errors.slice(0, 50),
    // Named so nobody mistakes this for the simulator's compiler.
    checker: 'stand-in',
    target: 'Mono',
    checkedAt: Date.now(),
  };
}

// The words a keyword list is allowed to leave out: `default` and `state` are
// keywords in LSL but an editor that coloured only KEYWORDS would miss them.
export const LSL_WORD_COUNT = KEYWORDS.length;
