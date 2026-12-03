// Puts three.js where the client imports it from, with no bundler and no
// package.json dependency: public/vendor/three.module.js.
//
//   node tools/vendor-three.mjs
//
// A no-op when the file is already there, so `npm start` can call it every time.

import fsp from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const VERSION = '0.160.0';
const OUT = path.join(
  path.dirname(fileURLToPath(import.meta.url)),
  '..',
  'public',
  'vendor',
  'three.module.js'
);

const SOURCES = [
  `https://cdn.jsdelivr.net/npm/three@${VERSION}/build/three.module.js`,
  `https://unpkg.com/three@${VERSION}/build/three.module.js`,
];

async function present(file) {
  try {
    await fsp.access(file);
    return true;
  } catch {
    return false;
  }
}

if (await present(OUT)) {
  console.log('three.module.js already vendored');
} else {
  await fsp.mkdir(path.dirname(OUT), { recursive: true });
  let lastError;
  for (const url of SOURCES) {
    try {
      const res = await fetch(url);
      if (!res.ok) throw new Error(`${res.status} from ${url}`);
      const body = await res.text();
      if (!body.includes('export') || body.length < 100000) {
        throw new Error(`unexpected body from ${url}`);
      }
      await fsp.writeFile(OUT, body);
      console.log(`vendored three ${VERSION} -> ${path.relative(process.cwd(), OUT)}`);
      lastError = null;
      break;
    } catch (err) {
      lastError = err;
    }
  }
  if (lastError) {
    console.error('could not vendor three.js:', lastError.message);
    process.exitCode = 1;
  }
}
