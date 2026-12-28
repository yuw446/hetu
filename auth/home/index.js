// Hetu on this computer, for the boards kept here: the same desk and the same chains as on the web, from this computer alone, so
// they open and run without internet. The menu bar app runs it (README.md): node index.js <folder>
//
// It reaches nothing outside: the client brings the boards in as files, and the AI models here answer over the client's line.
// Any web page open in a browser on this computer can call a port of its own, and so can other programs. So: it only listens on this
// computer; it answers only when asked for by its exact address; and it opens nothing without a cookie, which only an address that
// works once, for a minute, gives out. The app asks for that address over this program's input, where nobody else can.
// A cookie goes to every port of this computer, though, so other programs that serve pages here can see it. So what the page asks for
// also has to carry a key, which that address leaves in this address's own storage (desk/boards/home.js).
//
// It's started for one of two kinds of folder. The usual one has copies of an account's boards (store.js). With --mine it has boards that are only on this
// computer, of someone who may have no account (mine.js), with notes (notes.js). Both can run at once, so each has its own port and its own cookie.
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import readline from 'node:readline';
import { DatabaseSync } from 'node:sqlite';
import { fileURLToPath } from 'node:url';
import { createApp } from '../src/server.js';
import { makeAi } from '../src/agents/ai.js';
import { makeClients } from '../src/system/clients.js';
import { makeCopies } from '../src/boards/copies.js';
import { NO_PROFILES } from '../src/people/profiles.js';
import { makeDesk } from '../src/boards/desk.js';
import { makeMade } from '../src/custom/made.js';
import { makeMaps } from '../src/boards/map.js';
import { makePatches } from '../src/cards/patches.js';
import { makeRecords } from '../src/cards/records.js';
import { makeUsage } from '../src/agents/usage.js';
import { makeStore } from './store.js';

/** What differs between the two: port, cookie, and what its pages say. */
const COPIES = {
    port: 47610,
    cookie: 'hetu_home',
    how: 'Click the five dots and choose Open Hetu Offline.',
    again: 'Choose Open Hetu Offline in the menu bar again.',
  },
  MINE = {
    port: 47611,
    cookie: 'hetu_mine',
    how: 'Click the five dots and choose Open the Boards on This Mac.',
    again: 'Choose Open the Boards on This Mac in the menu bar again.',
  };
const TICKET_MS = 60_000,
  LOOK_MS = 2000;
const hash = (s) => crypto.createHash('sha256').update(String(s)).digest('hex'),
  same = (a, b) => crypto.timingSafeEqual(Buffer.from(hash(a)), Buffer.from(hash(b)));

/** Start it. folder: where the client keeps the boards; gone() is called when the client deletes it. mine: it's the folder of the boards that are only here.
 *  port 0: any free one. Answers { base, ticket(board), take(file), look(), state(), close() }; take only with mine. */
export async function start({
  folder,
  mine = false,
  port = (mine ? MINE : COPIES).port,
  tick = 30_000,
  look = LOOK_MS,
  gone = () => {},
  now = Date.now,
}) {
  const own = mine ? MINE : COPIES;
  fs.mkdirSync(folder, { recursive: true, mode: 0o700 });
  const db = new DatabaseSync(path.join(folder, 'home.db'));
  fs.chmodSync(path.join(folder, 'home.db'), 0o600);
  db.exec('PRAGMA journal_mode = WAL; PRAGMA busy_timeout = 5000;');
  const nowhere = async () => {
    throw new Error('nothing is fetched here');
  };
  // Only loaded when it's needed: it also uses ../../pieces, which a computer with nothing but copies does without.
  const { makeMine, owner } = mine ? await import('./mine.js') : {},
    notes = mine ? (await import('./notes.js')).makeNotes({ folder, owner: owner(), now }) : null;
  const desk = makeDesk({ db }),
    made = makeMade({ db, desk, fetchImpl: nowhere }),
    patches = makePatches({ db, desk }),
    records = makeRecords({ db, desk }),
    maps = makeMaps({ db, desk });
  const clients = makeClients({ db }),
    usage = makeUsage({ db });
  const ai = makeAi({
    db,
    desk,
    usage,
    keyFor: () => '',
    hasKey: () => false,
    readNote: notes?.readNote || (async () => null),
    outsOf: made.outsOf,
    rowsOf: records.textOf,
    clients,
    fetchImpl: nowhere,
    outFetch: nowhere,
    away: true,
    perDay: 100_000,
  });
  const store = mine ? makeMine({ db, desk, made, ai, notes, now }) : makeStore({ db, desk, folder, now });
  store.look();
  /** The cards' state, with a mark on those that came in a file: their prompt shows until they've answered here. */
  const state = (...of) => {
    const s = ai.state(...of);
    for (const c of s.cards || []) if (store.unread(c.card, c.answeredAt)) c.fresh = true;
    return s;
  };

  const secret = () => crypto.randomBytes(32).toString('hex'),
    session = secret(),
    keys = { page: secret(), frame: secret() },
    tickets = new Map();
  const COOKIE = new RegExp(`(?:^|;\\s*)${own.cookie}=([a-f0-9]{64})(?:;|$)`),
    cookie = (req) => COOKIE.exec(String(req.headers.cookie || ''))?.[1] || '';
  let base = '';
  // The one person here, in place of sign-in (src/people/core.js).
  const auth = {
    get baseOrigin() {
      return base;
    },
    sessionEmail: (req) => (same(cookie(req), session) ? store.owner()?.email || '' : ''),
    isOwner: (email) => !!email && email === store.owner()?.email,
    appsFor: () => [],
    connectorsFor: () => [],
    profiles: { ...NO_PROFILES, makes: () => true },
  };
  const app = createApp(auth, {
    desk,
    made,
    patches,
    records,
    maps,
    clients,
    ai: mine ? { ...ai, state } : ai,
    ...(notes ? { pieces: notes.pieces } : {}),
    copies: makeCopies({ db, desk, made, patches, records, ai }),
    home: store,
    fetchImpl: notes?.fetchImpl || nowhere,
  });

  const say = (res, status, title, text, { script = '', cookies } = {}) => {
    const nonce = crypto.randomBytes(16).toString('base64');
    res.writeHead(status, {
      'Content-Type': 'text/html; charset=utf-8',
      'Cache-Control': 'no-store',
      'X-Frame-Options': 'DENY',
      'X-Content-Type-Options': 'nosniff',
      'Referrer-Policy': 'no-referrer',
      'Content-Security-Policy': `default-src 'none'; style-src 'unsafe-inline'; script-src 'nonce-${nonce}'; base-uri 'none'; frame-ancestors 'none'`,
      ...(cookies ? { 'Set-Cookie': cookies } : {}),
    });
    res.end(
      `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Hetu</title><style>:root{color-scheme:light dark}body{display:grid;place-content:center;min-height:90vh;margin:0;padding:1.5rem;text-align:center;font:1rem/1.5 ui-sans-serif,system-ui,sans-serif;background:light-dark(#fbfaf8,#12110e);color:light-dark(#16150f,#ecebe4)}h1{font-size:1.5rem;margin:0 0 .5rem}p{margin:0;max-width:24rem;text-wrap:balance;color:light-dark(#6b6a62,#8e8c82)}</style><h1>${title}</h1><p>${text}</p>${script && `<script nonce="${nonce}">${script}</script>`}</html>`,
    );
  };
  const closed = (res) => say(res, 401, 'Open Hetu from the menu bar', own.how);
  const server = http.createServer((req, res) => {
    // A web page can point a name of its own at this computer, but the browser then says that name here.
    if (req.headers.host !== base.slice('http://'.length))
      return say(res, 421, 'Not here', 'This address isn’t Hetu’s.');
    // The app inside reads an address after tidying it (`/x/../y` is `/y`), so one that isn't tidy already would get past what's below.
    const p = req.url.split('?')[0],
      tidy = URL.canParse(req.url, base) ? new URL(req.url, base) : null;
    if (tidy?.origin !== base || tidy.pathname !== p)
      return say(res, 400, 'Not here', 'That isn’t an address of Hetu’s.');
    if (p === '/open/') return closed(res);
    const open = /^\/open\/([a-f0-9]{48})$/.exec(p);
    if (open && req.method === 'GET') {
      const t = tickets.get(hash(open[1]));
      tickets.delete(hash(open[1]));
      if (!t || t.until < now()) return say(res, 403, 'This link was used already', own.again);
      return say(res, 200, 'Opening…', '', {
        cookies: `${own.cookie}=${session}; Path=/; HttpOnly; SameSite=Strict`,
        script: `try { localStorage.setItem('hetu-home', '${JSON.stringify(keys)}'); ${t.board ? `localStorage.setItem('hetu-home:last', '${t.board}'); ` : ''}location.replace('/'); } catch { document.querySelector('h1').textContent = 'Hetu can’t open here'; document.querySelector('p').textContent = 'This browser keeps nothing for websites. Allow it for this address, or use another browser.'; }`,
      });
    }
    const line = /^\/desk\/client\/(jobs|offer|say)$/.test(p); // the client's own, with its token
    const plain =
      req.method === 'GET' &&
      (p === '/icon.svg' ||
        (p.startsWith('/desk/') &&
          !p.startsWith('/desk/api/') &&
          !p.startsWith('/desk/made/') &&
          !p.startsWith('/desk/client/'))); // the program's own files, which are nobody's secret
    if (!line && !plain) {
      // One from another page never comes with the right Sec-Fetch-Site; a browser without it still sends no cookie of this kind.
      if (!['same-origin', 'none', undefined].includes(req.headers['sec-fetch-site']) && !p.startsWith('/desk/made/'))
        return say(res, 403, 'Not here', 'That has to come from Hetu itself.');
      if (!same(cookie(req), session))
        return p.startsWith('/desk/')
          ? (res.writeHead(401, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }),
            res.end('{"error":"Open Hetu from the menu bar again."}'))
          : closed(res);
      const key = p.startsWith('/desk/api/')
        ? [
            req.method === 'GET' && p === '/desk/api/ai/watch'
              ? tidy.searchParams.get('home')
              : req.headers['x-hetu-home'],
            keys.page,
          ]
        : p.startsWith('/desk/made/')
          ? [tidy.searchParams.get('key'), keys.frame]
          : null;
      if (key && !same(key[0] || '', key[1]))
        return (
          res.writeHead(401, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }),
          res.end('{"error":"Open Hetu from the menu bar again."}')
        );
      if (store.empty())
        return say(
          res,
          200,
          'No boards on this computer yet',
          'In Hetu, right-click a board and choose to keep it here.',
        );
      if (p !== '/' && !p.startsWith('/desk/')) return say(res, 404, 'Not here', 'That’s only on Hetu’s own server.');
    }
    app.emit('request', req, res);
  });
  // The usual port, so the browser remembers which camera was chosen; another when it's taken.
  const listen = (at) =>
    new Promise((ok, no) => {
      server.once('error', no);
      server.listen(at, '127.0.0.1', () => {
        server.off('error', no);
        ok();
      });
    });
  await listen(port).catch((e) => {
    if (e.code !== 'EADDRINUSE') throw e;
    return listen(0);
  });
  base = `http://127.0.0.1:${server.address().port}`;

  // The client's line: it finds this file, and takes jobs from here too. The token is new each time.
  const lineFile = path.join(folder, 'line.json');
  let lined = '';
  fs.rmSync(lineFile, { force: true }); // one from before that didn't end well
  function line() {
    const o = store.owner();
    if (!o || lined === o.computer) return;
    const token = `hetu_pc_${crypto.randomBytes(32).toString('base64url')}`,
      half = `${lineFile}.${process.pid}`;
    db.prepare('DELETE FROM desk_computers').run();
    db.prepare(
      'INSERT INTO desk_computers (id, email, name, token, may, added_at) VALUES (?, ?, ?, ?, \'["model"]\', ?)',
    ).run(o.computer, o.email, o.name, hash(token), now());
    fs.writeFileSync(half, JSON.stringify({ hetu: base, id: o.computer, name: o.name, token }), { mode: 0o600 });
    fs.renameSync(half, lineFile);
    lined = o.computer;
  }
  line();
  const looking = setInterval(() => {
      if (!fs.existsSync(path.join(folder, 'home.db'))) {
        clearInterval(looking);
        return gone();
      } // boards aren't kept here any more, or this computer was removed
      store.look();
      line();
    }, look),
    ticking = setInterval(() => ai.tick().catch((e) => console.error('chains', e)), tick),
    tidying = setInterval(() => notes?.tidy(), 3600_000);
  notes?.tidy();
  let over = null;
  return {
    base,
    look: store.look,
    state: store.state,
    take: store.take,
    /** An address that opens Hetu once. board: the one to open on, or the last one that was open. */
    ticket(board = '') {
      for (const [k, t] of tickets) if (t.until < now()) tickets.delete(k);
      const t = crypto.randomBytes(24).toString('hex');
      tickets.set(hash(t), { until: now() + TICKET_MS, board });
      return `${base}/open/${t}`;
    },
    close() {
      return (over ??= new Promise((ok) => {
        clearInterval(looking);
        clearInterval(ticking);
        clearInterval(tidying);
        try {
          if (fs.existsSync(path.join(folder, 'home.db'))) store.end();
        } catch (e) {
          console.error('changes', String(e?.message || e));
        }
        fs.rmSync(lineFile, { force: true });
        server.close(() => {
          db.close();
          notes?.close();
          ok();
        });
        server.closeAllConnections();
      }));
    },
  };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  if (!process.argv[2]) {
    console.error('Say which folder the boards are in.');
    process.exit(1);
  }
  const end = async () => {
    await home?.close();
    process.exit(0);
  };
  let home = null;
  home = await start({ folder: path.resolve(process.argv[2]), mine: process.argv.includes('--mine'), gone: end });
  process.on('SIGTERM', end);
  process.on('SIGINT', end);
  const tell = (x) => process.stdout.write(`${JSON.stringify(x)}\n`);
  /** A line from the app: open, or with --mine { n, file }, a board file to bring in. n goes back as it came, so the app knows which it's about. */
  async function hear(line) {
    if (line === 'open') return tell({ open: home.ticket() });
    let ask = null;
    try {
      ask = JSON.parse(line);
    } catch {} // not for this program
    if (!home.take || typeof ask?.file !== 'string') return;
    const r = await home.take(ask.file);
    tell({ n: ask.n, ...(r.error ? { error: r.error } : { open: home.ticket(r.board) }) });
  }
  // It ends when whoever started it does, because its input closes then.
  readline
    .createInterface({ input: process.stdin })
    .on('line', (l) => hear(l.trim()).catch((e) => console.error(String(e?.message || e))))
    .on('close', end);
}
