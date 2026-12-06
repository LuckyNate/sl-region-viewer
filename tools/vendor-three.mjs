// Puts three.js where the client imports it from, with no bundler and no
// package.json dependency: public/vendor/three.module.js, and the addons the
// prop loader needs beside it — GLTFLoader.js and BufferGeometryUtils.js — with
// their bare `three` imports rewritten to the local copy.
//
//   node tools/vendor-three.mjs
//
// A no-op for whatever is already there, so `npm start` can call it every time.

import fsp from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const VERSION = '0.160.0';
const OUT = path.join(
  path.dirname(fileURLToPath(import.meta.url)),
  '..',
  'public',
  'vendor'
);

const SOURCES = [
  (file) => `https://cdn.jsdelivr.net/npm/three@${VERSION}/${file}`,
  (file) => `https://unpkg.com/three@${VERSION}/${file}`,
];

// The addons sit next to three.module.js and import each other by relative path,
// so the only specifiers that need fixing are the bare ones. BufferGeometryUtils
// is written before GLTFLoader is read, but the order here does not matter: each
// file is rewritten on its own.
const FILES = [
  {
    name: 'three.module.js',
    file: 'build/three.module.js',
    minimum: 100000,
    rewrite: [],
  },
  {
    name: 'GLTFLoader.js',
    file: 'examples/jsm/loaders/GLTFLoader.js',
    minimum: 50000,
    rewrite: [
      ["from 'three'", "from './three.module.js'"],
      ["from '../utils/BufferGeometryUtils.js'", "from './BufferGeometryUtils.js'"],
    ],
  },
  {
    name: 'BufferGeometryUtils.js',
    file: 'examples/jsm/utils/BufferGeometryUtils.js',
    minimum: 10000,
    rewrite: [["from 'three'", "from './three.module.js'"]],
  },
];

async function present(file) {
  try {
    await fsp.access(file);
    return true;
  } catch {
    return false;
  }
}

async function download(file) {
  let lastError;
  for (const url of SOURCES.map((build) => build(file))) {
    try {
      const res = await fetch(url);
      if (!res.ok) throw new Error(`${res.status} from ${url}`);
      const body = await res.text();
      if (!body.includes('export') || body.length < 1000) {
        throw new Error(`unexpected body from ${url}`);
      }
      return body;
    } catch (err) {
      lastError = err;
    }
  }
  throw lastError;
}

await fsp.mkdir(OUT, { recursive: true });

for (const wanted of FILES) {
  const target = path.join(OUT, wanted.name);
  if (await present(target)) {
    console.log(`${wanted.name} already vendored`);
    continue;
  }

  let body;
  try {
    body = await download(wanted.file);
  } catch (err) {
    console.error(`could not vendor ${wanted.name}:`, err.message);
    process.exitCode = 1;
    continue;
  }

  if (body.length < wanted.minimum) {
    console.error(`could not vendor ${wanted.name}: body too small to be the real file`);
    process.exitCode = 1;
    continue;
  }

  for (const [find, replace] of wanted.rewrite) body = body.split(find).join(replace);
  await fsp.writeFile(target, body);
  console.log(`vendored ${wanted.name} (three ${VERSION}) -> ${path.relative(process.cwd(), target)}`);
}
