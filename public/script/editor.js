import { highlight, getCompletions, getIndentation, describe, wordAt } from './language.js';

// ---------------------------------------------------------------------------
// The editor.
//
// Typing has to go through a real textarea: a contenteditable would fight the
// Android keyboard, the composition of accented characters and the clipboard, and
// no amount of syntax colouring is worth a broken IME. So the textarea holds the
// text and is invisible, a <pre> underneath is painted from the language service,
// and the two are kept in step. The caret stays the browser's.
//
// Everything that changes a document goes through documents.js, so a tab, a
// recovery and a save all see the same buffers. This file decides only what is
// on screen.
// ---------------------------------------------------------------------------

const SYMBOL_KEYS = ['{', '}', '(', ')', '[', ']', ';', '=', '"', '<', '>', '+', '-', '*', '/', '%', '&', '|', '!', '~', ',', '.'];

const TEMPLATE = `
  <div class="se-head">
    <div class="se-tabs" id="se-tabs"></div>
    <button type="button" class="se-x" id="se-close" aria-label="close the editor">×</button>
  </div>
  <div class="se-main">
    <div class="se-gutter"><pre id="se-lines"></pre></div>
    <div class="se-code">
      <pre class="se-hl" id="se-hl" aria-hidden="true"></pre>
      <textarea id="se-src" class="se-src" spellcheck="false" autocapitalize="off"
        autocorrect="off" autocomplete="off" wrap="off" aria-label="LSL source"></textarea>
      <div class="se-ac" id="se-ac" hidden>
        <div class="se-ac-list" id="se-ac-list"></div>
        <div class="se-ac-doc" id="se-ac-doc"></div>
      </div>
    </div>
  </div>
  <div class="se-status" id="se-status">Ln 1, Col 1 · LSL · Mono</div>
  <div class="se-tools" id="se-tools">
    <button type="button" data-act="save">Save</button>
    <button type="button" data-act="revert">Revert</button>
    <button type="button" data-act="run">Run</button>
    <button type="button" data-act="reset">Reset</button>
    <button type="button" data-act="undo">Undo</button>
    <button type="button" data-act="redo">Redo</button>
    <button type="button" data-act="output">Output</button>
  </div>
  <div class="se-keys" id="se-keys"></div>
  <div class="se-out" id="se-out" hidden>
    <div class="se-out-head"><span id="se-out-title">Compiler output</span></div>
    <div class="se-out-list" id="se-out-list"></div>
  </div>
`;

export function createScriptEditor({ documents, actions }) {
  const root = document.createElement('div');
  root.id = 'script-editor';
  root.hidden = true;
  root.innerHTML = TEMPLATE;
  document.body.append(root);

  const tabsEl = root.querySelector('#se-tabs');
  const src = root.querySelector('#se-src');
  const hl = root.querySelector('#se-hl');
  const lines = root.querySelector('#se-lines');
  const statusEl = root.querySelector('#se-status');
  const tools = root.querySelector('#se-tools');
  const keys = root.querySelector('#se-keys');
  const out = root.querySelector('#se-out');
  const outTitle = root.querySelector('#se-out-title');
  const outList = root.querySelector('#se-out-list');
  const ac = root.querySelector('#se-ac');
  const acList = root.querySelector('#se-ac-list');
  const acDoc = root.querySelector('#se-ac-doc');
  const closeBtn = root.querySelector('#se-close');

  const open = [];
  let activeId = null;
  let composing = false;

  // --- the keyboard ---------------------------------------------------------
  //
  // On the phone, putting the caret in this field is not always enough for the
  // keyboard to appear: the app hosts the page in a WebView, and focus handed
  // over from script does not reliably reach the input method. The app answers
  // these two calls, so the editor opens able to type instead of needing a
  // second tap on code that already holds the caret. In a browser the app is
  // not there and both calls do nothing.

  function raiseKeyboard() {
    try {
      globalThis.SLViewer?.showKeyboard?.();
    } catch (err) {
      console.warn('[script] the app would not raise the keyboard', err);
    }
  }

  function lowerKeyboard() {
    try {
      globalThis.SLViewer?.hideKeyboard?.();
    } catch (err) {
      console.warn('[script] the app would not put the keyboard away', err);
    }
  }

  function doc() {
    return activeId ? documents.getDocument(activeId) : null;
  }

  function lineStarts(text) {
    const starts = [0];
    for (let i = 0; i < text.length; i++) if (text[i] === '\n') starts.push(i + 1);
    return starts;
  }

  function cursorOf(text, position) {
    const starts = lineStarts(text);
    let line = 1;
    for (let i = 0; i < starts.length; i++) if (starts[i] <= position) line = i + 1;
    return { line, column: position - starts[line - 1] + 1 };
  }

  function indexOf(text, line, column) {
    const starts = lineStarts(text);
    const start = starts[Math.min(Math.max(1, line), starts.length) - 1] ?? 0;
    return Math.min(text.length, start + Math.max(0, (column || 1) - 1));
  }

  // --- painting ------------------------------------------------------------

  function paint() {
    const d = doc();
    if (!d) return;
    if (src.value !== d.source) src.value = d.source;
    hl.innerHTML = highlight(d.source);
    const count = d.source.split('\n').length;
    let numbers = '';
    for (let i = 1; i <= count; i++) numbers += `${i}\n`;
    lines.textContent = numbers;
    syncScroll();
  }

  function syncScroll() {
    hl.scrollTop = src.scrollTop;
    hl.scrollLeft = src.scrollLeft;
    lines.style.transform = `translateY(${-src.scrollTop}px)`;
    hideCompletions();
  }

  function renderTabs() {
    tabsEl.innerHTML = '';
    for (const id of open) {
      const d = documents.getDocument(id);
      if (!d) continue;
      const tab = document.createElement('div');
      tab.className = `se-tab${id === activeId ? ' on' : ''}`;

      const label = document.createElement('button');
      label.type = 'button';
      label.className = 'se-tab-name';
      label.textContent = d.name + (d.dirty ? ' *' : '');
      label.title = d.context === 'task' ? 'in the object' : 'personal inventory';
      label.addEventListener('click', () => activate(id));

      const close = document.createElement('button');
      close.type = 'button';
      close.className = 'se-tab-x';
      close.textContent = '×';
      close.setAttribute('aria-label', `close ${d.name}`);
      close.addEventListener('click', (e) => {
        e.stopPropagation();
        closeDocument(id);
      });

      tab.append(label, close);
      tabsEl.append(tab);
    }
  }

  function renderStatus() {
    const d = doc();
    if (!d) {
      statusEl.textContent = 'no document';
      return;
    }
    const parts = [`Ln ${d.cursor.line}, Col ${d.cursor.column}`, 'LSL', d.compilerTarget];
    if (d.sourceStatus === 'loading') parts.push('loading source…');
    else if (d.sourceStatus === 'inaccessible') parts.push('source unavailable');
    else if (d.readOnly) parts.push('read only');
    else if (d.uploadStatus === 'uploading') parts.push('saving…');
    else if (d.dirty) parts.push(d.recovered ? 'draft recovered' : 'unsaved');
    else if (d.sourceStatus === 'available') parts.push('saved');

    if (d.compileStatus === 'failed') parts.push(`${d.diagnostics.length} error${d.diagnostics.length === 1 ? '' : 's'}`);
    else if (d.compileStatus === 'successful') parts.push('compiled');
    else if (d.compileStatus === 'out of date') parts.push('compiler output for older text');

    if (d.context === 'task') parts.push(d.runningStatus === 'running' ? 'running' : 'stopped');
    else parts.push('not rezzed');

    statusEl.textContent = parts.join(' · ');
    statusEl.classList.toggle('bad', d.compileStatus === 'failed');
  }

  function renderTools() {
    const d = doc();
    const save = tools.querySelector('[data-act="save"]');
    const revert = tools.querySelector('[data-act="revert"]');
    const run = tools.querySelector('[data-act="run"]');
    const reset = tools.querySelector('[data-act="reset"]');
    if (!d) return;
    save.disabled =
      d.readOnly || d.uploadStatus === 'uploading' || d.sourceStatus !== 'available';
    src.readOnly = d.sourceStatus === 'inaccessible';
    revert.disabled = !d.dirty;
    run.disabled = d.context !== 'task';
    reset.disabled = d.context !== 'task';
    run.textContent = d.runningStatus === 'running' ? 'Stop' : 'Run';
    run.classList.toggle('on', d.runningStatus === 'running');
    const errors = d.diagnostics.length;
    tools.querySelector('[data-act="output"]').textContent = errors ? `Output ${errors}` : 'Output';
    tools.querySelector('[data-act="output"]').classList.toggle('bad', errors > 0);
  }

  function renderOutput(show) {
    const d = doc();
    const entries = d ? d.diagnostics : [];
    outTitle.textContent = entries.length
      ? `Compiler output · ${entries.length} for revision ${entries[0].sourceRevision ?? '?'}`
      : 'Compiler output';
    outList.innerHTML = '';

    if (!entries.length) {
      const ok = document.createElement('div');
      ok.className = 'se-outok';
      ok.textContent = d && d.compileStatus === 'successful' ? 'compiled without errors' : 'nothing to report yet';
      outList.append(ok);
    }

    for (const entry of entries) {
      const row = document.createElement('button');
      row.type = 'button';
      row.className = `se-diag ${entry.severity}`;
      const where = entry.line != null ? `Ln ${entry.line}, Col ${entry.column ?? 1}` : 'script';
      const whereEl = document.createElement('span');
      whereEl.className = 'se-diag-where';
      whereEl.textContent = where;
      const msg = document.createElement('span');
      msg.className = 'se-diag-msg';
      msg.textContent = entry.message;
      row.append(whereEl, msg);
      row.addEventListener('click', () => {
        if (entry.line == null) return;
        goto(entry.line, entry.column || 1);
      });
      outList.append(row);
    }

    if (show) out.hidden = false;
  }

  function showCompletions(names) {
    if (!names.length) {
      hideCompletions();
      return;
    }
    acList.innerHTML = '';
    for (const name of names) {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'se-ac-item';
      b.textContent = name;
      b.addEventListener('mousedown', (e) => e.preventDefault());
      b.addEventListener('click', () => insertCompletion(name));
      acList.append(b);
    }
    const info = describe(names[0]);
    acDoc.textContent = info ? info.signature : 'LSL';
    ac.hidden = false;
  }

  function hideCompletions() {
    if (!ac.hidden) ac.hidden = true;
  }

  function insertCompletion(name) {
    const d = doc();
    if (!d) return;
    const caret = src.selectionStart;
    const { start, end } = wordAt(d.source, caret);
    src.setRangeText(name, start, end, 'end');
    applyInput();
    hideCompletions();
    src.focus();
  }

  // --- editing -------------------------------------------------------------

  function applyInput() {
    const d = doc();
    if (!d) return;
    documents.updateSource(d, src.value);
    paint();
    cursorMoved();
    renderTabs();
    renderStatus();
    renderTools();
    const caret = src.selectionStart;
    const word = wordAt(src.value, caret).word;
    showCompletions(word.length >= 2 ? getCompletions(src.value, caret) : []);
  }

  function insertAtCaret(text) {
    const d = doc();
    if (!d || d.readOnly) return;
    src.setRangeText(text, src.selectionStart, src.selectionEnd, 'end');
    applyInput();
    src.focus();
  }

  function cursorMoved() {
    const d = doc();
    if (!d) return;
    d.cursor = cursorOf(src.value, src.selectionStart);
    renderStatus();
  }

  function goto(line, column) {
    const d = doc();
    if (!d) return;
    const index = indexOf(d.source, line, column || 1);
    src.focus();
    src.setSelectionRange(index, index);
    const style = getComputedStyle(src);
    const lineHeight = parseFloat(style.lineHeight) || 20;
    src.scrollTop = Math.max(0, (line - 4) * lineHeight);
    paint();
    cursorMoved();
    hideCompletions();
  }

  function activate(id) {
    if (!open.includes(id)) open.push(id);
    activeId = id;
    root.hidden = false;
    document.body.classList.add('script-open');
    ac.hidden = true;
    src.scrollTop = 0;
    src.scrollLeft = 0;
    paint();
    renderTabs();
    renderStatus();
    renderTools();
    renderOutput(false);
    out.hidden = true;
    // The editor is opened by a tap, so the caret is taken here, in that tap's
    // own turn: that is what raises the keyboard on Android, and asking for a
    // second tap on the code before a phone will type is one tap too many.
    src.focus();
    raiseKeyboard();
  }

  function closeDocument(id) {
    const d = documents.getDocument(id);
    if (!d) return;
    if (d.dirty && !confirm(`${d.name} has unsaved changes. Close it anyway?`)) return;
    documents.closeDocument(id);
    const at = open.indexOf(id);
    if (at >= 0) open.splice(at, 1);
    if (activeId === id) {
      activeId = open.length ? open[Math.max(0, at - 1)] : null;
      if (activeId) {
        paint();
        renderTabs();
        renderStatus();
        renderTools();
      } else close();
    }
  }

  function openDocument(d) {
    if (!d) return;
    if (!open.includes(d.documentId)) open.push(d.documentId);
    activate(d.documentId);
  }

  function close() {
    // Put the keyboard away with the editor rather than leaving it up for a
    // textarea nobody can see any more.
    src.blur();
    lowerKeyboard();
    root.hidden = true;
    document.body.classList.remove('script-open');
    activeId = null;
    ac.hidden = true;
    actions.closed?.();
  }

  // --- events --------------------------------------------------------------

  src.addEventListener('input', () => {
    if (!composing) applyInput();
  });
  src.addEventListener('compositionstart', () => {
    composing = true;
  });
  src.addEventListener('compositionend', () => {
    composing = false;
    applyInput();
  });
  src.addEventListener('scroll', syncScroll);
  src.addEventListener('click', cursorMoved);
  // Taking the caret again asks for the keyboard again: the field may already
  // have held it since the editor opened, and a second ask is what a phone needs
  // when the first one arrived before it was ready to listen.
  src.addEventListener('focus', raiseKeyboard);
  src.addEventListener('pointerup', raiseKeyboard);
  src.addEventListener('keyup', (e) => {
    if (e.key !== 'Escape') cursorMoved();
    if (e.key === 'Escape') hideCompletions();
  });

  src.addEventListener('keydown', (e) => {
    const d = doc();
    if (!d) return;

    if (e.key === 'Tab') {
      e.preventDefault();
      const start = src.selectionStart;
      const end = src.selectionEnd;
      if (start !== end && src.value.slice(start, end).includes('\n')) {
        const block = src.value.slice(start, end).replace(/^/gm, '    ');
        src.setRangeText(block, start, end, 'select');
      } else insertAtCaret('    ');
      return;
    }

    if (e.key === 'Enter') {
      e.preventDefault();
      const indent = getIndentation(src.value, src.selectionStart);
      const after = src.value.slice(src.selectionStart, src.selectionStart + 2);
      // A closing brace typed ahead of the caret keeps its own line: the reader
      // pressing Enter before it expects it to stay put.
      const dedent = after.startsWith('}') && indent.endsWith('    ') ? indent.slice(0, -4) : indent;
      insertAtCaret(`\n${dedent}`);
      return;
    }

    if (e.key === 'Escape') hideCompletions();
  });

  // The line numbers are part of the page you type on, so a thumb that lands on
  // them gets the caret too. The code itself is the textarea: the colours under
  // it take no presses.
  root.querySelector('.se-gutter').addEventListener('click', () => src.focus());

  closeBtn.addEventListener('click', () => {
    const d = doc();
    if (d?.dirty && !confirm('Close the editor? Your draft is kept.')) return;
    close();
  });

  tools.addEventListener('click', (e) => {
    const act = e.target.closest('button')?.dataset.act;
    const d = doc();
    if (!act || !d) return;
    if (act === 'save') actions.save(d);
    else if (act === 'revert') {
      if (d.dirty && !confirm('Revert to the last saved source?')) return;
      actions.revert(d);
      paint();
      renderStatus();
      renderTools();
      renderOutput(false);
    } else if (act === 'run') actions.toggleRun(d);
    else if (act === 'reset') actions.reset(d);
    else if (act === 'undo' || act === 'redo') {
      src.focus();
      document.execCommand(act === 'undo' ? 'undo' : 'redo');
    } else if (act === 'output') {
      out.hidden = !out.hidden;
    }
  });

  for (const symbol of SYMBOL_KEYS) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'se-key';
    b.textContent = symbol;
    b.addEventListener('mousedown', (e) => e.preventDefault());
    b.addEventListener('click', () => insertAtCaret(symbol));
    keys.append(b);
  }
  const tabKey = document.createElement('button');
  tabKey.type = 'button';
  tabKey.className = 'se-key wide';
  tabKey.textContent = 'tab';
  tabKey.addEventListener('mousedown', (e) => e.preventDefault());
  tabKey.addEventListener('click', () => insertAtCaret('    '));
  keys.append(tabKey);

  return {
    open: openDocument,
    close,
    refresh() {
      if (root.hidden) return;
      paint();
      renderTabs();
      renderStatus();
      renderTools();
      renderOutput(false);
    },
    reveal() {
      const d = doc();
      if (d && d.diagnostics.length) renderOutput(true);
    },
    get openDocumentIds() {
      return [...open];
    },
    get activeDocument() {
      return doc();
    },
    _debug: { src, goto, activate },
  };
}
