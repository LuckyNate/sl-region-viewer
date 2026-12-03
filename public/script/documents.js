// ---------------------------------------------------------------------------
// The open scripts, and nothing about what they look like.
//
// A document is the source buffer with its two revisions: what the simulator
// last confirmed, and what is in the editor now. Keeping both is what lets an
// edit made during a save stay marked unsaved instead of being overwritten by
// the reply — the reply is about the revision that was sent, not about the text
// in front of you.
//
// Drafts survive the Android lifecycle by being written to local storage on a
// short delay; they are never uploaded on their own, because a draft is not a
// decision to save.
// ---------------------------------------------------------------------------

const DRAFT_KEY = 'slviewer.script.drafts.v1';
const DRAFT_MS = 400;

export function createDocuments({ storage = globalThis.localStorage, now = () => Date.now() } = {}) {
  const docs = new Map();
  const listeners = new Map();
  const timers = new Map();

  function on(event, fn) {
    if (!listeners.has(event)) listeners.set(event, new Set());
    listeners.get(event).add(fn);
    return () => listeners.get(event)?.delete(fn);
  }

  function emit(event, detail) {
    for (const fn of listeners.get(event) || []) {
      try {
        fn(detail);
      } catch (err) {
        console.warn('[script] listener failed', event, err);
      }
    }
  }

  function readDrafts() {
    try {
      return JSON.parse(storage?.getItem(DRAFT_KEY) || '{}') || {};
    } catch {
      return {};
    }
  }

  function writeDrafts(map) {
    try {
      storage?.setItem(DRAFT_KEY, JSON.stringify(map));
    } catch (err) {
      console.warn('[script] could not keep the draft', err);
    }
  }

  function documentIdFor(context, itemId) {
    return `${context}:${itemId}`;
  }

  function persistDraft(doc) {
    const map = readDrafts();
    map[doc.documentId] = {
      itemId: doc.itemId,
      context: doc.context,
      objectId: doc.objectId,
      assetId: doc.assetId,
      name: doc.name,
      source: doc.source,
      confirmedSource: doc.confirmedSource,
      localRevision: doc.localRevision,
      confirmedRevision: doc.confirmedRevision,
      cursor: { ...doc.cursor },
      scroll: { ...doc.scroll },
      dirty: doc.dirty,
      savedAt: now(),
    };
    writeDrafts(map);
  }

  function persistSoon(doc) {
    clearTimeout(timers.get(doc.documentId));
    timers.set(
      doc.documentId,
      setTimeout(() => {
        timers.delete(doc.documentId);
        persistDraft(doc);
      }, DRAFT_MS)
    );
  }

  // One document per inventory item: two editors on the same script would each
  // believe their own buffer was the truth.
  function ensureDocument(meta) {
    const documentId = documentIdFor(meta.context, meta.itemId);
    const open = docs.get(documentId);
    if (open) return open;

    const draft = readDrafts()[documentId];
    const recovered = !!(draft && draft.dirty && draft.source !== draft.confirmedSource);

    const doc = {
      documentId,
      context: meta.context,
      itemId: meta.itemId,
      assetId: meta.assetId || null,
      objectId: meta.objectId || null,
      regionId: meta.regionId || '0-0',
      name: meta.name || 'Script',
      source: recovered ? draft.source : draft?.source || meta.source || '',
      confirmedSource: recovered ? draft.confirmedSource : draft?.confirmedSource || meta.source || '',
      localRevision: recovered ? draft.localRevision : 0,
      confirmedRevision: recovered ? draft.confirmedRevision : 0,
      dirty: recovered,
      recovered,
      readOnly: !!meta.readOnly,
      compilerTarget: 'Mono',
      sourceStatus: 'loading',
      uploadStatus: 'idle',
      compileStatus: 'unknown',
      runningStatus: meta.running ? 'running' : 'unknown',
      diagnostics: [],
      cursor: draft?.cursor || { line: 1, column: 1 },
      scroll: draft?.scroll || { x: 0, y: 0 },
    };

    docs.set(documentId, doc);
    emit('opened', doc);
    if (recovered) emit('recovered', doc);
    return doc;
  }

  function getDocument(documentId) {
    return docs.get(documentId) || null;
  }

  function list() {
    return [...docs.values()];
  }

  function updateSource(doc, source) {
    if (!doc || doc.readOnly || source === doc.source) return;
    doc.source = source;
    doc.localRevision++;
    const wasDirty = doc.dirty;
    doc.dirty = doc.source !== doc.confirmedSource;
    // A compiler result belongs to the source that produced it; once the text
    // moves on, the diagnostics are history rather than a verdict on this text.
    if (doc.dirty && doc.diagnostics.length) doc.compileStatus = 'out of date';
    persistSoon(doc);
    emit('source', doc);
    if (doc.dirty !== wasDirty) emit('dirty', doc);
  }

  // The simulator's answer to a fetch: this is the source that revision stands
  // for. A draft on top of it stays a draft.
  function setLoaded(doc, { source, revision, assetId }) {
    if (!doc) return;
    if (doc.dirty) {
      // Keep the local work; the fetched copy only fills in what was confirmed.
      doc.confirmedSource = source;
      doc.confirmedRevision = revision;
      doc.sourceStatus = 'available';
    } else {
      doc.source = source;
      doc.confirmedSource = source;
      doc.confirmedRevision = revision;
      doc.localRevision = revision;
      doc.dirty = false;
      doc.sourceStatus = 'available';
    }
    if (assetId) doc.assetId = assetId;
    emit('loaded', doc);
  }

  // A save reply confirms the text that was submitted, which may not be the text
  // on screen any more.
  function confirm(doc, { source, revision }) {
    if (!doc) return;
    doc.confirmedSource = source;
    doc.confirmedRevision = revision;
    doc.dirty = doc.source !== source;
    emit('confirmed', doc);
    persistDraft(doc);
  }

  function revert(doc) {
    if (!doc) return;
    doc.source = doc.confirmedSource;
    doc.localRevision++;
    doc.dirty = false;
    doc.diagnostics = [];
    doc.compileStatus = 'unknown';
    emit('source', doc);
    emit('reverted', doc);
    persistDraft(doc);
  }

  function setStatus(doc, patch) {
    if (!doc) return;
    Object.assign(doc, patch);
    emit('status', doc);
  }

  function setDiagnostics(doc, diagnostics, status) {
    if (!doc) return;
    doc.diagnostics = diagnostics;
    if (status) doc.compileStatus = status;
    emit('diagnostics', doc);
  }

  function closeDocument(documentId) {
    const doc = docs.get(documentId);
    if (!doc) return;
    if (doc.dirty) persistDraft(doc);
    docs.delete(documentId);
    clearTimeout(timers.get(documentId));
    timers.delete(documentId);
    emit('closed', doc);
  }

  function forgetDraft(documentId) {
    const map = readDrafts();
    delete map[documentId];
    writeDrafts(map);
  }

  // Android can take the page away without a pagehide callback; the caller that
  // owns the app lifecycle calls this.
  function persistAll() {
    for (const doc of docs.values()) if (doc.dirty || doc.source) persistDraft(doc);
  }

  return {
    on,
    ensureDocument,
    getDocument,
    documentIdFor,
    list,
    updateSource,
    setLoaded,
    confirm,
    revert,
    setStatus,
    setDiagnostics,
    closeDocument,
    forgetDraft,
    persistDraft,
    persistAll,
  };
}
