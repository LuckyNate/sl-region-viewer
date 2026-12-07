import * as THREE from '/vendor/three.module.js';
import { SEED, fbm } from './heightfield.js';

// ---------------------------------------------------------------------------
// Biomes: what a place is, and what stands on it.
//
// A biome is a row in a table, not a branch in a terrain function. Each row
// says what the ground looks like there and how many of each small thing a
// 32 m cell of it holds, so the colour under your feet and the sticks lying on
// it come from one decision instead of two that can disagree.
//
// Nothing here generates terrain or moves anything: the ground is heightfield.js
// and still is. A biome is read off that ground — how high it is over the water,
// how steep it is, how wet the region is — and blended between neighbours rather
// than switched at an edge.
// ---------------------------------------------------------------------------

// In blend order. `items` is per 32 m cell: the unit a seeded cell spawns in, so
// the number in the table is what one cell holds, not a density to be converted.
// A fraction is a chance per cell, the way QuiverMobile writes `boar: 0.7`.
export const BIOMES = [
  { key: 'water', name: 'Water', color: '#7d8264', items: { stick: 0, stone: 0 } },
  { key: 'shore', name: 'Shore', color: '#c9bd97', items: { stick: 2, stone: 3 } },
  { key: 'meadow', name: 'Meadow', color: '#6d8a4c', items: { stick: 6, stone: 4 } },
  { key: 'forest', name: 'Forest', color: '#4d6a3b', items: { stick: 14, stone: 2 } },
  { key: 'rock', name: 'Rock', color: '#8b8377', items: { stick: 1, stone: 8 } },
  { key: 'snow', name: 'Snow', color: '#d8dee0', items: { stick: 0, stone: 1 } },
];

const COLOURS = BIOMES.map((biome) => new THREE.Color(biome.color));

const clamp01 = (v) => (v < 0 ? 0 : v > 1 ? 1 : v);

function smoothstep(edge0, edge1, v) {
  const t = clamp01((v - edge0) / (edge1 - edge0));
  return t * t * (3 - 2 * t);
}

// How wet a place is, independent of how high it is: one slow field, spread out
// so its middle does not sit in a narrow band around 0.5 the way raw fbm does.
// Meadow and forest are the same elevation split by this, which is why a forest
// can border a meadow on flat ground.
const MOISTURE_SPREAD = 4;

export function moistureAt(x, y) {
  return clamp01((fbm(x / 480, y / 480, 4, SEED + 909) - 0.5) * MOISTURE_SPREAD + 0.5);
}

// The biome weights at a point, normalised into `out` (one entry per BIOMES row).
// Taking a height and a slope rather than asking for them is deliberate: chunks
// already measured both, and a scatter cell asks the same question about its own
// centre, so one function serves the ground and what stands on it.
export function biomeWeights(h, slope, moisture, waterHeight, out) {
  const e = h - waterHeight;

  // Underwater fades into shore as the ground rises out of it, which is how the
  // wet colour becomes sand without a shoreline being drawn anywhere.
  const wet = 1 - smoothstep(-1.2, 0.3, e);
  const shore = smoothstep(-1.2, 0.3, e) * (1 - smoothstep(2.2, 6.5, e));

  // Green land, up to the tree line; snow takes over above it. The bands are
  // set against this world's own heights, not a textbook mountain: land runs
  // from the waterline to about 76 m over it, so a snow line at 52 is the top of
  // the highest island and a slope line higher than that would never show.
  const green = smoothstep(2.2, 6.5, e) * (1 - smoothstep(48, 72, e));
  const snow = smoothstep(52, 76, e);
  const woods = smoothstep(0.42, 0.62, moisture);
  let meadow = green * (1 - woods);
  let forest = green * woods;

  // Rock is steepness, and the shoulders high enough to be bare. It comes out of
  // the vegetation only, so a snowy peak is still snow with rock through it.
  const steep = smoothstep(0.55, 0.95, slope) * smoothstep(0.5, 3, e);
  const high = smoothstep(38, 66, e) * 0.7;
  const rock = Math.max(steep, high);
  meadow *= 1 - rock;
  forest *= 1 - rock;

  out[0] = wet;
  out[1] = shore;
  out[2] = meadow;
  out[3] = forest;
  out[4] = rock;
  out[5] = snow;

  let sum = 0;
  for (let i = 0; i < out.length; i++) sum += out[i];
  if (sum <= 0) {
    out.fill(0);
    out[2] = 1;
    return out;
  }
  for (let i = 0; i < out.length; i++) out[i] /= sum;
  return out;
}

// The colour of the place: the biomes' own colours mixed by their weights, so a
// boundary is a blend rather than a line. `out` is a THREE.Color, reused by the
// caller — a chunk asks this once per vertex and must not allocate.
export function mixColour(weights, out) {
  let r = 0;
  let g = 0;
  let b = 0;
  for (let i = 0; i < BIOMES.length; i++) {
    const w = weights[i];
    if (w <= 0) continue;
    const c = COLOURS[i];
    r += c.r * w;
    g += c.g * w;
    b += c.b * w;
  }
  out.setRGB(r, g, b);
  return out;
}

// What one cell of this mixture carries, per small kind. Fractional, so a cell
// on a meadow/forest edge holds a little of each and the counts the caller turns
// into whole items stay stable for a given cell.
export function cellItems(weights) {
  let stick = 0;
  let stone = 0;
  for (let i = 0; i < BIOMES.length; i++) {
    const w = weights[i];
    if (w <= 0) continue;
    stick += BIOMES[i].items.stick * w;
    stone += BIOMES[i].items.stone * w;
  }
  return { stick, stone };
}

// Which row a mixture is mostly: for readouts, and for anything that needs one
// answer rather than a blend.
export function dominantBiome(weights) {
  let best = 0;
  for (let i = 1; i < BIOMES.length; i++) if (weights[i] > weights[best]) best = i;
  return BIOMES[best];
}
