import { test } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { EventEmitter } from 'node:events';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { Writable } from 'node:stream';
import { DatabaseSync } from 'node:sqlite';
import { makeClients } from '../../src/system/clients.js';
import {
  clientFile,
  clientUpdate,
  clientVersion,
  updateFor,
  versionFor,
  CLIENT_FILES,
  UPDATES,
} from '../../src/system/client-files.js';
import { signUpdate, publicKeys, UPDATES as SIGNED } from '../../client-files/sign.js';
import { bootAuth } from '../helpers.js';
import { stay, pairWith, hetuAddress } from '../../client/hetu.js';
import { cleaned, idFor, modelsAt, offers, run } from '../../client/engines/model.js';
import { settingsFile, load, save, plain } from '../../client/settings.js';
import { sources, words } from '../../client-files/sources.js';
import { SYSTEMS, systemOf } from '../../desk/settings/computers.js';

const E = 'fran@example.com',
  ASK = { system: 'Be brief.', messages: [{ role: 'user', content: 'Hi' }], maxTokens: 50 };
const until = async (f, ms = 4000) => {
  const end = Date.now() + ms;
  for (;;) {
    const v = await f();
    if (v) return v;
    if (Date.now() > end) assert.fail('it never happened');
    await new Promise((r) => setTimeout(r, 10));
  }
};

/** A program that runs models, like Ollama: answers with pieces, and keeps what it was asked. */
async function ollama(t, { pieces = ['Hel', 'lo', ' 你好'], finish = 'stop', hold = null, status = 200 } = {}) {
  const asked = [],
    gone = [];
  const s = http.createServer(async (req, res) => {
    let body = '';
    for await (const c of req) body += c;
    const send = (d) => {
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify(d));
    };
    if (req.url === '/v1/models') return send({ data: [{ id: 'small:1b' }, { id: 'embed' }, { id: 'big:cloud' }] });
    if (req.url === '/api/tags') return send({ models: [{ name: 'small:1b' }] });
    if (req.url === '/api/show')
      return send({ capabilities: JSON.parse(body).model === 'embed' ? ['embedding'] : ['completion', 'vision'] });
    if (req.url !== '/v1/chat/completions') {
      res.writeHead(404);
      return res.end('{}');
    }
    asked.push(JSON.parse(body));
    if (status !== 200) {
      res.writeHead(status, { 'content-type': 'application/json' });
      return res.end('{"error":{"message":"no such model"}}');
    }
    res.writeHead(200, { 'content-type': 'text/event-stream' });
    res.on('close', () => {
      if (!res.writableEnded) gone.push(1);
    });
    const d = (x) => res.write(`data: ${JSON.stringify(x)}\n\n`);
    for (const p of pieces) {
      d({ choices: [{ delta: { content: p } }] });
      if (hold) await hold;
    }
    d({ choices: [{ delta: {}, finish_reason: finish }] });
    d({ choices: [], usage: { prompt_tokens: 7, completion_tokens: 3 } });
    res.end('data: [DONE]\n\n');
  });
  await new Promise((r) => s.listen(0, '127.0.0.1', r));
  t.after(() => {
    s.closeAllConnections();
    s.close();
  });
  return { url: `http://127.0.0.1:${s.address().port}`, asked, gone, server: s };
}
/** Hetu with a computer paired to it, and the client on it. */
async function boot(t, { model, opts = {}, owner = E } = {}) {
  const box = {},
    allowed = { yes: true };
  const clients = {
    ...Object.fromEntries(
      ['code', 'pair', 'from', 'open', 'offer', 'say', 'ask', 'list', 'computers', 'remove', 'tryOut'].map((k) => [
        k,
        (...a) => box.c[k](...a),
      ]),
    ),
  };
  const site = await bootAuth(t, {
    clients,
    env: { SIGNIN_EMAILS: 'fran@example.com,friend@example.com', OWNER_EMAILS: E },
    dev: owner,
  });
  box.c = makeClients({ db: site.db, allowed: (e) => allowed.yes && e === E, grace: 60, ...opts });
  const settings = {
    hetu: site.base,
    token: '',
    places: [],
    shared: model ? [{ id: 'small:1b', place: model.url, model: 'small:1b' }] : [],
  };
  const log = [];
  const start = (more = {}) => {
    const stop = new AbortController();
    const over = stay({
      settings: () => settings,
      version: '0.1.0',
      signal: stop.signal,
      log: (l) => log.push(l),
      gather: 5,
      look: 20,
      back: 10,
      ...more,
    });
    t.after(() => stop.abort());
    return { stop, over };
  };
  const pair = async () => {
    const r = await pairWith(site.base, {
      code: box.c.code(E).code,
      name: 'Fran’s Mac',
      system: 'macOS',
      version: '0.1.0',
      abilities: ['model', 'shell'],
    });
    Object.assign(settings, { token: r.token, id: r.id });
    return r;
  };
  return { site, c: box.c, settings, log, start, pair, allowed };
}
const ready = (b) => until(() => b.c.list(E).find((m) => m.on));

test('a computer pairs with a code, once, and a wrong or old code gets nothing', () => {
  const clock = { at: 1e12 },
    c = makeClients({ db: new DatabaseSync(':memory:'), now: () => clock.at });
  const { code } = c.code(E);
  assert.match(code, /^[A-HJ-NP-Z2-9]{4}-[A-HJ-NP-Z2-9]{4}$/);
  assert.equal(c.pair({ code: 'AAAA-AAAA' }).status, 403);
  const r = c.pair({ code: code.toLowerCase().replace('-', ' '), name: 'Mac\n\u202e' });
  assert.equal(r.status, 200);
  assert.equal(r.name, 'Mac');
  assert.equal(c.pair({ code }).status, 403, 'only once');
  assert.equal(c.from(`Bearer ${r.token}`).email, E);
  assert.equal(c.from(`Bearer ${r.token.slice(0, -1)}`), null);
  assert.equal(c.from(undefined), null);
  const old = c.code(E).code;
  clock.at += 11 * 60_000;
  assert.equal(c.pair({ code: old }).status, 403);
  const first = c.code(E).code;
  c.code(E);
  assert.equal(c.pair({ code: first }).status, 403, 'a new code takes its place');
  for (let i = 0; i < 600; i++) c.pair({ code: 'x' });
  assert.equal(c.pair({ code: c.code(E).code, abilities: ['model'] }).status, 429, 'nobody gets to guess for long');
});
test('a Windows computer is offered no newer version while its app isn’t among the downloads', () => {
  const c = makeClients({ db: new DatabaseSync(':memory:') });
  const says = (system) => {
    const { token, id } = c.pair({
        code: c.code(E).code,
        name: system,
        system,
        version: '0.1.0',
        abilities: ['model'],
      }),
      heard = [];
    c.open(c.from(`Bearer ${token}`), { writeHead() {}, write: (x) => heard.push(x), on() {}, end() {} });
    const { type, latest } = JSON.parse(heard[0].slice('data: '.length));
    assert.equal(type, 'hello');
    assert.equal(c.computers(E).find((x) => x.id === id).latest, latest, 'Settings says the same');
    c.remove(E, id);
    return latest;
  };
  assert.equal(says('macOS (arm64)'), clientVersion());
  assert.equal(says('Linux (amd64)'), clientVersion());
  assert.equal(says('Windows (amd64)'), versionFor('Windows (amd64)'));
  // and by whether the app is there, as it was built
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hetu-files-')),
    name = 'Hetu-Client-App.exe';
  try {
    assert.equal(versionFor('Windows (amd64)', dir), '');
    assert.equal(versionFor('macOS (arm64)', dir), clientVersion());
    fs.writeFileSync(path.join(dir, name), 'the app');
    const sum = crypto.createHash('sha256').update('the app').digest('hex');
    fs.writeFileSync(path.join(dir, 'BUILT.json'), JSON.stringify({ files: { [name]: sum } }));
    assert.equal(versionFor('Windows (amd64)', dir), clientVersion());
  } finally {
    fs.rmSync(dir, { recursive: true });
  }
});
test('only a hash of the token is kept', () => {
  const db = new DatabaseSync(':memory:'),
    c = makeClients({ db }),
    { token } = c.pair({ code: c.code(E).code, abilities: ['model'] });
  assert.ok(!JSON.stringify(db.prepare('SELECT * FROM desk_computers').all()).includes(token.slice(8)));
});

test('a card asks a model on that computer and hears the answer as it is written', async (t) => {
  const model = await ollama(t),
    b = await boot(t, { model });
  await b.pair();
  b.start();
  const m = await ready(b);
  assert.match(m.id, /^[A-Za-z0-9._:/-]{1,80}$/);
  assert.deepEqual([m.name, m.sees], ['small:1b on Fran’s Mac', true]);
  const heard = [];
  assert.deepEqual(await b.c.ask(E, m.id, ASK, { onText: (p) => heard.push(p) }), {
    text: 'Hello 你好',
    tokens: { in: 7, out: 3 },
    cut: false,
    by: 'small:1b on Fran’s Mac',
  });
  assert.equal(heard.join(''), 'Hello 你好');
  assert.deepEqual(model.asked[0].messages, [
    { role: 'system', content: 'Be brief.' },
    { role: 'user', content: 'Hi' },
  ]);
  assert.deepEqual([model.asked[0].model, model.asked[0].max_tokens], ['small:1b', 50]);
  assert.equal((await b.c.tryOut(E, m.id)).text, 'Hello 你好');
  await assert.rejects(b.c.ask('friend@example.com', m.id, ASK), (e) => e.offline === true);
  assert.deepEqual(b.c.list('friend@example.com'), []);
});
test('a long answer arrives whole, in posts that fit', async (t) => {
  const long = '河图 "quoted"\n'.repeat(12_000),
    model = await ollama(t, { pieces: long.match(/[^]{1,997}/g) }),
    b = await boot(t, { model });
  await b.pair();
  b.start();
  assert.equal((await b.c.ask(E, (await ready(b)).id, ASK)).text, long);
});
test('an answer cut short says so', async (t) => {
  const b = await boot(t, { model: await ollama(t, { finish: 'length' }) });
  await b.pair();
  b.start();
  assert.equal((await b.c.ask(E, (await ready(b)).id, ASK)).cut, true);
});
test('stopping a card stops the model', async (t) => {
  const model = await ollama(t, { hold: new Promise(() => {}) }),
    b = await boot(t, { model });
  await b.pair();
  b.start();
  const stop = new AbortController();
  await assert.rejects(
    b.c.ask(E, (await ready(b)).id, ASK, { signal: stop.signal, onText: () => stop.abort() }),
    /Stopped/,
  );
  await until(() => model.gone.length);
});
test('questions take turns', async (t) => {
  let go;
  const hold = new Promise((r) => {
      go = r;
    }),
    model = await ollama(t, { hold }),
    b = await boot(t, { model });
  await b.pair();
  b.start();
  const { id } = await ready(b),
    both = [b.c.ask(E, id, ASK), b.c.ask(E, id, ASK)];
  await until(() => model.asked.length);
  await new Promise((r) => setTimeout(r, 60));
  assert.equal(model.asked.length, 1);
  go();
  assert.equal((await Promise.all(both)).length, 2);
});

test('with the client off, a card is told at once, and nothing was asked', async (t) => {
  const model = await ollama(t),
    b = await boot(t, { model });
  await b.pair();
  const on = b.start();
  const m = await ready(b);
  on.stop.abort();
  assert.equal(await on.over, 'stopped');
  await until(() => !b.c.list(E)[0].on);
  await assert.rejects(b.c.ask(E, m.id, ASK), (e) => e.offline && /isn’t connected/.test(e.message));
});
test('with the model’s program closed, the card says to open it', async (t) => {
  const model = await ollama(t),
    b = await boot(t, { model });
  await b.pair();
  b.start();
  const m = await ready(b);
  model.server.closeAllConnections();
  await new Promise((r) => model.server.close(r));
  await assert.rejects(b.c.ask(E, m.id, ASK), (e) => e.offline && /isn’t running/.test(e.message));
});
test('a dropped line comes back by itself, and an answer under way isn’t lost or doubled', async (t) => {
  let go;
  const hold = new Promise((r) => {
      go = r;
    }),
    model = await ollama(t, { hold }),
    b = await boot(t, { model, opts: { grace: 3000 } });
  await b.pair();
  b.start();
  const { id } = await ready(b);
  let began;
  const first = new Promise((r) => {
    began = r;
  });
  const answer = b.c.ask(E, id, ASK, { onText: began });
  await first;
  b.site.app.closeAllConnections(); // the network goes away, and the model is still writing
  await until(() => b.log.filter((l) => /^Connected/.test(l)).length === 2);
  go();
  assert.equal((await answer).text, 'Hello 你好');
});
test('a piece sent twice is heard once, and a missing one ends the job', async (t) => {
  const c = makeClients({ db: new DatabaseSync(':memory:') }),
    { token } = c.pair({ code: c.code(E).code, abilities: ['model'] }),
    row = c.from(`Bearer ${token}`),
    sent = [];
  const line = { writeHead() {}, write: (s) => sent.push(s), end() {}, on() {} };
  c.open(row, line, 'r');
  c.offer(row, {
    offers: [
      { id: 'm', engine: 'model', name: 'm' },
      { id: 'x', engine: 'shell' },
      { id: '../m m', engine: 'model' },
    ],
  });
  assert.deepEqual(
    c.list(E).map((m) => m.id),
    [`${row.id}/m`],
    'only what the server knows',
  );
  const last = () => JSON.parse(sent.at(-1).slice(6)).job;
  const one = c.ask(E, `${row.id}/m`, ASK),
    a = last(),
    says = [
      { job: a, n: 0, took: true },
      { job: a, n: 1, text: 'Hi' },
    ];
  c.say(row, { says });
  c.say(row, { says });
  c.say(row, { says: [{ job: a, n: 2, done: true }] });
  assert.equal((await one).text, 'Hi');
  assert.deepEqual(c.say(row, { says: [{ job: a, n: 3, text: 'late' }] }).gone, [a]);
  const two = c.ask(E, `${row.id}/m`, ASK);
  c.say(row, { says: [{ job: last(), n: 1, text: 'x' }] });
  await assert.rejects(two, /went missing/);
  const other = c.from(`Bearer ${c.pair({ code: c.code(E).code, abilities: ['model'] }).token}`),
    three = c.ask(E, `${row.id}/m`, ASK);
  assert.equal(
    c.say(other, { says: [{ job: last(), n: 0, text: 'mine now', done: true }] }).gone.length,
    1,
    'another computer can’t answer it',
  );
  c.remove(E, row.id);
  await assert.rejects(three, /removed/);
});
test('a computer that says nothing back is given up on', async () => {
  const c = makeClients({ db: new DatabaseSync(':memory:'), took: 20 }),
    row = c.from(`Bearer ${c.pair({ code: c.code(E).code, abilities: ['model'] }).token}`);
  c.open(row, { writeHead() {}, write() {}, end() {}, on() {} }, 'r');
  c.offer(row, { offers: [{ id: 'm', engine: 'model' }] });
  await assert.rejects(c.ask(E, `${row.id}/m`, ASK), (e) => e.offline && /didn’t respond/.test(e.message));
});
test('removing a computer cuts it off at once, and so does losing the right to have one', async (t) => {
  const b = await boot(t, { model: await ollama(t) });
  const { id } = await b.pair(),
    on = b.start();
  await ready(b);
  assert.equal(b.c.remove('friend@example.com', id).status, 404);
  assert.equal(b.c.remove(E, id).status, 200);
  assert.equal(await on.over, 'removed');
  assert.equal(await b.start().over, 'removed', 'its pass no longer works');
  await b.pair();
  b.allowed.yes = false;
  assert.equal(await b.start().over, 'removed');
});
test('started twice, the first one stops', async (t) => {
  const b = await boot(t, { model: await ollama(t) });
  await b.pair();
  const one = b.start();
  await ready(b);
  b.start();
  assert.equal(await one.over, 'replaced');
});
test('sharing and unsharing count at once', async (t) => {
  const b = await boot(t, { model: await ollama(t) });
  await b.pair();
  b.start();
  const m = await ready(b);
  b.settings.shared = [];
  await until(() => !b.c.list(E).length);
  await assert.rejects(b.c.ask(E, m.id, ASK), /doesn’t share/);
});

test('its routes: a client reaches only its own, and Settings only from the desk, for an owner', async (t) => {
  const b = await boot(t);
  const { token } = await b.pair(),
    auth = { authorization: `Bearer ${token}` },
    { call, base } = b.site;
  for (const p of ['/desk/api/state', '/desk/api/keys', '/desk/api/computers'])
    assert.equal((await fetch(base + p, { headers: auth })).status, 401, p);
  assert.equal((await fetch(`${base}/desk/client/jobs`)).status, 401);
  assert.equal((await fetch(`${base}/desk/client/else`, { headers: auth })).status, 404);
  await call('/login?check=computer&of=new');
  assert.equal((await call('/desk/api/computers')).status, 200);
  assert.equal(
    (await call('/desk/api/computers/code', { method: 'POST', body: {} })).status,
    403,
    'another site can’t ask for a code',
  );
  const r = await (
    await call('/desk/api/computers/code', { method: 'POST', body: {}, headers: { origin: base } })
  ).json();
  assert.match(r.code, /-/);
  assert.equal(
    (await call('/desk/api/computers/files/hetu-client-linux-x64')).status,
    clientFile('hetu-client-linux-x64') ? 200 : 404,
  );
  assert.equal((await call('/desk/api/computers/files/BUILT.json')).status, 404);
  const f = await boot(t, { owner: 'friend@example.com' });
  await f.site.call('/login?check=computer&of=new');
  assert.equal((await f.site.call('/desk/api/computers')).status, 404);
});

test('the client takes from Hetu only what a chat needs', () => {
  const pic = 'data:image/jpeg;base64,/9j/4AAQ';
  assert.deepEqual(
    cleaned({
      messages: [
        {
          role: 'user',
          content: [
            { type: 'text', text: 'a', evil: 1 },
            { type: 'image_url', image_url: { url: pic, detail: 'x' } },
          ],
          tool: 1,
        },
      ],
    }),
    [
      {
        role: 'user',
        content: [
          { type: 'text', text: 'a' },
          { type: 'image_url', image_url: { url: pic } },
        ],
      },
    ],
  );
  for (const url of ['http://192.168.1.1/x.jpg', 'file:///etc/passwd', 'data:text/html;base64,AAAA'])
    assert.throws(
      () => cleaned({ messages: [{ role: 'user', content: [{ type: 'image_url', image_url: { url } }] }] }),
      url,
    );
  for (const bad of [
    null,
    {},
    { messages: [] },
    { messages: [{ role: 'tool', content: 'x' }] },
    { messages: [{ role: 'user', content: 5 }] },
  ])
    assert.throws(() => cleaned(bad));
});
test('a model that isn’t shared is never asked, whatever Hetu names', async (t) => {
  const model = await ollama(t);
  await assert.rejects(
    run({
      id: 'big:cloud',
      request: ASK,
      settings: { places: [], shared: [{ id: 'small:1b', place: model.url, model: 'small:1b' }] },
      signal: new AbortController().signal,
      say() {},
    }),
    /isn’t shared/,
  );
  assert.equal(model.asked.length, 0);
});
test('models: only those that chat, which take pictures, and which run elsewhere', async (t) => {
  const { url } = await ollama(t);
  assert.deepEqual(
    (await modelsAt({ url })).map((m) => [m.model, m.sees, m.away]),
    [
      ['small:1b', true, false],
      ['big:cloud', true, true],
    ],
  );
  assert.equal(await modelsAt({ url: 'http://127.0.0.1:9' }), null);
  assert.deepEqual(await offers({ shared: [{ id: 'a', place: 'http://127.0.0.1:9', model: 'a', sees: true }] }), [
    { id: 'a', name: 'a', sees: true, on: false },
  ]);
  assert.equal(idFor('hf.co/x y:Q4', []), 'hf.co/x-y:Q4');
  assert.equal(idFor('a', ['a']), 'a-2');
});
test('the client talks to Hetu over https only', () => {
  assert.equal(hetuAddress('hetu.home.test/x'), 'https://hetu.home.test');
  for (const bad of ['http://hetu.home.test', 'https://a:b@hetu.home.test', 'ftp://x'])
    assert.throws(() => hetuAddress(bad));
});
test('text from elsewhere can’t steer the terminal', () =>
  assert.equal(plain('a\u001b[31mb\u009b2J\u202e\r河\nc'), 'a[31mb2J河\nc'));
test('its settings: one file, for this person only, where each system keeps such things', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hetu-')),
    file = path.join(dir, 'deep', 'client.json');
  assert.deepEqual(load(file).shared, []);
  save({ ...load(file), token: 't' }, file);
  assert.equal(load(file).token, 't');
  if (process.platform !== 'win32') assert.equal(fs.statSync(file).mode & 0o777, 0o600);
  assert.match(settingsFile({}, 'darwin'), /Application Support/);
  assert.match(settingsFile({ APPDATA: 'C:' }, 'win32'), /C:/);
  assert.match(settingsFile({ XDG_CONFIG_HOME: '/c' }, 'linux'), /^\/c/);
});
test('the downloads: built from the client as it is now, and only offered when they’re the ones that were built', () => {
  const at = (f) => new URL(`../../client-files/${f}`, import.meta.url),
    built = JSON.parse(fs.readFileSync(at('BUILT.json'), 'utf8'));
  assert.equal(built.sources, sources(), 'the client changed: run client-files/build.sh');
  if (words()) assert.equal(built.words, words(), 'the rules for the app’s words changed: run client-files/build.sh');
  assert.deepEqual(Object.keys(built.files), CLIENT_FILES);
  assert.equal(clientVersion(), fs.readFileSync(new URL('../../client-go/VERSION', import.meta.url), 'utf8').trim());
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hetu-')),
    put = (f, text) => fs.writeFileSync(path.join(dir, f), text);
  assert.equal(clientFile('hetu-client.exe', dir), null, 'not there');
  put('BUILT.json', JSON.stringify({ files: { 'hetu-client.exe': crypto.hash('sha256', 'good') } }));
  put('hetu-client.exe', 'good');
  assert.equal(clientFile('hetu-client.exe', dir), path.join(dir, 'hetu-client.exe'));
  const big = Buffer.alloc(2_500_000, 'hetu'); // read in more than one piece
  put(
    'BUILT.json',
    JSON.stringify({
      files: { 'hetu-client-linux-x64': crypto.hash('sha256', big), 'hetu-client.exe': crypto.hash('sha256', 'good') },
    }),
  );
  put('hetu-client-linux-x64', big);
  assert.equal(clientFile('hetu-client-linux-x64', dir), path.join(dir, 'hetu-client-linux-x64'), 'a big file');
  put('hetu-client.exe', 'bad');
  fs.utimesSync(path.join(dir, 'hetu-client.exe'), 1, 1);
  assert.equal(clientFile('hetu-client.exe', dir), null, 'another file');
  assert.equal(clientFile('BUILT.json', dir), null);
});
test('an update of the Mac app is signed only when GitHub built the same file, and offered only for the file that is here', async (t) => {
  const pair = () =>
    crypto.generateKeyPairSync('ec', {
      namedCurve: 'P-256',
      privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
      publicKeyEncoding: { type: 'spki', format: 'der' },
    });
  const a = pair(),
    b = pair(),
    file = Buffer.alloc(1_500_000, 'app'),
    hash = crypto.hash('sha256', file),
    keys = publicKeys(`# a word\n${a.publicKey.toString('base64')}\n`);
  const about = {
    system: 'mac-arm64',
    hash,
    files: { 'Hetu-Client.dmg': hash },
    size: file.length,
    version: '0.6.1',
    day: '2026-12-23',
    key: a.privateKey,
    keys,
  };
  const update = signUpdate(about);
  assert.equal(update.text, `hetu-client-update 1\nmac-arm64\n0.6.1\n2026-12-23\n1500000\n${hash}\n`);
  assert.ok(crypto.verify('sha256', Buffer.from(update.text), keys[0], Buffer.from(update.sig, 'base64')));
  for (const wrong of [
    { files: { 'Hetu-Client.dmg': 'f'.repeat(64) } },
    { hash: '' },
    { system: 'linux-x64' },
    { system: undefined },
    { version: '0.6' },
    { version: '0.6.1\nmore' },
    { size: 0 },
    { size: 3e8 },
    { size: NaN },
    { key: b.privateKey },
  ])
    assert.throws(() => signUpdate({ ...about, ...wrong }));
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hetu-')),
    put = (f, x) => fs.writeFileSync(path.join(dir, f), x);
  put('Hetu-Client.dmg', file);
  put('BUILT.json', JSON.stringify({ files: { 'Hetu-Client.dmg': hash } }));
  assert.equal(clientUpdate(dir), null, 'not signed yet');
  put('UPDATE.json', JSON.stringify(update));
  assert.deepEqual(clientUpdate(dir), update);
  put(
    'UPDATE.json',
    JSON.stringify(signUpdate({ ...about, hash: 'e'.repeat(64), files: { 'Hetu-Client.dmg': 'e'.repeat(64) } })),
  );
  assert.equal(clientUpdate(dir), null, 'the one before');
  put('UPDATE.json', '{');
  assert.equal(clientUpdate(dir), null);
  put('UPDATE.json', JSON.stringify(update));
  // Windows has a signature of its own, and neither app is told of the other's.
  const exe = Buffer.alloc(90_000, 'exe'),
    exeHash = crypto.hash('sha256', exe),
    files = { 'Hetu-Client.dmg': hash, 'Hetu-Client-App.exe': exeHash, 'hetu-client.exe': 'd'.repeat(64) },
    aboutWindows = { ...about, system: 'windows-x64', hash: exeHash, files, size: exe.length, inside: '0.6.1' },
    forWindows = signUpdate(aboutWindows);
  for (const wrong of [
    { hash },
    { hash: files['hetu-client.exe'] },
    { system: 'mac-arm64' },
    { inside: '0.6.0' },
    { inside: undefined },
  ])
    assert.throws(() => signUpdate({ ...aboutWindows, ...wrong }));
  assert.equal(forWindows.text, `hetu-client-update 1\nwindows-x64\n0.6.1\n2026-12-23\n90000\n${exeHash}\n`);
  for (const u of Object.values(UPDATES)) assert.deepEqual(SIGNED[u.name], { app: u.app, note: u.note });
  assert.equal(Object.keys(SIGNED).length, Object.keys(UPDATES).length);
  const windows = updateFor('Windows (amd64)');
  put('Hetu-Client-App.exe', exe);
  put('BUILT.json', JSON.stringify({ files: { 'Hetu-Client.dmg': hash, 'Hetu-Client-App.exe': exeHash } }));
  assert.equal(clientUpdate(dir, windows), null, 'not signed yet');
  put(
    'UPDATE-windows.json',
    JSON.stringify({ ...forWindows, text: forWindows.text.replace('windows-x64', 'mac-arm64') }),
  );
  assert.equal(clientUpdate(dir, windows), null, 'signed for another system');
  put('UPDATE-windows.json', JSON.stringify(forWindows));
  assert.deepEqual(clientUpdate(dir, windows), forWindows);
  assert.deepEqual(clientUpdate(dir, updateFor('macOS (arm64)')), update);
  let time = 1e12;
  const clients = makeClients({ db: new DatabaseSync(':memory:'), now: () => time });
  const server = http.createServer((req, res) => {
    const no = clients.sendUpdate(
      { id: req.url, system: req.url === '/pc' ? 'Windows (amd64)' : 'macOS (arm64)' },
      res,
      dir,
    );
    if (no) {
      res.writeHead(no.status);
      res.end();
    }
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  t.after(() => {
    server.closeAllConnections();
    server.close();
  });
  const ask = async (id) => {
    const r = await fetch(`http://127.0.0.1:${server.address().port}/${id}`),
      got = Buffer.from(await r.arrayBuffer());
    await new Promise((r) => setTimeout(r, 5));
    return r.status === 200 ? got.equals(file) : r.status;
  };
  for (let i = 0; i < 10; i++) assert.equal(await ask('one'), true);
  assert.equal(await ask('one'), 429, 'ten a day');
  assert.equal(await ask('two'), true, 'each computer has its own');
  time += 25 * 3600_000;
  assert.equal(await ask('one'), true);
  // One that never reads on. Over the network the system's own buffers may take the whole file, and then it's sent.
  const held = Object.assign(new Writable({ write() {} }), { writeHead() {} });
  assert.equal(clients.sendUpdate({ id: '/one', system: 'macOS (arm64)' }, held, dir), null);
  assert.equal(await ask('one'), 429, 'one at a time');
  held.destroy();
  await new Promise((r) => setTimeout(r, 50));
  assert.equal(await ask('one'), true, 'one that broke off is over');
  const pc = await fetch(`http://127.0.0.1:${server.address().port}/pc`);
  assert.ok(Buffer.from(await pc.arrayBuffer()).equals(exe), 'a PC gets the Windows app');
  fs.rmSync(path.join(dir, 'Hetu-Client.dmg'));
  assert.equal(await ask('three'), 404);
});
test('the steps for each system', () => {
  assert.deepEqual(SYSTEMS.map((s) => s.file).sort(), [...CLIENT_FILES].sort());
  for (const s of SYSTEMS) {
    const live = s.steps('AB', 'https://hetu.home.test').map((x) => x[1] || ''),
      staging = s.steps('AB', 'https://hetu-staging.home.test').map((x) => x[1] || '');
    assert.ok(!live.join().includes('--at'));
    assert.match(staging.join('\n'), /AB --at https:\/\/hetu-staging/);
    assert.doesNotMatch(live.join(), /[<>]/, 'a shell would read these as something else');
  }
  for (const [text, id] of [
    ['macOS (arm64)', 'mac'],
    ['Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)', 'mac'],
    ['Windows (amd64)', 'windows'],
    ['Linux (arm64)', 'arm'],
    ['Linux (x64)', 'linux'],
  ])
    assert.equal(systemOf(text).id, id, text);
});

test('the client keeps limits of its own, whatever the server says', async (t) => {
  const long = await ollama(t, { pieces: ['a'.repeat(500), 'b'.repeat(600)] }),
    b = await boot(t, { model: long });
  await b.pair();
  b.start({ limits: { text: 1000 } });
  await assert.rejects(b.c.ask(E, (await ready(b)).id, ASK), /too long/);
  const slow = await ollama(t, { hold: new Promise(() => {}) }),
    d = await boot(t, { model: slow });
  await d.pair();
  d.start({ limits: { ms: 60, jobs: 1 } });
  const { id } = await ready(d),
    first = d.c.ask(E, id, ASK),
    second = d.c.ask(E, id, ASK);
  await Promise.all([
    assert.rejects(first, /took too long/),
    assert.rejects(second, (e) => e.offline && /waiting already/.test(e.message)),
  ]);
  await until(() => slow.gone.length);
});
test('a computer paired without an ability can\u2019t offer it later', () => {
  const c = makeClients({ db: new DatabaseSync(':memory:') }),
    row = c.from(`Bearer ${c.pair({ code: c.code(E).code, abilities: ['shell'] }).token}`);
  c.offer(row, { offers: [{ id: 'm', engine: 'model' }] });
  assert.deepEqual(c.list(E), []);
});

test('why a program for pictures isn’t ready comes as one word from a fixed list, and only while it isn’t', () => {
  const c = makeClients({ db: new DatabaseSync(':memory:') }),
    p = c.pair({ code: c.code(E).code, name: 'Mac', abilities: ['model'] }),
    row = c.from(`Bearer ${p.token}`);
  c.open(row, { writeHead() {}, write() {}, end() {}, on() {} }, 'r');
  const lack = (more) => {
    c.offer(row, { offers: [{ engine: 'picture', id: 'dt', name: 'Draw Things', sees: true, on: false, ...more }] });
    return c.lacks(E, `${p.id}/dt`, 'picture');
  };
  assert.deepEqual(lack({ needs: 'browse' }), { on: 'Mac', app: 'Draw Things', needs: 'browse' });
  for (const needs of ['Pay here', '__proto__', ['browse'], 7, undefined])
    assert.deepEqual(lack({ needs }), { on: 'Mac', app: 'Draw Things' });
  assert.equal(lack({ needs: 'browse', on: true }), null);
});

test('a paired computer may do more by a code made for it, and stays the same computer', () => {
  const clock = { at: 1e12 },
    db = new DatabaseSync(':memory:'),
    c = makeClients({ db, now: () => clock.at });
  const add = () => c.pair({ code: c.code(E).code, name: 'Mac', abilities: ['model'] }),
    one = add(),
    two = add();
  const row = (token) => c.from(`Bearer ${token}`),
    fresh = () => `hetu_pc_${crypto.randomBytes(32).toString('base64url')}`,
    may = (id) => JSON.parse(db.prepare('SELECT may FROM desk_computers WHERE id = ?').get(id).may);
  const token = fresh(),
    wants = { abilities: ['model', 'agent', 'shell'], token };
  // Neither a code for pairing nor one for another computer does it, and one made for a computer pairs nothing.
  assert.equal(c.renew(row(one.token), { ...wants, code: c.code(E).code }).status, 403);
  assert.equal(c.renew(row(one.token), { ...wants, code: c.code(E, two.id).code }).status, 403);
  assert.equal(c.pair({ code: c.code(E, one.id).code, abilities: ['model', 'agent'] }).status, 403);
  assert.equal(c.code('friend@example.com', one.id).status, 404);
  assert.equal(c.renew(row(one.token), { ...wants, code: c.code(E, one.id).code, token: 'short' }).status, 400);
  const old = c.code(E, one.id).code;
  clock.at += 11 * 60_000;
  assert.equal(c.renew(row(one.token), { ...wants, code: old }).status, 403);
  assert.deepEqual(may(one.id), ['model']);
  const { code } = c.code(E, one.id);
  assert.deepEqual(c.renew(row(one.token), { ...wants, code }), { status: 200, id: one.id, may: ['model', 'agent'] });
  assert.deepEqual(may(one.id), ['model', 'agent'], 'and nothing Hetu doesn’t know');
  assert.equal(row(one.token), null, 'the old token is over');
  assert.equal(row(token).id, one.id);
  assert.equal(c.renew(row(token), { ...wants, code, token: fresh() }).status, 403, 'only once');
  assert.deepEqual(may(two.id), ['model']);
  assert.equal(c.computers(E).length, 2);
  for (let i = 0; i < 8; i++) add();
  assert.equal(c.code(E).status, 400);
  assert.equal(c.code(E, one.id).status, 200, 'also when there’s no room for another');
});

test('the open pages are told once when what a computer can do changes, and not each time it says the same', () => {
  const told = [],
    clock = { at: 1_000_000 },
    c = makeClients({
      db: new DatabaseSync(':memory:'),
      now: () => clock.at,
      beat: 3600_000,
      changed: (email) => told.push(email),
    }),
    row = c.from(`Bearer ${c.pair({ code: c.code(E).code, name: 'Mac', abilities: ['model'] }).token}`),
    line = new EventEmitter(),
    offer = (more = {}) =>
      c.offer(row, { offers: [{ engine: 'model', id: 'small', name: 'Small', on: true, ...more }] }),
    can = () => c.present(E)[0].can;
  Object.assign(line, { writeHead() {}, write() {}, end() {} });
  c.open(row, line, 'r');
  offer();
  const first = can();
  told.length = 0;
  offer();
  assert.deepEqual(told, [], 'the same again is no news');
  offer({ on: false });
  assert.deepEqual(told, [E], 'one switched off is');
  assert.notEqual(can(), first);
  offer();
  assert.equal(can(), first);
  assert.equal(told.length, 2);
  // Silent for long, then heard again.
  clock.at += 200_000;
  assert.equal(c.present(E)[0].on, false);
  line.emit('close');
  assert.equal(told.length, 3, 'gone');
});
