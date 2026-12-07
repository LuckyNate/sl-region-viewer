// ---------------------------------------------------------------------------
// The one seeded hash.
//
// Every placement that is not read from a file is decided here: given a seed and
// the same parts in the same order, the answer is the same number on every
// device, in every session, at any load order. No `Math.random`, no clock, no
// dependence on which chunk happened to be built first — which is what lets a
// cell you walked away from come back the way you left it.
//
// FNV-1a over the joined key, then a murmur-style finaliser, because FNV alone
// leaves neighbouring keys with neighbouring outputs and a cell of sticks would
// march in a line.
// ---------------------------------------------------------------------------

export function seededUnit(seed, ...parts) {
  let h = 2166136261;
  const key = [seed, ...parts].join(':');
  for (let i = 0; i < key.length; i++) h = Math.imul(h ^ key.charCodeAt(i), 16777619);
  h ^= h >>> 16;
  h = Math.imul(h, 0x7feb352d);
  h ^= h >>> 15;
  return (h >>> 0) / 4294967296;
}
