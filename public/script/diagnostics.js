// ---------------------------------------------------------------------------
// What the compiler said, and which text it said it about.
//
// A compiler result is only meaningful for the revision that was sent. Every
// entry therefore carries that revision, and the editor asks for the entries of
// the document; once the text moves on, the entries stay as history instead of
// quietly becoming a verdict on the new text.
// ---------------------------------------------------------------------------

export function createDiagnostics() {
  const byDocument = new Map();
  let nextId = 1;

  // The host answers with the stand-in checker's report; a simulator would answer
  // with its own messages, and they would arrive in the same shape.
  function receiveCompilerResult(documentId, revision, result) {
    const entries = (result?.errors || []).map((error) => ({
      id: `d${nextId++}`,
      category: 'compiler',
      severity: error.severity || 'error',
      message: error.message,
      line: Number.isFinite(error.line) ? error.line : null,
      column: Number.isFinite(error.column) ? error.column : null,
      sourceRevision: revision,
    }));

    const record = {
      documentId,
      revision,
      checkedAt: result?.checkedAt || Date.now(),
      route: result?.route || 'host',
      checker: result?.checker || 'stand-in',
      ok: !!result?.ok,
      entries,
    };
    byDocument.set(documentId, record);
    return record;
  }

  function getDocumentDiagnostics(documentId) {
    return byDocument.get(documentId) || null;
  }

  function clear(scope) {
    if (scope?.documentId) byDocument.delete(scope.documentId);
    else byDocument.clear();
  }

  function summary(record) {
    if (!record) return 'not compiled';
    if (record.ok) return 'compiled';
    const count = record.entries.length;
    return `${count} error${count === 1 ? '' : 's'}`;
  }

  return {
    receiveCompilerResult,
    getDocumentDiagnostics,
    clear,
    summary,
  };
}
