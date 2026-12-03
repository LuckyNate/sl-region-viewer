// Prototype local host: serves the client, the region folder on disk,
// and accepts journal writes so "always saved" lives server-side from day one.
//
// Deploying later means pointing the client at a real host. Same fetch paths.

import http from 'node:http';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { ensureRegion, REGION_DIR, REGIONS_ROOT, GRID } from './tools/gen-region.mjs';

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
