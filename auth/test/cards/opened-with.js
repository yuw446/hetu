// For opened.test.js and rendered.test.js: a paired computer that does as a test says, and the real pieces service's notes and files behind Hetu.
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Readable } from 'node:stream';
import { DatabaseSync } from 'node:sqlite';
import { makeClients } from '../../src/system/clients.js';
import { makeOpened, PART, PROGRAMS } from '../../src/cards/opened.js';
import { openStore, joinNote, splitNote } from '../../../pieces/src/store.js';
import { openFiles, limitsFrom } from '../../../pieces/src/files.js';

export const E = 'fran@example.com',
  sha = (b) => crypto.createHash('sha256').update(b).digest('hex');
export const blend = (text, size = 300) => Buffer.concat([Buffer.from(`BLENDER-v402 ${text} `), Buffer.alloc(size, 1)]);
export const until = async (f, ms = 4000) => {
  const end = Date.now() + ms;
  for (;;) {
    const v = await f();
    if (v) return v;
    if (Date.now() > end) assert.fail('it never happened');
    await new Promise((r) => setTimeout(r, 5));
  }
};

/** The part of pieces/src/server.js that opened.js calls, over the real store and files. */
export function notes(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'opened-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const store = openStore(':memory:'),
    files = openFiles({ db: store.db, dir, room: () => 1e12, limits: limitsFrom() }),
    calls = [],
    froms = [];
  const add = async (name, bytes) => {
    const u = files.begin(E, { name, size: bytes.length });
    let r;
    for (let at = 0; at < bytes.length; at += PART) {
      const c = bytes.subarray(at, at + PART);
      r = await files.part(E, u.id, at, c.length, Readable.from([c]));
    }
    return r.file;
  };
  const note = (p) => ({ ...p, body: splitNote(p.content).body });
  const answer = (status, x) =>
    new Response(JSON.stringify(x), { status, headers: { 'content-type': 'application/json' } });
  const seen = { before: null, down: false };
  async function fetchImpl(url, o = {}) {
    const u = new URL(url),
      p = u.pathname.replace('/desk/', ''),
      m = /^notes\/(\w+)$/.exec(p);
    calls.push(`${o.method || 'GET'} ${p}`);
    if (seen.down) throw new Error('down');
    await seen.before?.(o.method || 'GET', p);
    try {
      if (m && o.method !== 'PUT') return answer(200, { note: note(store.get(E, m[1], { binned: true })) });
      if (m) {
        const b = JSON.parse(o.body),
          cur = store.get(E, m[1]);
        froms.push(b.from?.run);
        if (cur.version !== b.version) return answer(409, {});
        return answer(200, {
          note: note(
            store.saveNote(E, m[1], {
              text: joinNote(b.title, b.body),
              ...(b.from ? { run: b.from.run, note: `saved in ${b.from.program}` } : {}),
            }),
          ),
        });
      }
      if (p === 'notes') {
        const b = JSON.parse(o.body);
        return answer(201, { note: note(store.createNote(E, { text: joinNote(b.title, b.body) })) });
      }
      if (p === 'files') return answer(201, files.begin(E, JSON.parse(o.body)));
      if (p.startsWith('files/uploads/'))
        return answer(
          200,
          await files.part(
            E,
            p.split('/')[2],
            Number(u.searchParams.get('at')),
            Number(o.headers['x-part-size']),
            Readable.from([o.body]),
          ),
        );
      const f = files.open(E, p.split('/')[1]),
        b = fs.readFileSync(f.path);
      return new Response(o.headers.range ? b.subarray(0, 1) : b, {
        status: o.headers.range ? 206 : 200,
        headers: {
          etag: `"${sha(b).slice(0, 32)}"`,
          'content-length': String(o.headers.range ? 1 : b.length),
          'content-range': `bytes 0-0/${b.length}`,
        },
      });
    } catch (e) {
      return answer(e.status || (e.constructor.name === 'NotFound' ? 404 : 500), { error: e.message });
    }
  }
  const card = async (name, bytes) => {
    const f = await add(name, bytes);
    return store.createNote(E, { text: joinNote(name, `[${name}](${f.url})`) });
  };
  const now = (id) => {
    const href = /\((\/desk\/files\/([0-9a-f]{16})[^)]*)\)/.exec(store.get(E, id).content);
    return fs.readFileSync(files.open(E, href[2]).path);
  };
  return { store, files, fetchImpl, card, now, calls, froms, seen };
}
export const OFFERS = Object.entries(PROGRAMS).map(([id, p]) => ({ engine: 'open', id, name: p.name }));
export function setUp(t, { abilities = ['model', 'open'], offers = OFFERS, closed } = {}) {
  const n = notes(t),
    db = new DatabaseSync(':memory:'),
    clock = { at: 1_700_000_000_000 },
    c = makeClients({ db }),
    log = [];
  const trail = {
    act: (e) => {
      if (trail.full) throw new Error('unwritten');
      log.push(e);
    },
    tell: (e) => {
      log.push(e);
    },
  };
  const make = () =>
      makeOpened({
        db,
        clients: c,
        pieces: { url: 'http://pieces', token: 'x' },
        fetchImpl: n.fetchImpl,
        trail,
        closed,
        now: () => clock.at,
      }),
    o = make();
  const { token, id } = c.pair({ code: c.code(E).code, name: 'Mac', abilities }),
    row = c.from(`Bearer ${token}`),
    down = [];
  c.open(
    row,
    {
      writableLength: 0,
      writeHead() {},
      on() {},
      end() {},
      write: (s) => {
        if (s.startsWith('data: ')) down.push(JSON.parse(s.slice(6)));
      },
    },
    'a',
  );
  c.offer(row, { offers });
  let said = new Map();
  const say = (job, what) => {
    const k = said.get(job) ?? 0;
    said.set(job, k + 1);
    return c.say(row, { says: [{ job, n: k, ...what }] });
  };
  /** Press "Open in", and say yes there. */
  const go = async (note, program = 'blender') => {
    const r = await o.start(E, { note, to: `${id}/${program}` });
    assert.equal(r.status, 200, r.error);
    say(r.now.job, { took: true });
    say(r.now.job, { done: true });
    await until(() => o.of(E, note).now.state !== 'asking');
    return r.now.job;
  };
  const send = async (job, b, as = sha(b)) => {
    let r;
    for (let at = 0; at < b.length; at += PART) {
      r = await o.take(row, job, { at, size: b.length, sha: as }, b.subarray(at, at + PART));
      if (r.status !== 200) break;
    }
    return r;
  };
  return { ...n, c, o, make, id, row, down, say, go, send, log, clock, trail, db };
}
export const job = (s) => s.down.filter((d) => d.type === 'job').at(-1);
