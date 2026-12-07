import { createDocuments } from './documents.js';
import { createAssets } from './assets.js';
import { createTaskInventory } from './taskinventory.js';
import { createAgentInventory } from './agentinventory.js';
import { createRuntime } from './runtime.js';
import { createDiagnostics } from './diagnostics.js';
import { createScriptEditor } from './editor.js';
import { createContentSheet } from './panels.js';

// ---------------------------------------------------------------------------
// The scripting subsystem, assembled.
//
// Same shape as build mode: the pieces are built here and handed to each other,
// and the file itself holds the wiring rather than the rules. Opening a script,
// saving one and starting one are the three flows that cross more than one
// module, so they live here and everything else stays where it belongs.
//
// The whole subsystem talks to stand-ins, because this viewer has no simulator:
// the host stores the source and answers uploads with the syntax check in
// check.js, and a prim's running flag lives in the prim's own record. The calls
// are the ones the real protocol uses, so the day there is a sim this file keeps
// its shape and the stand-ins are replaced.
// ---------------------------------------------------------------------------

const SAVE_FAILED = 'save failed — the source is still here';

export function createScripting({ build, hud, saver, onRun }) {
  const documents = createDocuments();
  const assets = createAssets();
  const task = createTaskInventory({ model: build.model, assets });
  const agentInventory = createAgentInventory({ assets });
  const diagnostics = createDiagnostics();
  const runtime = createRuntime({ task, assets, onOp: (op) => saver?.save(op), onRun });

  const editor = createScriptEditor({
    documents,
    actions: {
      save: (doc) => save(doc),
      revert: (doc) => revert(doc),
      toggleRun: (doc) => toggleRun(doc),
      reset: (doc) => reset(doc),
      closed: () => {},
    },
  });

  const sheet = createContentSheet({
    onClose: () => sheet.hide(),
    onNew: () => newTaskScript(),
    onOpen: (item) => openTaskScript(item),
    onRun: (item) => toggleItemRun(item),
    onReset: (item) => resetItem(item),
    onTake: (item) => takeIntoInventory(item),
    onDelete: (item) => deleteTaskItem(item),
  });

  // In build mode's own overlay, so it comes and goes with the builder and sits
  // in the same band as the palette and the property panel.
  const buildRoot = document.getElementById('build');
  buildRoot.append(sheet.el);
  build.ui.observeSheet?.(sheet.el);

  // --- opening -------------------------------------------------------------

  async function ensureSource(doc) {
    if (doc.sourceStatus === 'available') return;
    if (!doc.assetId) {
      documents.setStatus(doc, { sourceStatus: 'inaccessible' });
      editor.refresh();
      return;
    }
    const asset = await assets.fetchAsset(doc.assetId);
    if (!asset) {
      documents.setStatus(doc, { sourceStatus: 'inaccessible' });
      hud.toast('that script has no readable source');
      editor.refresh();
      return;
    }
    documents.setLoaded(doc, { source: asset.source, revision: asset.revision ?? 0, assetId: doc.assetId });
    editor.refresh();
  }

  async function openTaskScript(item) {
    const prim = sheet.prim;
    if (!prim) return;
    const doc = documents.ensureDocument({
      context: 'task',
      itemId: item.itemId,
      objectId: prim.id,
      assetId: item.assetId,
      name: item.name,
      running: item.running,
    });
    doc.objectId = prim.id;
    editor.open(doc);
    if (doc.recovered) hud.toast('recovered unsaved source');
    await ensureSource(doc);
  }

  async function openAgentScript(item) {
    const doc = documents.ensureDocument({
      context: 'agent',
      itemId: item.itemId,
      assetId: item.assetId,
      name: item.name,
    });
    editor.open(doc);
    if (doc.recovered) hud.toast('recovered unsaved source');
    await ensureSource(doc);
  }

  // --- the three flows -----------------------------------------------------

  async function save(doc) {
    if (doc.readOnly || !doc.assetId) return;
    // Saving before the fetch lands would write an empty script over a real one.
    if (doc.sourceStatus === 'loading') {
      hud.toast('still loading this script');
      return;
    }
    if (doc.sourceStatus === 'inaccessible') {
      hud.toast('this source cannot be read, so it cannot be saved');
      return;
    }
    // The exact text and revision that are being sent: the reply is about these,
    // not about whatever is in the buffer by the time it arrives.
    const submitted = doc.source;
    const revision = doc.localRevision;
    documents.setStatus(doc, { uploadStatus: 'uploading' });
    editor.refresh();

    try {
      const result = await assets.uploadAsset({
        assetId: doc.assetId,
        source: submitted,
        revision,
        target: doc.compilerTarget,
      });

      documents.confirm(doc, { source: submitted, revision });
      const record = diagnostics.receiveCompilerResult(doc.documentId, revision, result.compile);
      documents.setDiagnostics(doc, record.entries, record.ok ? 'successful' : 'failed');
      documents.setStatus(doc, {
        uploadStatus: 'complete',
        uploadRoute: result.route || assets.route,
        sourceStatus: 'available',
      });

      if (doc.context === 'task') {
        const entry = task.item(doc.objectId, doc.itemId);
        if (entry) {
          entry.revision = revision;
          entry.compiled = record.ok;
          task.changed();
        }
      }

      const where = (result.route || assets.route) === 'device' ? 'saved on this device' : 'saved to the region';
      if (record.ok) hud.toast(where);
      else {
        const count = record.entries.length;
        hud.toast(`${count} compiler error${count === 1 ? '' : 's'}`);
        editor.reveal();
      }
    } catch (err) {
      console.warn('[script] save failed', err);
      documents.setStatus(doc, { uploadStatus: 'failed' });
      hud.toast(SAVE_FAILED);
    }

    editor.refresh();
    if (sheet.prim) sheet.show(sheet.prim);
  }

  function revert(doc) {
    documents.revert(doc);
    editor.refresh();
  }

  function toggleRun(doc) {
    if (doc.context !== 'task') {
      hud.toast('only a script in an object can run');
      return;
    }
    const running = runtime.getRunningState(doc.objectId, doc.itemId) === 'running';
    const state = runtime.setRunningState(doc.objectId, doc.itemId, !running);
    documents.setStatus(doc, { runningStatus: state });
    hud.toast(state === 'running' ? 'script running' : 'script stopped');
    editor.refresh();
    if (sheet.prim) sheet.show(sheet.prim);
  }

  function reset(doc) {
    if (doc.context !== 'task') {
      hud.toast('only a script in an object can reset');
      return;
    }
    runtime.resetScript(doc.objectId, doc.itemId);
    hud.toast('script reset');
    editor.refresh();
  }

  // --- the prim's contents -------------------------------------------------

  async function newTaskScript() {
    const prim = sheet.prim;
    if (!prim) return;
    try {
      const item = await task.createScript(prim.id);
      sheet.show(prim);
      hud.toast('New Script created');
      await openTaskScript(item);
    } catch (err) {
      console.warn('[script] could not create a script', err);
      hud.toast('could not create a script here');
    }
  }

  function toggleItemRun(item) {
    const prim = sheet.prim;
    if (!prim) return;
    const state = runtime.setRunningState(prim.id, item.itemId, !item.running);
    hud.toast(state === 'running' ? `${item.name} running` : `${item.name} stopped`);
    const doc = documents.getDocument(documents.documentIdFor('task', item.itemId));
    if (doc) {
      documents.setStatus(doc, { runningStatus: state });
      editor.refresh();
    }
    sheet.show(prim);
  }

  function resetItem(item) {
    const prim = sheet.prim;
    if (!prim) return;
    runtime.resetScript(prim.id, item.itemId);
    hud.toast(`${item.name} reset`);
  }

  function deleteTaskItem(item) {
    const prim = sheet.prim;
    if (!prim) return;
    task.removeItem(prim.id, item.itemId);
    const doc = documents.getDocument(documents.documentIdFor('task', item.itemId));
    if (doc) documents.closeDocument(doc.documentId);
    sheet.show(prim);
    hud.toast(`${item.name} deleted`);
  }

  function takeIntoInventory(item) {
    const prim = sheet.prim;
    if (!prim) return;
    const moved = task.moveToAgentInventory(prim.id, item.itemId);
    if (!moved) return;
    agentInventory.add(moved);
    sheet.show(prim);
    hud.toast(`${item.name} moved to inventory`);
  }

  function openForSelection() {
    const prim = build.selection[0];
    if (!prim) {
      hud.toast('select a prim to see its scripts');
      return;
    }
    sheet.show(prim);
  }

  // --- personal inventory --------------------------------------------------

  // What the inventory pane needs from the scripts it files: what is carried, and
  // how to open, rename, rez and delete one of them. The pane owns the folders and
  // knows nothing about scripts; this owns the scripts and knows nothing about
  // folders. Each call answers in the shape the pane asked in, with the entry
  // itself carried along as `raw` so the flows above keep their own objects.
  const inventorySource = {
    key: 'script',
    items: () =>
      agentInventory.list().map((entry) => ({
        id: entry.itemId,
        name: entry.name,
        meta: 'script',
        raw: entry,
      })),
    watch: (fn) => agentInventory.watch(fn),
    open: (item) => openAgentScript(item.raw),
    rename: (item, name) => agentInventory.rename(item.raw.itemId, name),
    remove: (item) => agentInventory.remove(item.raw.itemId),
    actions: (item) => [{ label: 'rez', run: () => deployAgentScript(item.raw) }],
    create: { label: '+ script', run: () => newAgentScript() },
  };

  async function newAgentScript() {
    const item = await agentInventory.create();
    hud.toast('New Script created in inventory');
    await openAgentScript(item);
  }

  function deployAgentScript(item) {
    const prim = build.selection[0];
    if (!prim) {
      hud.toast('select an object in build mode first');
      return;
    }
    const deployed = task.deployScript(prim.id, item);
    if (sheet.prim?.id === prim.id) sheet.show(prim);
    hud.toast(`${deployed.name} rezzed in ${prim.name}`);
  }

  // A toolbar button of its own, next to the builder's other switches.
  const metaRow = document.getElementById('build-meta');
  if (metaRow) {
    const b = document.createElement('button');
    b.type = 'button';
    b.id = 'build-scripts';
    b.textContent = 'Scripts';
    b.addEventListener('click', openForSelection);
    metaRow.append(b);
  }

  addEventListener('pagehide', () => documents.persistAll());

  return {
    open: openForSelection,
    editor,
    sheet,
    documents,
    task,
    agentInventory,
    inventorySource,
    runtime,
    assets,
    _debug: { diagnostics, save, openTaskScript, openAgentScript },
  };
}
