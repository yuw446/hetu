import { test } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { makeClients } from '../../src/system/clients.js';
import { makeGoogle, codeOf, lock, boundTo, whatIs } from '../../src/cards/google.js';
import { makeShots } from '../../src/cards/shots.js';
import { makeDesk } from '../../src/boards/desk.js';
import { makeAi } from '../../src/agents/ai.js';
import { makePictures } from '../../src/cards/pictures.js';
import { bootAuth } from '../helpers.js';

const E = 'fran@example.com',
  KEY = 'AIza-the-key-itself',
  BASE = 'https://generativelanguage.googleapis.com/v1beta';
const until = async (f, ms = 4000) => {
  const end = Date.now() + ms;
  for (;;) {
    const v = await f();
    if (v) return v;
    if (Date.now() > end) assert.fail('it never happened');
    await new Promise((r) => setTimeout(r, 5));
  }
};
const film = () => {
  const b = crypto.randomBytes(300_000);
  b.write('ftypisom', 4, 'latin1');
  return b;
};
const jpeg = Buffer.concat([
  Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 4, 0, 0, 0xff, 0xc0, 0, 17, 8, 1, 0, 1, 0]),
  Buffer.alloc(300, 1),
]);

/** A computer's two halves. Only the public one leaves it. */
function halves() {
  const k = crypto.generateKeyPairSync('x25519');
  return { priv: k.privateKey, half: k.publicKey.export({ format: 'jwk' }).x };
}
/** What the client does with a locked key, by ../client/CONTRACT.md. Throws when anything it's tied to differs. */
function unlock({ pub, iv, box }, { priv, half }, bound) {
  const b = (s) => Buffer.from(s, 'base64url'),
    shared = crypto.diffieHellman({
      privateKey: priv,
      publicKey: crypto.createPublicKey({ key: { kty: 'OKP', crv: 'X25519', x: pub }, format: 'jwk' }),
    });
  const d = crypto.createDecipheriv(
    'aes-256-gcm',
    Buffer.from(crypto.hkdfSync('sha256', shared, Buffer.concat([b(pub), b(half)]), 'hetu google key v1', 32)),
    b(iv),
  );
  d.setAAD(Buffer.from(boundTo(bound)));
  d.setAuthTag(b(box).subarray(-16));
  return Buffer.concat([d.update(b(box).subarray(0, -16)), d.final()]).toString();
}

/** Hetu's half with as many pretend Macs as wanted. google(request, mac) answers what a Mac was asked to do: { status, text } or { file }. */
function boot(
  t,
  answer = () => ({ status: 200, text: '{}' }),
  { macs = 1, agree = true, opts = {}, db = new DatabaseSync(':memory:') } = {},
) {
  const here = [],
    trail = [],
    clients = makeClients({ db, allowed: (e) => e === E, grace: 40, took: 200, ...opts });
  const google = makeGoogle({
    db,
    clients,
    isOwner: (e) => e === E,
    keyFor: () => KEY,
    trail: { act: (e) => trail.push(e) },
    fetchImpl: async (url) => {
      here.push(String(url));
      return new Response('{}');
    },
  });
  const all = Array.from({ length: macs }, (_, i) => mac(`Mac ${i + 1}`));
  function mac(name) {
    const p = clients.pair({ code: clients.code(E).code, name, abilities: ['model'] }),
      row = clients.from(`Bearer ${p.token}`),
      closed = [],
      sent = [],
      keys = halves();
    const m = {
      id: p.id,
      row,
      keys,
      asked: [],
      stopped: [],
      how: 'well', // Whether Hetu says no: the job is gone, or it asked to begin and isn't named as begun.
      say: (job, ...says) => {
        const r = clients.say(row, { says: says.map((s) => ({ job, n: (m.n[job] = (m.n[job] ?? -1) + 1), ...s })) });
        return r.gone.includes(job) || (says.some((s) => s.begins) && !r.begun?.includes(job));
      },
      n: {},
      offer: (on = true, more = {}) =>
        clients.offer(row, {
          version: '1',
          offers: [{ engine: 'google', id: 'google', name: 'Google', on, key: keys.half, ...more }],
        }),
      off: () => {
        for (const f of closed.splice(0)) f();
      },
    };
    const res = {
      writeHead() {},
      end() {},
      on: (what, f) => {
        if (what === 'close') closed.push(f);
      },
      write: (b) => {
        sent.push(Buffer.from(b));
        const s = Buffer.concat(sent).toString();
        if (!s.endsWith('\n\n')) return;
        sent.length = 0;
        if (s.startsWith('data: ')) {
          const x = JSON.parse(s.slice(6));
          if (x.type === 'job') setTimeout(() => work(x), 0);
          if (x.type === 'stop') m.stopped.push(x.job);
        }
      },
    };
    m.res = res;
    m.on = () => {
      clients.open(row, res, `run-${name}`);
      m.offer();
    };
    async function work({ job, engine, request: r }) {
      if (m.how === 'asleep') return;
      const what = {
        do: r.do,
        ...(r.model ? { model: r.model } : {}),
        ...(r.of ? { of: r.of } : {}),
        ...(r.body ? { body: r.body } : {}),
      };
      if (m.say(job, { took: true })) return;
      if (m.how === 'late') {
        await m.hold;
        if (m.say(job, { begins: true })) return void m.asked.push('told no');
      } else if (m.how === 'refuses')
        return void m.say(job, { error: 'The daily limit on this Mac is reached.', offline: true });
      else if (m.say(job, { begins: true })) return;
      if (m.how === 'too late') return void m.say(job, { error: 'This Mac was asleep.', offline: true });
      m.asked.push({
        job,
        engine,
        what,
        raw: JSON.stringify(r),
        key: unlock(r.key, keys, { computer: m.id, job, what }),
      });
      if (m.how === 'breaks') return void m.say(job, { error: `Post "${BASE}/interactions": EOF` });
      if (m.how === 'goes away') return m.off();
      const a = await answer(what, m);
      m.say(job, { status: a.status ?? 200 });
      if (a.file) {
        for (let at = 0; at < a.file.length; at += 100_000)
          assert.equal(clients.part(row, job, at, a.file.subarray(at, at + 100_000)).status, 200);
        return void m.say(job, {
          done: true,
          size: a.file.length,
          sha: a.sha ?? crypto.createHash('sha256').update(a.file).digest('hex'),
        });
      }
      m.say(job, { text: a.text }, { done: true });
    }
    m.on();
    if (agree) assert.equal(google.agree(E, m.id, codeOf(keys.half)).status, 200);
    t.after(m.off);
    return m;
  }
  const picture = (body = '{"model":"gemini-nano-banana-3"}', o = {}) =>
    google.out(E, 'c1', ['picture'])(`${BASE}/interactions`, {
      method: 'POST',
      headers: { 'x-goog-api-key': KEY },
      body,
      ...o,
    });
  return { db, clients, google, macs: all, mac: all[0], here, trail, picture };
}

test('a fixed example of the lock and of the code, the same as the client’s', () => {
  const ex = JSON.parse(fs.readFileSync(new URL('../../client/google-example.json', import.meta.url), 'utf8'));
  const priv = crypto.createPrivateKey({
      key: { kty: 'OKP', crv: 'X25519', d: ex.private, x: ex.half },
      format: 'jwk',
    }),
    bound = { computer: ex.computer, job: ex.job, what: { do: ex.do, body: ex.body } };
  assert.equal(codeOf(ex.half), ex.code);
  assert.match(ex.code, /^([A-HJ-NP-Z2-9]{4}-){2}[A-HJ-NP-Z2-9]{4}$/);
  assert.equal(boundTo(bound), ex.bound);
  assert.equal(unlock(ex.key, { priv, half: ex.half }, bound), ex.opens);
});

test('the lock opens for one computer, one job and one request, and never twice the same', () => {
  const k = halves(),
    what = { do: 'picture', body: '{"a":1}' },
    to = { computer: 'pc-00000001', job: 'a'.repeat(24), what },
    box = lock(KEY, k.half, to);
  assert.equal(unlock(box, k, to), KEY);
  assert.notDeepEqual(lock(KEY, k.half, to), box);
  assert.ok(!JSON.stringify(box).includes(KEY));
  for (const other of [
    { ...to, computer: 'pc-00000002' },
    { ...to, job: 'b'.repeat(24) },
    { ...to, what: { ...what, do: 'clip' } },
    { ...to, what: { ...what, body: '{"a":2}' } },
    { ...to, what: { do: 'picture' } },
    { ...to, what: { ...what, model: 'x' } },
  ])
    assert.throws(() => unlock(box, k, other));
  assert.throws(() => unlock(box, halves(), to));
});

test('only seven things can be asked, and nothing that isn’t one of them', () => {
  assert.deepEqual(whatIs(`${BASE}/interactions`, 'POST', 'clip'), { do: 'clip' });
  assert.equal(whatIs(`${BASE}/interactions`, 'POST'), null);
  assert.deepEqual(whatIs(`${BASE}/models/gemini-3.8-flash:streamGenerateContent?alt=sse`, 'POST'), {
    do: 'write',
    model: 'gemini-3.8-flash',
  });
  assert.deepEqual(whatIs(`${BASE}/interactions/v1_x-y`, 'GET'), { do: 'look', of: 'v1_x-y' });
  assert.deepEqual(whatIs(`${BASE}/interactions/v1_x/cancel`, 'POST'), { do: 'cancel', of: 'v1_x' });
  assert.deepEqual(whatIs(`${BASE}/models?pageSize=200`, 'GET'), { do: 'models' });
  for (const [u, m] of [
    ['https://example.com/v1beta/models?pageSize=200', 'GET'],
    ['http://generativelanguage.googleapis.com/v1beta/models?pageSize=200', 'GET'],
    ['https://generativelanguage.googleapis.com.evil.com/v1beta/interactions', 'POST'],
    [`${BASE}/interactions/..`, 'GET'],
    [`${BASE}/interactions/a%2F..%2Fb`, 'GET'],
    [`${BASE}/files/x`, 'GET'],
    [`${BASE}/files`, 'POST'],
    [`${BASE}/interactions/x`, 'DELETE'],
    [`${BASE}/models/a..b:streamGenerateContent?alt=sse`, 'POST'],
    [`${BASE}/models/a:generateContent`, 'POST'],
    [`${BASE}/cachedContents`, 'POST'],
  ])
    assert.equal(whatIs(u, m, 'picture'), null, u);
});

test('a card’s request goes to the computer, with the key locked, and the answer comes back as Google gave it', async (t) => {
  const g = boot(t, () => ({ status: 400, text: '{"error":{"message":"不行"}}' })),
    r = await g.picture();
  assert.equal(r.status, 400);
  assert.equal((await r.json()).error.message, '不行');
  const [a] = g.mac.asked;
  assert.deepEqual(
    [a.key, a.what, a.engine],
    [KEY, { do: 'picture', body: '{"model":"gemini-nano-banana-3"}' }, 'google'],
  );
  assert.ok(!a.raw.includes(KEY) && !a.raw.includes('http'));
  assert.deepEqual(g.here, [], 'nothing went from this server');
  assert.deepEqual(g.trail, [{ do: 'google-by-computer', who: E, computer: g.mac.id, what: 'picture', card: 'c1' }]);
  assert.ok(!JSON.stringify([g.trail, g.google.state(E), g.clients.computers(E), g.clients.present(E)]).includes(KEY));
  for (const table of g.db.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all())
    assert.ok(!JSON.stringify(g.db.prepare(`SELECT * FROM ${table.name}`).all()).includes(KEY));
});

test('a request in pieces arrives byte for byte, also with a letter cut in two', async (t) => {
  const g = boot(t),
    body = JSON.stringify({ model: 'm', input: 'A “red” cup \\ 红杯 \u007f\u2028 ☕️\n' }),
    bytes = Buffer.from(body);
  await (
    await g.picture(
      (async function* () {
        for (const b of bytes) yield Buffer.from([b]);
      })(),
    )
  ).text();
  assert.equal(g.mac.asked[0].what.body, body);
  assert.equal(g.mac.asked[0].key, KEY);
});

test('a card gets only its own few things, and only an owner’s cards go this way', async (t) => {
  const g = boot(t),
    h = { 'x-goog-api-key': KEY },
    card = g.google.out(E, 'c1', ['picture']);
  for (const [u, o] of [
    ['/models?pageSize=200', {}],
    ['/interactions/v1_x', {}],
    ['/models/gemini-3.8-flash:streamGenerateContent?alt=sse', { method: 'POST', body: '{}' }],
    ['/files/x', {}],
  ])
    await assert.rejects(card(BASE + u, { headers: h, ...o }), { offline: true });
  await assert.rejects(card('https://example.com/', { headers: h }), { offline: true });
  await assert.rejects(
    card(`${BASE}/interactions`, { method: 'POST', body: '{}' }),
    { offline: true },
    'without a key',
  );
  assert.equal(g.google.out('friend@example.com', 'c1', ['picture']), null);
  assert.equal(g.mac.asked.length, 0);
  // What else asks computers for things can't be turned to this: a card's model, the try in Settings, an agent's tools, a file and what's held open.
  const id = `${g.mac.id}/google`;
  assert.deepEqual([g.clients.list(E), g.clients.list(E, 'google').length, g.clients.tools(E)], [[], 1, []]);
  await assert.rejects(g.clients.ask(E, id, { messages: [] }));
  assert.equal((await g.clients.tryOut(E, id)).status, 409);
  await assert.rejects(g.clients.use(E, id, {}));
  await assert.rejects(g.clients.hand(E, id, 'a'.repeat(24), {}));
  await assert.rejects(g.clients.live(E, id, {}));
  await assert.rejects(
    g.clients.ask(E, id, { system: '', messages: [], maxTokens: 5 }, { engine: 'google' }),
    /not something to ask/,
  );
  assert.equal(g.mac.asked.length, 0);
  await assert.rejects(
    g.clients.google('friend@example.com', g.mac.id, () => ({})),
    /isn’t paired/,
  );
});

test('a computer gets nothing before a yes for the very half it offers', async (t) => {
  const g = boot(t, undefined, { agree: false }),
    code = codeOf(g.mac.keys.half);
  assert.equal(g.google.out(E, 'c1', ['picture']), null, 'from this server until then');
  assert.deepEqual(g.google.saysOf(g.mac.row), { google: 'asks' });
  assert.equal(g.google.setFrom(E, 'computers').status, 409);
  assert.equal(g.google.agree(E, g.mac.id, 'AAAA-AAAA-AAAA').status, 409);
  assert.equal(g.google.agree('friend@example.com', g.mac.id, code).status, 404);
  assert.equal(g.google.agree(E, g.mac.id, code).status, 200);
  assert.equal(g.google.state(E).from, 'computers');
  assert.deepEqual(g.google.saysOf(g.mac.row), { google: 'agreed' });
  await (await g.picture()).text();
  assert.equal(g.mac.asked.length, 1);
  g.mac.offer(true, { key: halves().half }); // someone with a stolen token
  assert.match(g.google.missing(E), /still needs your yes/);
  await assert.rejects(g.picture(), { offline: true });
  assert.equal(g.google.state(E).computers[0].changed, true);
  assert.equal(g.mac.asked.length, 1);
  g.mac.offer();
  assert.equal(g.google.missing(E), '');
  g.google.refuse(E, g.mac.id);
  assert.match(g.google.missing(E), /yes/);
  assert.equal(g.google.setFrom(E, 'server').status, 200);
  assert.equal(g.google.out(E, 'c1', ['picture']), null);
  for (const key of ['short', `${'A'.repeat(42)}=`, null, 5]) {
    g.mac.offer(true, { key });
    assert.deepEqual(g.google.state(E).computers, []);
  }
});

test('with none on, nothing is asked and nothing goes from the server instead', async (t) => {
  const g = boot(t);
  g.mac.offer(false);
  assert.match(g.google.missing(E), /none of them is on\. Open the Hetu app/);
  await assert.rejects(g.picture(), { offline: true, byComputer: true });
  assert.deepEqual([g.mac.asked, g.here], [[], []]);
});

test('another computer may try until one begins, and never after that', async (t) => {
  for (const how of ['asleep', 'refuses', 'too late']) {
    const g = boot(t, undefined, { macs: 2 });
    g.macs[1].how = how;
    g.macs[0].offer(false);
    await assert.rejects(g.picture(), { offline: true }, how);
    assert.equal(g.macs[1].asked.length, 0);
    g.macs[1].on();
    g.macs[0].offer();
    g.google.refuse(E, g.macs[0].id);
    g.google.agree(E, g.macs[0].id, codeOf(g.macs[0].keys.half));
    assert.equal((await g.picture()).status, 200, how);
    assert.equal(g.macs[0].asked.length, 1);
  }
  for (const how of ['breaks', 'goes away']) {
    const g = boot(t, undefined, { macs: 2 });
    for (const m of g.macs) m.how = how;
    await assert.rejects(g.picture(), (e) => e.byComputer && !e.offline && !e.message.includes(KEY), how);
    assert.equal(g.macs[0].asked.length + g.macs[1].asked.length, 1, 'asked once in all');
  }
});

test('a computer that begins after Hetu gave up, or that Hetu forgot, is told no', async (t) => {
  let go;
  const g = boot(t);
  g.mac.how = 'late';
  g.mac.hold = new Promise((r) => {
    go = r;
  });
  const stop = new AbortController(),
    p = g.picture(undefined, { signal: stop.signal });
  await new Promise((r) => setTimeout(r, 30));
  stop.abort();
  await assert.rejects(p);
  go();
  await until(() => g.mac.asked.length);
  assert.deepEqual(g.mac.asked, ['told no']);
  assert.equal(g.mac.stopped.length, 1);
  assert.deepEqual(
    g.clients.say(g.mac.row, { says: [{ job: 'f'.repeat(24), n: 1, begins: true }] }).gone,
    ['f'.repeat(24)],
    'after a restart',
  );
});

test('begins counts from the computer that has the job, a repeated one gets the same answer, and a gap is a no', async (t) => {
  const g = boot(t, undefined, { macs: 2 });
  for (const m of g.macs) ((m.how = 'late'), (m.hold = new Promise(() => {})));
  const p = g.picture();
  p.catch(() => {});
  const has = await until(() => g.macs.find((m) => Object.keys(m.n).length)),
    other = g.macs.find((m) => m !== has),
    [job] = Object.keys(has.n);
  const says = (m, n, s) => {
    const { gone, begun = [] } = g.clients.say(m.row, { says: [{ job, n, ...s }] });
    return [gone.includes(job), begun.includes(job)];
  };
  assert.deepEqual(says(other, 1, { begins: true }), [true, false]);
  assert.deepEqual(says(has, 1, { begins: true }), [false, true]);
  assert.deepEqual(says(has, 1, { begins: true }), [false, true], 'its answer got lost');
  assert.deepEqual(says(has, 5, { status: 200 }), [true, false]);
  await assert.rejects(p, { offline: false });
  assert.deepEqual(says(has, 1, { begins: true }), [true, false]);
});

test('whatever Hetu passes over is never a yes, and then Google wasn’t asked', async (t) => {
  for (const n of [undefined, '1', 0, 7, null]) {
    const g = boot(t);
    g.mac.how = 'late';
    g.mac.hold = new Promise(() => {});
    const p = g.picture();
    p.catch(() => {});
    const job = await until(() => Object.keys(g.mac.n)[0]);
    const r = g.clients.say(g.mac.row, { says: [{ job, n, begins: true }] });
    assert.deepEqual([r.gone, r.begun], [[job], undefined], String(n));
    await assert.rejects(p, { offline: true });
  }
  const g = boot(t);
  g.mac.how = 'late';
  g.mac.hold = new Promise(() => {});
  const p = g.picture();
  p.catch(() => {});
  const job = await until(() => Object.keys(g.mac.n)[0]);
  const r = g.clients.say(g.mac.row, {
    says: [...Array.from({ length: 200 }, () => ({ job: 'f'.repeat(24), n: 0 })), { job, n: 1, begins: true }],
  });
  assert.equal(r.begun, undefined, 'past the first 200');
});

test('large requests go one at a time, whichever cards they’re for, and none is read before its turn', async (t) => {
  const g = boot(t);
  g.mac.how = 'late';
  g.mac.hold = new Promise(() => {});
  let read = 0;
  const big = () =>
      (async function* () {
        read++;
        yield Buffer.from(`{"x":"${'a'.repeat(400_000)}"}`);
      })(),
    jobs = () => Object.keys(g.mac.n),
    clip = (o) =>
      g.google.out(E, 'v', ['clip'])(`${BASE}/interactions`, {
        method: 'POST',
        headers: { 'x-goog-api-key': KEY },
        body: big(),
        ...o,
      });
  const stop = new AbortController(),
    all = [g.picture(big()), clip(), clip({ signal: stop.signal }), g.picture(big())];
  for (const p of all) p.catch(() => {});
  await until(() => jobs().length === 1);
  await new Promise((r) => setTimeout(r, 40));
  assert.deepEqual([jobs().length, read], [1, 1]);
  assert.equal(
    await Promise.race([
      g.picture().then(
        () => 'x',
        () => 'x',
      ),
      until(() => jobs().length === 2),
    ]),
    true,
    'a small one needn’t wait',
  );
  stop.abort();
  await assert.rejects(all[2], { offline: true });
  g.mac.say(jobs()[0], { begins: true });
  await until(() => jobs().length === 3);
  assert.equal(read, 2);
  g.mac.say(jobs()[2], { error: 'No.', offline: true });
  await assert.rejects(all[1]);
  await until(() => jobs().length === 4);
  assert.equal(read, 3, 'the one that was stopped was never read');
});

test('nothing more is handed to a computer that hasn’t fetched what came before', async (t) => {
  const g = boot(t);
  g.mac.res.writableLength = 2_000_000;
  await assert.rejects(g.picture(), { offline: true, message: /still fetching/ });
  assert.equal(g.mac.asked.length, 0);
});

test('an answer that isn’t one ends it: no status, a redirect, or too much', async (t) => {
  const g = boot(t, undefined);
  g.mac.how = 'late';
  g.mac.hold = new Promise(() => {});
  for (const bad of [
    [{ text: 'x' }],
    [{ done: true }],
    [{ status: 302 }],
    [{ status: 99 }],
    [{ status: '200' }],
    [{ status: 200 }, { status: 200 }],
  ]) {
    const n = Object.keys(g.mac.n).length,
      p = g.picture();
    p.catch(() => {});
    const job = await until(() => Object.keys(g.mac.n)[n]);
    g.mac.say(job, { begins: true });
    assert.equal(g.mac.say(job, ...bad), true, JSON.stringify(bad));
    await p.then(
      (r) => assert.rejects(r.text()),
      () => {},
    );
  }
  const early = Object.keys(g.mac.n).length,
    p = g.picture();
  p.catch(() => {});
  const job = await until(() => Object.keys(g.mac.n)[early]);
  assert.equal(g.mac.say(job, { status: 200 }), true, 'before it began');
  await assert.rejects(p);
  await assert.rejects(boot(t).picture('x'.repeat(14_000_001)), { offline: true });
});

/** Video cards on a pretend desk, asked through the pretend Mac. */
function shotsOn(t, g) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'google-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const desk = makeDesk({ db: g.db }),
    [b] = desk.list(E);
  desk.put(E, 'desk', {
    name: 'Desk',
    version: b.version,
    layout: { panes: [{ id: 'a', app: 'shot', x: 0, y: 0, w: 480, h: 400 }], cables: [] },
  });
  const shots = makeShots({
    db: g.db,
    dir,
    desk,
    google: g.google,
    every: 1,
    patience: 300,
    keyFor: () => KEY,
    fetchImpl: async () => {
      throw new Error('from the server');
    },
  });
  shots.save(E, 'a', { ask: 'A hand turns a dial' });
  return { shots, dir, last: () => shots.state(E, 'a').runs[0] };
}
const made = {
  id: 'v1_job',
  status: 'completed',
  steps: [
    {
      type: 'model_output',
      content: [{ type: 'video', mime_type: 'video/mp4', uri: `${BASE}/files/abc123:download?alt=media` }],
    },
  ],
  usage: { total_input_tokens: 1000, total_output_tokens: 35000 },
};

test('a clip is made, watched and fetched through the computer, and arrives whole', async (t) => {
  const clip = film();
  let looks = 0,
    files = 0;
  const g = boot(t, (w) =>
      w.do === 'clip'
        ? { text: '{"id":"v1_job","status":"in_progress"}' }
        : w.do === 'look'
          ? { text: JSON.stringify(++looks < 3 ? { id: 'v1_job', status: 'in_progress' } : made) }
          : ++files < 2
            ? { text: '{"state":"PROCESSING"}' }
            : { file: clip },
    ),
    s = shotsOn(t, g);
  assert.equal(s.shots.make(E, 'a').status, 200);
  await s.shots.quiet();
  assert.equal(s.last().state, 'done', s.last().problem);
  assert.deepEqual(fs.readFileSync(s.shots.file(E, s.last().id).path), clip);
  assert.equal(fs.readdirSync(s.dir).length, 1);
  assert.deepEqual(
    g.mac.asked.map((x) => x.what.do),
    ['clip', 'look', 'look', 'look', 'file', 'file'],
  );
  assert.equal(g.mac.asked[0].key, KEY);
  assert.equal(g.mac.asked[5].what.of, 'abc123');
  assert.equal(g.trail.length, 1, 'only what costs is written down');
});

test('a clip that didn’t arrive whole, or isn’t one, isn’t shown and isn’t paid for again', async (t) => {
  for (const file of [{ file: film(), sha: 'x' }, { file: Buffer.alloc(5000, 1) }]) {
    const g = boot(t, (w) => (w.do === 'clip' ? { text: JSON.stringify(made) } : file)),
      s = shotsOn(t, g);
    s.shots.make(E, 'a');
    await s.shots.quiet();
    assert.deepEqual(
      [s.last().state, s.last().again, g.mac.asked.filter((x) => x.what.do === 'clip').length],
      ['unsure', true, 1],
    );
    assert.deepEqual(fs.readdirSync(s.dir), []);
  }
});

test('a Video card says when no computer is on, and what a broken line may have cost', async (t) => {
  const g = boot(t),
    s = shotsOn(t, g);
  g.mac.offer(false);
  const r = s.shots.make(E, 'a');
  assert.equal(r.status, 409);
  assert.match(r.error, /none of them is on/);
  assert.equal(s.shots.state(E, 'a').runs.length, 0);
  g.mac.on();
  g.mac.how = 'refuses';
  s.shots.make(E, 'a');
  await s.shots.quiet();
  assert.equal(s.last().state, 'failed');
  assert.match(s.last().problem, /daily limit on this Mac is reached\. Nothing was spent/);
  assert.equal(s.shots.state(E, 'a').spent, 0);
  g.mac.how = 'breaks';
  s.shots.make(E, 'a');
  await s.shots.quiet();
  assert.equal(s.last().state, 'unsure');
  assert.match(s.last().problem, /may have cost/);
  assert.ok(s.shots.state(E, 'a').spent > 0);
  assert.equal(g.mac.asked.length, 1);
});

test('a part counts only for the computer that has the job, in order, and once', async (t) => {
  const g = boot(t, undefined, { macs: 2 }),
    to = path.join(os.tmpdir(), `google-${crypto.randomBytes(6).toString('hex')}`);
  g.macs[1].offer(false);
  const [m, other] = g.macs;
  m.how = 'late';
  m.hold = new Promise(() => {});
  const p = g.google.file(E, 'a', KEY, 'abc123', to),
    job = await until(() => Object.keys(m.n)[0]),
    part = (at, b, who = m) => g.clients.part(who.row, job, at, Buffer.from(b)).status;
  assert.equal(part(0, 'abc'), 409, 'before it began');
  m.say(job, { begins: true }, { status: 200 });
  assert.deepEqual([g.clients.asking(other.row, job), part(0, 'abc', other), part(3, 'x')], [false, 404, 409]);
  assert.deepEqual([part(0, 'abc'), part(0, 'abc'), part(2, 'cd'), part(3, 'def')], [200, 200, 409, 200]);
  m.say(job, { done: true, size: 6, sha: crypto.createHash('sha256').update('abcdef').digest('hex') });
  assert.deepEqual(await p, { size: 6 });
  assert.equal(fs.readFileSync(to, 'utf8'), 'abcdef');
  fs.rmSync(to);
  assert.equal(part(6, 'g'), 404);
});

test('a Picture card and a Gemini card use it, and neither asks twice by itself', async (t) => {
  const words =
    'data: {"candidates":[{"content":{"parts":[{"text":"Hello"}]},"finishReason":"STOP"}],"usageMetadata":{"promptTokenCount":3,"candidatesTokenCount":1}}\n\n';
  const g = boot(t, (w) =>
    w.do === 'write'
      ? { text: words }
      : {
          text: JSON.stringify({
            status: 'completed',
            steps: [{ type: 'model_output', content: [{ type: 'image', data: jpeg.toString('base64') }] }],
            usage: { total_input_tokens: 10, total_output_tokens: 1120 },
          }),
        },
  );
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'google-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const desk = makeDesk({ db: g.db }),
    [b] = desk.list(E);
  desk.put(E, 'desk', {
    name: 'Desk',
    version: b.version,
    layout: {
      panes: [
        { id: 'w', app: 'ai', who: 'gemini', x: 0, y: 0, w: 400, h: 400 },
        { id: 'p', app: 'paint', who: 'gemini', x: 500, y: 0, w: 400, h: 400 },
      ],
      cables: [],
    },
  });
  const ai = makeAi({
    db: g.db,
    desk,
    keyFor: () => KEY,
    isOwner: (e) => e === E,
    google: g.google,
    clients: g.clients,
    pictures: makePictures({ db: g.db, dir }),
    fetchImpl: async () => {
      throw new Error('from the server');
    },
  });
  const cardNow = (id) => ai.state(E, 'desk').cards.find((c) => c.card === id);
  const go = async (id) => {
    ai.save(E, id, { ask: 'A red cup' });
    assert.equal(ai.run(E, 'desk', id).status, 200);
    await until(() => cardNow(id).state === 'idle');
    return cardNow(id);
  };
  assert.equal((await go('w')).answer, 'Hello');
  assert.deepEqual(
    g.mac.asked.map((x) => [x.what.do, x.what.model]),
    [['write', 'gemini-3.8-flash']],
  );
  assert.ok((await go('p')).answer);
  assert.equal(g.mac.asked[1].what.do, 'picture');
  g.mac.how = 'breaks';
  assert.match((await go('w')).problem, /may have cost something/);
  assert.match((await go('p')).problem, /may have cost something/);
  assert.equal(g.mac.asked.length, 4, 'once each');
  g.mac.offer(false);
  assert.match((await go('p')).problem, /none of them is on\. Open the Hetu app on your Mac/);
  assert.equal(g.mac.asked.length, 4);
});

test('through the server: their page only, and a fresh check for each computer’s yes', async (t) => {
  const g = boot(t, undefined, { agree: false }),
    code = codeOf(g.mac.keys.half),
    at = `/desk/api/computers/${g.mac.id}/google`;
  const w = await bootAuth(t, {
    clients: g.clients,
    farGoogle: g.google,
    env: { SIGNIN_EMAILS: `${E},friend@example.com`, OWNER_EMAILS: E },
  });
  await w.call('/login?rd=/');
  const put = (p, body, method = 'PUT', origin = w.base) => w.call(p, { method, body, headers: { origin } }),
    seen = async () => (await w.call('/desk/api/computers/google')).json();
  assert.deepEqual(await seen(), {
    from: 'server',
    computers: [{ id: g.mac.id, name: 'Mac 1', on: true, code, agreed: false }],
  });
  assert.equal((await put(at, { code }, 'PUT', 'https://erb.home.test')).status, 403);
  const no = await put(at, { code });
  assert.equal(no.status, 428);
  assert.deepEqual([(await no.json()).check.step, (await seen()).computers[0].agreed], ['google', false]);
  await w.call('/login?check=google&of=pc-00000000&rd=/');
  assert.equal((await put(at, { code })).status, 428, 'a check for another computer');
  await w.call(`/login?check=google&of=${g.mac.id}&rd=/`);
  assert.equal((await put(at, { code })).status, 200);
  assert.deepEqual([(await seen()).from, (await seen()).computers[0].agreed], ['computers', true]);
  assert.deepEqual(await (await put('/desk/api/computers/google/check', {}, 'POST')).json(), { answers: true });
  assert.equal(g.here.length, 1);
  // What a computer may do with its token: say what it offers, and nothing about the yes.
  assert.equal(
    (await fetch(`${w.base}${at}`, { method: 'PUT', headers: { authorization: 'Bearer hetu_pc_x' }, body: '{}' }))
      .status >= 400,
    true,
  );
  assert.equal((await put('/desk/api/computers/google', { from: 'server' })).status, 200);
  assert.equal((await seen()).from, 'server');
  assert.equal((await put(at, undefined, 'DELETE')).status, 200);
  assert.equal((await seen()).computers[0].agreed, false);
  const guest = await bootAuth(t, {
    clients: g.clients,
    farGoogle: g.google,
    dev: 'friend@example.com',
    env: { SIGNIN_EMAILS: `${E},friend@example.com`, OWNER_EMAILS: E },
  });
  await guest.call('/login?rd=/');
  assert.equal((await guest.call('/desk/api/computers/google')).status, 404);
});
