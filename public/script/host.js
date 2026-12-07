import * as THREE from '/vendor/three.module.js';
import { createInterpreter } from './interpreter.js';
import { createWorldObjects } from './objects.js';

// ---------------------------------------------------------------------------
// What a script is allowed to touch.
//
// The interpreter is deliberately world-blind: it parses, it evaluates, and it
// asks a world object to do things. This file is that world — the only place
// that knows both what `llSetPos` means to a script and what moving a prim or a
// GLB prop means to the viewer. Everything a script can change goes through
// here, which is also what makes the runtime safe to reason about: no script
// reaches the scene graph, the DOM or the network.
//
// Ids are the join. A prim answers to its record id, a prop to
// `cell:model#copy` (see world/props.js), and a script to `object#item`, so two
// scripts in one prim are two runtimes over one object rather than one runtime
// that loses track of which script asked.
// ---------------------------------------------------------------------------

const ZERO_ROT = { x: 0, y: 0, z: 0, s: 1 };

const quatOf = (quat) => ({ x: quat.x, y: quat.y, z: quat.z, s: quat.w });
const vectorOf = (v) => ({ x: v.x, y: v.y, z: v.z });

export function createScriptHost({ model, props = [], say = null, hud = null, assets = null }) {
  const objects = createWorldObjects();

  // A prop is a placed instance from world/props.js; a prim is a live record from
  // build/model.js. Both live in the one registry, so a script addressing either
  // gets the same shape back from `objects.get`.
  const placed = new Map(props.map((prop) => [prop.id, prop]));

  // A script id is `object#item`, and an object id can contain a `#` of its own
  // (a prop is `cell:model#copy`), so the item is cut off from the right. A bare
  // object id is taken as it is rather than being shortened to the model name.
  const objectOf = (scriptId) => {
    if (objects.has(scriptId)) return scriptId;
    const at = scriptId.lastIndexOf('#');
    return at === -1 ? scriptId : scriptId.slice(0, at);
  };

  function primOf(id) {
    return model.objects.find((o) => o.id === id) || null;
  }

  function targetOf(scriptId) {
    const id = objectOf(scriptId);
    const prim = primOf(id);
    if (prim) return { id, prim };
    const prop = placed.get(id);
    if (prop) return { id, prop };
    return null;
  }

  function nameOf(scriptId) {
    const target = targetOf(scriptId);
    if (!target) return 'script';
    if (target.prim) return target.prim.name;
    return target.prop.model;
  }

  // The registry is a view: it holds membership and the last known placement,
  // while the prim record or the prop holder owns the truth. Reading it is how a
  // script asks "what is here", not how the viewer decides where anything is.
  function register(id, kind, cell, position, extra) {
    if (objects.has(id)) {
      const record = objects.get(id);
      record.position = { ...position };
      if (extra.name) record.name = extra.name;
      return record;
    }
    return objects.add({ id, kind, cell, position: { ...position }, ...extra });
  }

  function sync() {
    for (const prim of model.objects) {
      register(prim.id, 'prim', model.cellOf(prim.pos), prim.pos, {
        name: prim.name,
        rotation: quatOf(prim.quat),
        scale: vectorOf(prim.size),
        data: prim,
      });
    }
    for (const prop of placed.values()) {
      const p = prop.holder.position;
      register(prop.id, 'prop', prop.cell, { x: p.x, y: p.y, z: p.z }, {
        name: prop.model,
        rotation: quatOf(prop.holder.quaternion),
        scale: vectorOf(prop.holder.scale),
        data: prop,
      });
    }
  }

  // --- the world the interpreter sees ---------------------------------------

  const world = {
    emit(scriptId, channel, text) {
      say?.(nameOf(scriptId), text, channel);
    },

    getPosition(scriptId) {
      const target = targetOf(scriptId);
      if (!target) return null;
      if (target.prim) return vectorOf(target.prim.pos);
      const p = target.prop.holder.position;
      return { x: p.x, y: p.y, z: p.z };
    },

    setPosition(scriptId, value) {
      const target = targetOf(scriptId);
      if (!target) return;
      const pos = { x: value.x, y: value.y, z: value.z };
      if (target.prim) {
        model.patch(target.prim, { pos });
        model.sync(target.prim);
      } else {
        target.prop.holder.position.set(pos.x, pos.y, pos.z);
        target.prop.position = pos;
      }
      register(target.id, target.prim ? 'prim' : 'prop', model.cellOf(pos), pos, { name: nameOf(scriptId) });
    },

    getRotation(scriptId) {
      const target = targetOf(scriptId);
      if (!target) return null;
      return quatOf(target.prim ? target.prim.quat : target.prop.holder.quaternion);
    },

    setRotation(scriptId, value) {
      const target = targetOf(scriptId);
      if (!target) return;
      const quat = new THREE.Quaternion(value.x, value.y, value.z, value.s ?? 1).normalize();
      if (target.prim) {
        model.patch(target.prim, { quat });
      } else {
        target.prop.holder.quaternion.copy(quat);
      }
      const record = objects.get(target.id);
      if (record) record.rotation = quatOf(quat);
    },

    getScale(scriptId) {
      const target = targetOf(scriptId);
      if (!target) return null;
      return target.prim ? vectorOf(target.prim.size) : vectorOf(target.prop.holder.scale);
    },

    setScale(scriptId, value) {
      const target = targetOf(scriptId);
      if (!target) return;
      const size = { x: value.x, y: value.y, z: value.z };
      if (target.prim) {
        model.patch(target.prim, { size });
      } else {
        target.prop.holder.scale.set(size.x, size.y, size.z);
      }
      const record = objects.get(target.id);
      if (record) record.scale = { ...size };
    },

    setText(scriptId, text, color, alpha) {
      const target = targetOf(scriptId);
      if (!target) return;
      // Floating text needs a sprite this viewer has not drawn yet, so the text
      // is kept on the object where the property panel can show it and a later
      // renderer can pick it up. Saying otherwise would be a lie to the script.
      if (target.prim) {
        target.prim.text = { text, color: vectorOf(color), alpha };
      } else {
        target.prop.text = { text, color: vectorOf(color), alpha };
      }
    },

    setAlpha(scriptId, alpha) {
      const target = targetOf(scriptId);
      if (!target) return;
      if (target.prim) model.patch(target.prim, { alpha });
      else target.prop.holder.traverse((node) => {
        if (!node.isMesh) return;
        node.material.transparent = alpha < 1;
        node.material.opacity = alpha;
      });
    },

    setColor(scriptId, color) {
      const target = targetOf(scriptId);
      if (!target) return;
      const hex = new THREE.Color(color.x, color.y, color.z).getStyle();
      if (target.prim) {
        model.patch(target.prim, { color: hex });
        return;
      }
      target.prop.holder.traverse((node) => {
        if (node.isMesh) node.material.color.set(hex);
      });
    },

    getObjectName(scriptId) {
      return nameOf(scriptId);
    },

    setObjectName(scriptId, name) {
      const target = targetOf(scriptId);
      if (!target) return;
      if (target.prim) model.patch(target.prim, { name });
      const record = objects.get(target.id);
      if (record) record.name = name;
    },

    // A script that dies takes its object with it, the way llDie does: a prim is
    // removed from the region's contents, a prop is hidden rather than deleted,
    // because the region file still says it is there.
    die(scriptId) {
      const target = targetOf(scriptId);
      if (!target) return;
      if (target.prim) model.remove(target.prim);
      else target.prop.holder.visible = false;
      objects.remove(target.id);
    },

    getRegionName() {
      const cell = model.cell;
      return cell ? `${cell.gx}-${cell.gy}` : 'region';
    },
  };

  const interpreter = createInterpreter({
    objects,
    world,
    onSay: ({ id, channel, text }) => say?.(nameOf(id), text, channel),
  });

  // --- running what the editor starts ---------------------------------------

  async function setRunning(objectId, itemId, running) {
    const scriptId = `${objectId}#${itemId}`;
    if (!running) {
      interpreter.stop(scriptId);
      return { ok: true, errors: [] };
    }

    const prim = primOf(objectId);
    const item = prim?.contents?.find((entry) => entry.itemId === itemId && entry.type === 'script');
    if (!prim || !item) return { ok: false, errors: [] };

    // Source comes from where the editor saved it: the host's asset endpoint, or
    // the device when there is no host. No source, no run.
    const asset = await assets?.fetchAsset(item.assetId);
    if (!asset || typeof asset.source !== 'string') {
      hud?.toast('that script has no readable source');
      return { ok: false, errors: [] };
    }

    sync();
    const result = interpreter.start(scriptId, asset.source);
    if (!result.ok) {
      hud?.toast(`${result.errors.length} compiler error${result.errors.length === 1 ? '' : 's'}`);
    }
    return result;
  }

  // Whatever the region says is running, runs: a prim whose script was left on
  // keeps making things happen when the region opens again.
  async function runAll() {
    sync();
    for (const prim of model.objects) {
      for (const item of prim.contents || []) {
        if (item.type === 'script' && item.running) await setRunning(prim.id, item.itemId, true);
      }
    }
  }

  function tick(dtMs) {
    interpreter.tick(dtMs);
  }

  return { objects, interpreter, world, placed, setRunning, runAll, tick, sync };
}
