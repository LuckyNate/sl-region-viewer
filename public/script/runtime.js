// ---------------------------------------------------------------------------
// Starting, stopping and resetting scripts.
//
// In a real viewer the simulator answers every one of these, and the viewer only
// echoes what came back. There is no simulator here, so the answers come from the
// prim's own record: the running flag is the state, and every change is journalled
// so the region keeps a history of what was asked of it.
//
// Nothing in here pretends to know what a script does once it is running.
// ---------------------------------------------------------------------------

export function createRuntime({ task, assets, onOp, onRun }) {
  function getRunningState(objectId, itemId) {
    const entry = task.item(objectId, itemId);
    if (!entry) return 'unavailable';
    return entry.running ? 'running' : 'stopped';
  }

  function setRunningState(objectId, itemId, running) {
    const entry = task.markRunning(objectId, itemId, running);
    if (!entry) throw new Error('no such script');
    onOp?.({ type: 'script.running', objectId, itemId, running: entry.running });
    // The flag is the record's; running the source is the interpreter's. The
    // runtime says what was asked, and whoever is listening does it.
    onRun?.({ objectId, itemId, running: entry.running });
    return entry.running ? 'running' : 'stopped';
  }

  // A reset touches the runtime, never the source: the editor keeps what is in
  // front of it, and only the running state starts over.
  function resetScript(objectId, itemId) {
    const entry = task.item(objectId, itemId);
    if (!entry) throw new Error('no such script');
    entry.resetAt = Date.now();
    entry.resets = (entry.resets || 0) + 1;
    task.changed();
    onOp?.({ type: 'script.reset', objectId, itemId });
    return { itemId, resetAt: entry.resetAt, resets: entry.resets };
  }

  async function recompileScript(objectId, itemId, source, revision, target = 'Mono') {
    const entry = task.item(objectId, itemId);
    if (!entry) throw new Error('no such script');
    return assets.uploadAsset({ assetId: entry.assetId, source, revision, target });
  }

  function getScriptInformation(objectId) {
    const scripts = (task.contentOf(objectId) || []).filter((i) => i.type === 'script');
    return {
      objectId,
      count: scripts.length,
      running: scripts.filter((i) => i.running).length,
      stopped: scripts.filter((i) => !i.running).length,
      target: 'Mono',
      // Memory and time limits are the simulator's to report; saying "unknown"
      // is the honest answer while there is no simulator.
      limits: 'unavailable',
    };
  }

  return {
    getRunningState,
    setRunningState,
    resetScript,
    recompileScript,
    getScriptInformation,
  };
}
