// Hetu's pieces service: notes (and later images, files, links and small web apps) with every version kept.
// This first version has no screen. Claude reaches it through Hetu's graph, which also reads it for links:
//   GET  /export/graph  with GRAPH_EXPORT_TOKEN, from this server only
//   POST /mcp           with GRAPH_RELAY_TOKEN, from this server only, acting as PIECES_OWNER
// Hetu's desk reaches it through Hetu's sign-in server, for Fran only:
//   /desk/notes…, /desk/files…, /desk/held and /desk/sizes  with DESK_TOKEN, from this server only, with X-Pieces-Email set to PIECES_OWNER,
//   or to the space of their Work profile. The two doors above never give a space's notes.
// nginx never sends anything here; it listens on 127.0.0.1 only. Node's own http and SQLite, plus the kit (../kit).
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { graphDoor, exportEnvelope } from 'hetu-kit/source';
import { openStore } from './store.js';
import { deskNotes } from './desk-notes.js';
import { pieceTools } from './tools.js';
import { actingAs, sealKey } from './seal.js';
import { openFiles, fileDoor, limitsFrom } from './files.js';
import { stopsWell } from './stopping.js';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const env = process.env;
const PORT = Number(env.PORT || 8797);
const HOST = env.HOST || '127.0.0.1';
const DATA_DIR = env.DATA_DIR || path.join(HERE, '..', 'data');
const BASE_URL = String(env.BASE_URL || 'https://hetu.home.test').replace(/\/$/, '');
const OWNER = String(env.PIECES_OWNER || '')
  .trim()
  .toLowerCase();
const EXPORT_TOKEN = String(env.GRAPH_EXPORT_TOKEN || '').trim();
const RELAY_TOKEN = String(env.GRAPH_RELAY_TOKEN || '').trim();
const DESK_TOKEN = String(env.DESK_TOKEN || '').trim(); // optional: without it, the desk's notes are off
const MAX_BODY = 1024 * 1024;
const SPACE = /^space:[0-9a-f]{32}$/;

if (env.NODE_ENV === 'production') {
  const problem = !/^[^\s@]+@[^\s@]+$/.test(OWNER)
    ? "PIECES_OWNER has to be one email address (Fran's)"
    : EXPORT_TOKEN.length < 32 || RELAY_TOKEN.length < 32
      ? 'GRAPH_EXPORT_TOKEN and GRAPH_RELAY_TOKEN have to be set (32+ characters each)'
      : EXPORT_TOKEN === RELAY_TOKEN
        ? 'GRAPH_EXPORT_TOKEN and GRAPH_RELAY_TOKEN have to differ'
        : DESK_TOKEN && (DESK_TOKEN.length < 32 || DESK_TOKEN === EXPORT_TOKEN || DESK_TOKEN === RELAY_TOKEN)
          ? 'DESK_TOKEN has to be 32+ characters and differ from the other two'
          : '';
  if (problem) {
    console.error(`${problem}. Fix it in .env before starting.`);
    process.exit(1);
  }
}

fs.mkdirSync(DATA_DIR, { recursive: true });
// Every version is signed (seal.js). Notes have to be saved also when their key can't be read, so then only the signing is off.
let key = null;
try {
  key = sealKey(DATA_DIR);
} catch (e) {
  console.error('Signing versions is off:', String(e.message || e));
}
const store = openStore(path.join(DATA_DIR, 'pieces.db'), { key });
const tools = pieceTools(store, OWNER);
const files = openFiles({ db: store.db, dir: DATA_DIR, limits: limitsFrom(env) });

function json(res, status, data) {
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
  res.end(JSON.stringify(data));
}
function readJson(req) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    // Too large: stop keeping it but read it to the end, so the 413 still reaches the caller.
    req.on('data', (c) => {
      size += c.length;
      if (size > MAX_BODY) {
        if (chunks.length) chunks.length = 0;
        reject(Object.assign(new Error('Too large'), { status: 413 }));
      } else chunks.push(c);
    });
    req.on('end', () => {
      if (size > MAX_BODY) return;
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString('utf8') || 'null'));
      } catch {
        reject(Object.assign(new Error('Bad JSON'), { status: 400 }));
      }
    });
    req.on('error', reject);
  });
}

async function handle(req, res) {
  const p = new URL(req.url, 'http://x').pathname;
  if (p === '/healthz') {
    store.db.prepare('SELECT 1').get();
    res.writeHead(200, { 'content-type': 'text/plain' });
    return res.end('ok');
  }

  if (p === '/export/graph' && req.method === 'GET') {
    const door = OWNER ? graphDoor(req.headers, { token: EXPORT_TOKEN }) : 404;
    if (door !== 'ok') return json(res, door, { error: door === 401 ? 'Wrong or missing token' : 'Not found' });
    return json(
      res,
      200,
      exportEnvelope(
        { app: 'pieces', baseUrl: BASE_URL },
        { pieces: store.all(OWNER).filter((x) => store.heldFrom(OWNER, x.id) !== 'read') },
      ),
    );
  }

  if (p === '/mcp') {
    const door = OWNER ? graphDoor(req.headers, { token: RELAY_TOKEN }) : 404;
    if (door !== 'ok') return json(res, door, { error: door === 401 ? 'Wrong or missing token' : 'Not found' });
    if (req.method !== 'POST') {
      res.setHeader('allow', 'POST');
      return json(res, 405, { error: 'POST JSON-RPC here.' });
    }
    const body = await readJson(req),
      out = await actingAs(req.headers['x-hetu-conn'], () => tools.handle(body)); // which connection, from the graph, for the signed history
    if (!out) {
      res.writeHead(202);
      return res.end();
    }
    return json(res, 200, out);
  }
  if (p.startsWith('/desk/')) return desk(req, res, p);
  return json(res, 404, { error: 'Not found' });
}

// ---------- the desk's notes ----------
// Fran's own edits, from Hetu's desk (desk-notes.js).
/** The bytes of the files in a folder and the ones in it. */
function sizeOf(at) {
  let n = 0;
  for (const f of fs.readdirSync(at, { withFileTypes: true })) {
    const q = path.join(at, f.name);
    if (f.isDirectory()) n += sizeOf(q);
    else if (f.isFile())
      try {
        n += fs.statSync(q).size;
      } catch {
        /* just gone */
      }
  }
  return n;
}
async function desk(req, res, p) {
  const door = OWNER && DESK_TOKEN ? graphDoor(req.headers, { token: DESK_TOKEN }) : 404;
  if (door !== 'ok') return json(res, door, { error: door === 401 ? 'Wrong or missing token' : 'Not found' });
  // Whose notes: Fran's, or those of their Work profile, a space (auth/src/people/profiles.js). What says so is Hetu's sign-in server, which knows who's there.
  const whose = String(req.headers['x-pieces-email'] || '')
    .trim()
    .toLowerCase();
  if (whose !== OWNER && !SPACE.test(whose)) return json(res, 403, { error: "These notes are Fran's." });
  if (p === '/desk/files' || p.startsWith('/desk/files/'))
    return fileDoor(files, whose, req, res, p, { readJson, json });
  const url = new URL(req.url, 'http://x');
  // The notes on sensitive cards, all of them each time: no agent reads or changes those in ids (tools.js), and the graph doesn't get them. Those in locked are read and not changed. The desk asks Fran first by itself.
  if (p === '/desk/held' && req.method === 'PUT') {
    const { ids, locked = [] } = (await readJson(req)) || {},
      good = (list) =>
        Array.isArray(list) &&
        list.length <= 2000 &&
        list.every((x) => typeof x === 'string' && /^[A-Za-z0-9]{4,64}$/.test(x));
    if (!good(ids) || !good(locked)) return json(res, 400, { error: 'Send { "ids": ["a note’s id"], "locked": [] }.' });
    store.hold(whose, ids, locked);
    return json(res, 200, { held: ids.length });
  }
  // How much room the notes take, for the Performance page in Settings (auth/src/system/performance.js): sizes and ids only.
  if (p === '/desk/sizes' && req.method === 'GET') {
    // ?each: note by note with the files it names, for what one board keeps (auth/src/boards/storage.js).
    if (url.searchParams.has('each')) {
      const filed = files.byNote(whose);
      return json(res, 200, {
        notes: store.sizesEach(whose).map((x) => ({ ...x, files: filed.get(x.id) || { n: 0, bytes: 0 } })),
      });
    }
    return json(res, 200, {
      ...store.sizes(whose),
      files: files.size(whose),
      ...(whose === OWNER ? { all: sizeOf(DATA_DIR) } : {}),
    });
  }
  const { status, body } = await deskNotes(store, whose, 'Fran')(req.method, p, url.searchParams, () => readJson(req));
  return json(res, status, body);
}

const server = http.createServer((req, res) => {
  handle(req, res).catch((e) => {
    const status = e.status || 500;
    if (status === 500) console.error(e);
    if (!res.headersSent) json(res, status, { error: status === 500 ? 'Server error' : e.message });
    else res.end();
  });
});
stopsWell(server);
server.listen(PORT, HOST, () =>
  console.log(`Hetu pieces on http://${HOST}:${PORT}${OWNER ? '' : ' (no PIECES_OWNER: its doors are off)'}`),
);

// The bin empties itself: pieces in it longer than 30 days go for good, once an hour. So do files no note points at.
function tidy() {
  try {
    const n = store.purge();
    if (n) console.log(`bin: ${n} piece(s) gone for good`);
  } catch (e) {
    console.error('bin', e);
  }
  try {
    const n = files.sweep();
    if (n) console.log(`files: ${n} that no note uses gone for good`);
  } catch (e) {
    console.error('files', e);
  }
}
setInterval(tidy, 3600e3).unref();
