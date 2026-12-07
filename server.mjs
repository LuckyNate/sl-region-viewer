// Prototype local host: serves the client, the region folder on disk,
// and accepts journal writes so "always saved" lives server-side from day one.
//
// Deploying later means pointing the client at a real host. Same fetch paths.

import http from 'node:http';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { ensureRegion, REGION_DIR, REGIONS_ROOT, GRID } from './tools/gen-region.mjs';
// The same checker the client falls back to, so a script does not pass on the
// phone and fail on the desktop.
import { check as checkLSL } from './public/script/check.js';

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC_DIR = path.join(ROOT, 'public');
const PORT = Number(process.env.PORT || 3000);
const HOST = '0.0.0.0';

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.xml': 'application/xml; charset=utf-8',
  '.glb': 'model/gltf-binary',
  '.gltf': 'model/gltf+json',
  '.raw': 'application/octet-stream',
  '.bin': 'application/octet-stream',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.ktx2': 'image/ktx2',
  '.svg': 'image/svg+xml',
};

function log(...args) {
  console.log(new Date().toISOString(), ...args);
}

async function serveFile(res, filePath) {
  try {
    const body = await fsp.readFile(filePath);
    res.writeHead(200, {
      'Content-Type': MIME[path.extname(filePath).toLowerCase()] || 'application/octet-stream',
      'Content-Length': body.length,
      'Cache-Control': 'no-store',
    });
    res.end(body);
  } catch (err) {
    if (err.code === 'ENOENT' || err.code === 'EISDIR') {
      res.writeHead(404, { 'Content-Type': 'text/plain' });
      res.end('not found');
      return;
    }
    log('read error', err.message);
    res.writeHead(500, { 'Content-Type': 'text/plain' });
    res.end('read error');
  }
}

async function serveStatic(res, rootDir, relative) {
  const target = path.resolve(rootDir, relative);
  if (target !== rootDir && !target.startsWith(rootDir + path.sep)) {
    res.writeHead(403, { 'Content-Type': 'text/plain' });
    res.end('forbidden');
    return;
  }
  await serveFile(res, target);
}

async function readBody(req, limit = 2 * 1024 * 1024) {
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > limit) throw new Error('body too large');
    chunks.push(chunk);
  }
  return Buffer.concat(chunks).toString('utf8');
}

async function readState() {
  const dir = path.join(REGION_DIR, 'journal');
  let files = [];
  try {
    files = (await fsp.readdir(dir)).filter((f) => f.endsWith('.log')).sort();
  } catch {
    files = [];
  }

  let agent = null;
  let savedAt = null;
  let ops = 0;
  for (const file of files) {
    const text = await fsp.readFile(path.join(dir, file), 'utf8');
    for (const line of text.split('\n')) {
      if (!line.trim()) continue;
      ops++;
      try {
        const op = JSON.parse(line);
        if (op.type === 'agent.move' && op.agent) {
          agent = op.agent;
          savedAt = op.t ?? null;
        }
      } catch {
        // skip a torn line rather than refusing to serve state
      }
    }
  }
  return { region: `${GRID.x}-${GRID.y}`, ops, agent, savedAt };
}

async function appendJournal(op) {
  const dir = path.join(REGION_DIR, 'journal');
  await fsp.mkdir(dir, { recursive: true });
  const day = new Date().toISOString().slice(0, 10);
  const line = JSON.stringify({ t: Date.now(), ...op }) + '\n';
  await fsp.appendFile(path.join(dir, `${day}.log`), line);
}

// ---------------------------------------------------------------------------
// The regions' objects.
//
// Every region folder in the ring carries `objects.llsd.xml`, one LLSD document
// per linkset, and that file is the region's contents: a prim belongs to the
// region it stands in, so a build in a neighbour is written next door. On disk it
// is exactly what a build backup is, so a region can be filled by dropping a file
// in, and carried off by copying one.
//
// A GET with no cell hands over every region's documents at once and names the
// regions it read — an emptied region is still one that exists — and a PUT names
// the single region it writes.
// ---------------------------------------------------------------------------

// A region folder is named for its grid position, each half of which may be
// negative: `0-0`, `1-0`, `-1--1`.
const CELL_NAME = /^-?\d+--?\d+$/;

function objectsFile(cell) {
  return path.join(REGIONS_ROOT, cell, 'objects.llsd.xml');
}

async function readObjectFiles() {
  const entries = await fsp.readdir(REGIONS_ROOT, { withFileTypes: true }).catch(() => []);
  const cells = entries
    .filter((entry) => entry.isDirectory() && CELL_NAME.test(entry.name))
    .map((entry) => entry.name)
    .sort();
  const parts = [];
  for (const cell of cells) {
    try {
      parts.push(await fsp.readFile(objectsFile(cell), 'utf8'));
    } catch {
      // A region whose file has not been written yet is empty, not missing.
    }
  }
  return { cells, text: parts.join('\n') };
}

async function writeObjects(cell, text) {
  // Written beside the file and renamed over it, so a torn write cannot leave a
  // region half built.
  const file = objectsFile(cell);
  const tmp = `${file}.tmp`;
  await fsp.writeFile(tmp, text);
  await fsp.rename(tmp, file);
}

// ---------------------------------------------------------------------------
// Script assets.
//
// Second Life keeps a script's text in its asset service and hands the viewer a
// capability to upload it; this host keeps it in the region folder next to the
// journal instead. A GET is the fetch, a PUT is the upload, and the answer to a
// PUT carries what the compiler stand-in made of the source.
// ---------------------------------------------------------------------------

const SCRIPT_DIR = path.join(REGION_DIR, 'scripts');
const SCRIPT_FILE = path.join(SCRIPT_DIR, 'assets.json');

async function readScripts() {
  try {
    const map = JSON.parse(await fsp.readFile(SCRIPT_FILE, 'utf8'));
    return map && typeof map === 'object' ? map : {};
  } catch {
    return {};
  }
}

async function writeScripts(map) {
  await fsp.mkdir(SCRIPT_DIR, { recursive: true });
  // Written beside the file and renamed over it, so a crash mid-write cannot
  // leave a half a region's scripts behind.
  const tmp = `${SCRIPT_FILE}.tmp`;
  await fsp.writeFile(tmp, JSON.stringify(map, null, 2));
  await fsp.rename(tmp, SCRIPT_FILE);
}

await ensureRegion();
log(`region ready at ${path.relative(ROOT, REGION_DIR)}`);

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://localhost');
  const { pathname } = url;

  try {
    if (pathname === '/api/state' && req.method === 'GET') {
      const body = JSON.stringify(await readState());
      res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
      res.end(body);
      return;
    }

    if (pathname === '/api/journal' && req.method === 'POST') {
      const text = await readBody(req);
      let op;
      try {
        op = JSON.parse(text);
      } catch {
        res.writeHead(400, { 'Content-Type': 'text/plain' });
        res.end('bad json');
        return;
      }
      if (!op || typeof op.type !== 'string') {
        res.writeHead(400, { 'Content-Type': 'text/plain' });
        res.end('missing type');
        return;
      }
      await appendJournal(op);
      res.writeHead(204, { 'Cache-Control': 'no-store' });
      res.end();
      return;
    }

    if (pathname === '/api/objects') {
      const cell = url.searchParams.get('cell');
      if (cell !== null && !CELL_NAME.test(cell)) {
        res.writeHead(400, { 'Content-Type': 'text/plain' });
        res.end('bad region name');
        return;
      }

      if (req.method === 'GET') {
        if (cell) {
          let text;
          try {
            text = await fsp.readFile(objectsFile(cell), 'utf8');
          } catch {
            res.writeHead(404, { 'Content-Type': 'text/plain' });
            res.end('this region has no objects file');
            return;
          }
          res.writeHead(200, { 'Content-Type': 'application/xml; charset=utf-8', 'Cache-Control': 'no-store' });
          res.end(text);
          return;
        }

        const all = await readObjectFiles();
        res.writeHead(200, {
          'Content-Type': 'application/xml; charset=utf-8',
          'Cache-Control': 'no-store',
          // The regions that were read, so the viewer knows which files exist.
          'X-Region-Cells': all.cells.join(','),
        });
        res.end(all.text);
        return;
      }

      if (req.method === 'PUT') {
        if (!cell) {
          res.writeHead(400, { 'Content-Type': 'text/plain' });
          res.end('name the region');
          return;
        }
        const text = await readBody(req);
        // Not a parser: a file that does not open like an objects file is refused
        // rather than written over the region's contents.
        if (!/^\s*<\?xml/.test(text) || !text.includes('<llsd')) {
          res.writeHead(400, { 'Content-Type': 'text/plain' });
          res.end('not an objects file');
          return;
        }
        await writeObjects(cell, text);
        // Documents, not mentions: the header comment names `<llsd>` too.
        const linksets = (text.match(/<llsd>\s*<map/g) || []).length;
        await appendJournal({ type: 'objects.save', cell, linksets, bytes: text.length });
        res.writeHead(204, { 'Cache-Control': 'no-store' });
        res.end();
        return;
      }

      res.writeHead(405, { 'Content-Type': 'text/plain' });
      res.end('method not allowed');
      return;
    }

    if (pathname.startsWith('/api/scripts/')) {
      const assetId = decodeURIComponent(pathname.slice('/api/scripts/'.length));
      if (!assetId || assetId.includes('/')) {
        res.writeHead(400, { 'Content-Type': 'text/plain' });
        res.end('bad asset id');
        return;
      }

      const scripts = await readScripts();

      if (req.method === 'GET') {
        const asset = scripts[assetId];
        if (!asset) {
          res.writeHead(404, { 'Content-Type': 'text/plain' });
          res.end('no such asset');
          return;
        }
        res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
        res.end(JSON.stringify(asset));
        return;
      }

      if (req.method === 'PUT') {
        let upload;
        try {
          upload = JSON.parse(await readBody(req, 1024 * 1024));
        } catch {
          res.writeHead(400, { 'Content-Type': 'text/plain' });
          res.end('bad json');
          return;
        }
        if (!upload || typeof upload.source !== 'string') {
          res.writeHead(400, { 'Content-Type': 'text/plain' });
          res.end('missing source');
          return;
        }

        const revision = Number.isFinite(upload.revision) ? upload.revision : 1;
        const target = typeof upload.target === 'string' ? upload.target : 'Mono';
        const compile = checkLSL(upload.source);
        const stored = { assetId, source: upload.source, revision, target, updatedAt: Date.now() };

        scripts[assetId] = stored;
        await writeScripts(scripts);
        await appendJournal({
          type: 'script.upload',
          assetId,
          revision,
          target,
          ok: compile.ok,
          errors: compile.errors.length,
        });

        res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
        res.end(JSON.stringify({ ...stored, compile }));
        return;
      }

      res.writeHead(405, { 'Content-Type': 'text/plain' });
      res.end('method not allowed');
      return;
    }

    if (pathname.startsWith('/regions/')) {
      await serveStatic(res, REGIONS_ROOT, pathname.slice('/regions/'.length));
      return;
    }

    await serveStatic(res, PUBLIC_DIR, pathname === '/' ? 'index.html' : pathname.slice(1));
  } catch (err) {
    log('request error', pathname, err.message);
    res.writeHead(500, { 'Content-Type': 'text/plain' });
    res.end('server error');
  }
});

server.listen(PORT, HOST, () => {
  log(`listening on http://${HOST}:${PORT}`);
});
