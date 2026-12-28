// What an agent meets while Hetu updates: its programs start anew one after the other, so for a moment one is there and another isn't.
import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import fs from 'node:fs';
import http from 'node:http';
import { createApp } from '../src/server.js';
import { makeAuthVerifier } from '../src/authjwt.js';
import { makeBoards } from '../src/boards.js';
import { patient } from '../src/patient.js';
import { stopsWell } from '../src/stopping.js';
import { tempStore } from './helpers.js';
import { bootAuth, connect, HETU } from '../auth/test/helpers.js';

const pause = (ms) => new Promise((go) => setTimeout(go, ms)),
  refused = () => Object.assign(new TypeError('fetch failed'), { cause: { code: 'ECONNREFUSED' } });
/** A program that isn't there for the first `n` tries. */
const away = (n, then = async () => Response.json({ ok: true })) => {
  const f = async (...a) => {
    f.tries++;
    if (f.tries <= n) throw refused();
    return then(...a);
  };
  f.tries = 0;
  return f;
};

test('a call to a program that is starting waits for it, and one that may have arrived is never sent twice', async () => {
  const soon = away(2);
  assert.equal((await patient(soon)('http://x')).status, 200);
  assert.equal(soon.tries, 3);
  const never = away(Infinity);
  await assert.rejects(patient(never, { wait: 450 })('http://x'), /fetch failed/);
  assert.ok(never.tries >= 2 && never.tries <= 4, String(never.tries));
  for (const code of ['ECONNRESET', 'UND_ERR_SOCKET', undefined]) {
    let n = 0;
    const cut = async () => {
      n++;
      throw Object.assign(new TypeError('fetch failed'), { cause: { code } });
    };
    await assert.rejects(patient(cut)('http://x'));
    assert.equal(n, 1, String(code));
  }
});

test('a board’s tool works though the desk was starting when it was called', async () => {
  const desk = away(1);
  assert.deepEqual(await makeBoards({ url: 'http://desk', token: 't', fetchImpl: desk }).call('board_get'), {
    ok: true,
  });
  assert.equal(desk.tries, 2);
});

test('while the sign-in is away nobody is told to sign in again, and the next call works at once', async (t) => {
  const a = await bootAuth(t),
    { store, cleanup } = tempStore(),
    { tok } = await connect(a.call, HETU),
    down = { on: true };
  const shared = makeAuthVerifier({
    issuer: a.base,
    jwksUrl: `${a.base}/.well-known/jwks.json`,
    hosts: ['hetu.home.test'],
    allowed: ['fran@example.com'],
    fetchImpl: (...x) => (down.on ? Promise.reject(new Error('it broke off')) : fetch(...x)),
  });
  const app = createApp(store, { token: 'x'.repeat(40), shared });
  await new Promise((r) => app.listen(0, '127.0.0.1', r));
  t.after(() => {
    app.close();
    cleanup();
  });
  const call = (token = tok.access_token) =>
    fetch(`http://127.0.0.1:${app.address().port}/mcp`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'ping' }),
    });
  const r = await call(),
    said = await r.json();
  assert.equal(r.status, 503);
  assert.equal(r.headers.get('retry-after'), '5');
  assert.equal(r.headers.get('www-authenticate'), null);
  assert.match(said.error_description, /updating.*same call again/s);
  down.on = false;
  assert.equal((await call()).status, 200);
  assert.equal((await call('no-token')).status, 401, 'a token that is none is still refused');
});

test('a program that is told to stop goes on answering, and ends once nothing is under way', async (t) => {
  const signals = new EventEmitter(),
    work = { on: true },
    seen = { ended: 0, told: 0 };
  let finish;
  const server = http.createServer((req, res) => {
    if (req.url === '/slow') finish = () => res.end('whole');
    else if (req.url === '/line') res.writeHead(200, { 'content-type': 'text/event-stream' }).write(': here\n\n');
    else res.end('quick');
  });
  stopsWell(server, {
    signals,
    busy: () => work.on,
    sending: 100,
    ending: () => seen.told++,
    quit: () => seen.ended++,
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  t.after(() => {
    server.closeAllConnections();
    server.close();
  });
  const at = `http://127.0.0.1:${server.address().port}`,
    slow = fetch(`${at}/slow`).then((r) => r.text()),
    line = await fetch(`${at}/line`);
  while (!finish) await pause(5);
  signals.emit('SIGTERM');
  assert.equal(seen.told, 1);
  await pause(150);
  assert.equal(await (await fetch(at)).text(), 'quick', 'it still answers');
  assert.equal(seen.ended, 0);
  finish();
  assert.equal(await slow, 'whole');
  await pause(60);
  assert.equal(seen.ended, 0, 'a card is still at work');
  work.on = false;
  await pause(60);
  assert.equal(seen.ended, 1, 'a line that stays open doesn’t hold it up');
  await line.body.cancel();
});

test('work without an end holds an update up only so long', async () => {
  const signals = new EventEmitter();
  let ended = 0;
  stopsWell(new EventEmitter(), { signals, busy: () => true, most: 60, quit: () => ended++ });
  signals.emit('SIGTERM');
  await pause(30);
  assert.equal(ended, 0);
  await pause(80);
  assert.equal(ended, 1);
});

test('each program ends the same way, and its container gives it the time', () => {
  const read = (f) => fs.readFileSync(new URL(`../${f}`, import.meta.url), 'utf8'),
    one = read('src/stopping.js');
  for (const f of ['auth/src/system/stopping.js', 'pieces/src/stopping.js']) assert.equal(read(f), one, f);
  const given = (f) => Number(/stop_grace_period: (\d+)s/.exec(read(f))[1]) * 1000,
    usual = Number(/most = ([\d_]+)/.exec(one)[1].replaceAll('_', '')),
    desk = Number(/most = ([\d_]+)/.exec(read('auth/src/agents/good-end.js'))[1].replaceAll('_', ''));
  assert.ok(given('selfhost/compose.yaml') > Math.max(usual, desk));
});
