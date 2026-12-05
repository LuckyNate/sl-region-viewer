import * as THREE from '/vendor/three.module.js';
import { GRAVITY } from '../agent/sim.js';

// ---------------------------------------------------------------------------
// Physics.
//
// What the prims are to the body, and what falls.
//
// Every prim the region is drawing is a block: the avatar cannot walk through
// it, can stand on top of it, and steps up anything low enough to be a kerb. A
// prim with Physics on is the one thing here that moves on its own — it drops
// until something holds it up, and then it stops.
//
// The shapes are measured from the meshes themselves, in the region's own axes,
// so a prim that has been turned, sliced or hollowed is met as it is drawn. What
// is measured is the prim's world box: that is the exact answer for a box and a
// generous one for a cylinder, which stops you at its rim instead of curving
// round it.
// ---------------------------------------------------------------------------

// The body's own numbers: the skeleton's footprint under its arms, and its crown.
export const BODY_RADIUS = 0.3;
export const BODY_HEIGHT = 1.7;
// A lip lower than this is a step you walk up, not a wall you stop at.
export const STEP_UP = 0.35;

const EPS = 0.001;

export function createPhysics({ model, heightAt, waterHeight }) {
  const box = new THREE.Box3();
  // One region-axis box per prim the viewer is drawing.
  const edges = new Map();
  // The vertical speed of each falling prim, so a fall is a fall and not a
  // series of little jumps. Keyed by the record itself, so a deleted prim's
  // speed goes with it.
  const fall = new WeakMap();

  // A prim in a region you are not standing in is not drawn, and what is not
  // drawn is not there: it cannot stop you from the next region over.
  function drawn(o) {
    return !!(o.mesh.parent && o.mesh.parent.visible);
  }

  // Three's world frame is y up; the region's is z up with y into the screen, so
  // each box is turned once here and everything after it reads in region metres.
  function measure() {
    edges.clear();
    for (const o of model.objects) {
      if (!drawn(o)) continue;
      o.mesh.updateWorldMatrix(true, true);
      box.setFromObject(o.mesh);
      if (box.isEmpty()) continue;
      edges.set(o, {
        minX: box.min.x,
        maxX: box.max.x,
        minY: -box.max.z,
        maxY: -box.min.z,
        minZ: box.min.y,
        maxZ: box.max.y,
      });
    }
  }

  // The highest thing that would hold the feet up at this spot: the top of a prim
  // the body is over. A lip within a step of the feet counts, so a kerb is
  // climbed rather than turned into a wall. The terrain is the sim's business and
  // is not repeated here.
  function floorAt(x, y, feet) {
    const reach = feet + STEP_UP;
    let best = -Infinity;
    for (const e of edges.values()) {
      if (x < e.minX - BODY_RADIUS || x > e.maxX + BODY_RADIUS) continue;
      if (y < e.minY - BODY_RADIUS || y > e.maxY + BODY_RADIUS) continue;
      if (e.maxZ <= reach && e.maxZ > best) best = e.maxZ;
    }
    return best;
  }

  // Is the body's footprint inside something it cannot pass? A prim whose top is
  // within a step of the feet is stepped onto, and one wholly above the head is
  // walked under.
  function blockedAt(x, y, feet) {
    const low = feet + STEP_UP;
    const high = feet + BODY_HEIGHT;
    for (const e of edges.values()) {
      if (e.maxZ <= low || e.minZ >= high) continue;
      const dx = x - Math.min(Math.max(x, e.minX), e.maxX);
      const dy = y - Math.min(Math.max(y, e.minY), e.maxY);
      if (dx * dx + dy * dy < BODY_RADIUS * BODY_RADIUS) return true;
    }
    return false;
  }

  // What holds a prim up: the ground under its middle, or the top of another prim
  // it is over. The highest of those wins, so a stack grows upwards.
  function supportUnder(e, self) {
    let ground = Math.max(
      heightAt((e.minX + e.maxX) / 2, (e.minY + e.maxY) / 2),
      waterHeight - 0.6
    );
    for (const [o, b] of edges) {
      if (o === self) continue;
      if (b.maxZ <= ground + EPS) continue;
      // A prim whose top is above this one's cannot be holding it up.
      if (b.maxZ > e.maxZ - EPS) continue;
      if (b.maxX < e.minX || b.minX > e.maxX) continue;
      if (b.maxY < e.minY || b.minY > e.maxY) continue;
      ground = b.maxZ;
    }
    return ground;
  }

  // A physical prim falls to whatever holds it up and stops there. Everything
  // else stands where it was put. A prim in your hand is not falling: the builder
  // holds it until it is let go.
  function settle(dt) {
    for (const o of model.objects) {
      if (!o.physical || o.held || !drawn(o)) continue;
      const e = edges.get(o);
      if (!e) continue;

      const ground = supportUnder(e, o);
      const bottom = e.minZ;
      let speed = fall.get(o) ?? 0;

      if (bottom > ground + EPS) {
        speed -= GRAVITY * dt;
        let next = bottom + speed * dt;
        if (next <= ground) {
          next = ground;
          speed = 0;
        }
        o.pos.z += next - bottom;
        model.sync(o);
      } else if (bottom < ground - EPS) {
        // Buried, by the terrain or by a prim that landed on it: lift it out
        // rather than leave it sunk.
        speed = 0;
        o.pos.z += ground - bottom;
        model.sync(o);
      } else {
        speed = 0;
      }

      fall.set(o, speed);
    }
  }

  // Once a frame, before the walk is stepped: fresh boxes, then the falling. What
  // the sim asks about walls and floors is then this frame's picture, not the
  // last one's.
  function step(dt) {
    measure();
    if (Number.isFinite(dt) && dt > 0) settle(dt);
  }

  return {
    step,
    measure,
    floorAt,
    blockedAt,
    // For the debug handle and for tests: the boxes as they were last measured,
    // and how fast a prim is currently falling.
    boxes: () => edges,
    speedOf: (o) => fall.get(o) ?? 0,
  };
}
