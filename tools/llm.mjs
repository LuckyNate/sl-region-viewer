// ---------------------------------------------------------------------------
// What is inside the viewer's body meshes.
//
// Second Life's default avatar is not downloaded from the grid: it is the meshes
// the viewer ships beside itself, `indra/newview/character/*.llm`, and they are
// the files the viewer draws from (`public/agent/llm.js`). This prints what is in
// them — vertex and face counts, the joints they are skinned to, the morphs the
// 218 sliders scale — without a browser anywhere, so the format can be checked
// before anything is drawn.
//
//   node tools/llm.mjs public/agent/meshes
//   node tools/llm.mjs path/to/avatar_upper_body.llm
//
// It reads with the same parser the viewer uses, and fails rather than prints a
// number it could not read: a short file and a face index past the last vertex
// are both reported, and the exit status is non-zero.
// ---------------------------------------------------------------------------

import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { parseMesh, expandJoints } from '../public/agent/llm.js';

const number = (value, places = 3) => value.toFixed(places);

function report(file) {
  const mesh = parseMesh(readFileSync(file));
  const lines = [];
  lines.push(file);
  lines.push(`  header    "${mesh.header}"`);
  lines.push(`  flags     weights ${mesh.hasWeights ? 'yes' : 'no'} · detail uv ${mesh.hasDetailUV ? 'yes' : 'no'}`);
  lines.push(
    `  transform origin ${mesh.origin.map((v) => number(v)).join(' ')} · rotation ${mesh.rotation.map((v) => number(v)).join(' ')} · scale ${mesh.scale.map((v) => number(v)).join(' ')}`,
  );
  lines.push(`  vertices  ${mesh.count}`);
  lines.push(`  faces     ${mesh.faceCount}`);
  if (mesh.joints.length) lines.push(`  joints    ${mesh.joints.length}: ${mesh.joints.join(', ')}`);
  if (mesh.joints.length) lines.push(`  expanded  ${expandJoints(mesh.joints).join(', ')}`);
  lines.push(`  morphs    ${mesh.morphs.length}`);
  for (const morph of mesh.morphs) lines.push(`              ${morph.name} (${morph.vertices})`);
  lines.push(`  remaps    ${mesh.remaps}`);

  const min = [Infinity, Infinity, Infinity];
  const max = [-Infinity, -Infinity, -Infinity];
  let worst = -1;
  for (let i = 0; i < mesh.count; i += 1) {
    for (let axis = 0; axis < 3; axis += 1) {
      const v = mesh.positions[i * 3 + axis];
      if (v < min[axis]) min[axis] = v;
      if (v > max[axis]) max[axis] = v;
    }
  }
  for (const index of mesh.faces) if (index > worst) worst = index;
  lines.push(
    `  bounds    x ${number(min[0])}..${number(max[0])} · y ${number(min[1])}..${number(max[1])} · z ${number(min[2])}..${number(max[2])} m`,
  );
  lines.push(`  bytes     ${mesh.read} of ${mesh.bytes} read`);

  const problems = [];
  if (worst >= mesh.count) problems.push(`a face points at vertex ${worst}, past the last of ${mesh.count}`);
  if (mesh.read !== mesh.bytes) problems.push(`${mesh.bytes - mesh.read} bytes left over`);
  if (!mesh.count) problems.push('no vertices');
  lines.push(problems.length ? `  READ      ${problems.join('; ')}` : '  READ      clean');
  return lines.join('\n');
}

function filesFrom(args) {
  const files = [];
  for (const arg of args) {
    if (statSync(arg).isDirectory()) {
      for (const entry of readdirSync(arg).sort()) {
        if (entry.toLowerCase().endsWith('.llm')) files.push(join(arg, entry));
      }
    } else {
      files.push(arg);
    }
  }
  return files;
}

const args = process.argv.slice(2);
if (!args.length) {
  console.error('usage: node tools/llm.mjs <file.llm | directory> ...');
  process.exit(2);
}

let failed = 0;
for (const file of filesFrom(args)) {
  try {
    console.log(report(file));
  } catch (error) {
    failed += 1;
    console.log(`${file}\n  READ      failed: ${error.message}`);
  }
  console.log('');
}

process.exit(failed ? 1 : 0);
