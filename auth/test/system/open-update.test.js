// The Mac app's update for a computer that isn't paired (src/system/open-update.js).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { EventEmitter } from 'node:events';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { Writable } from 'node:stream';
import { makeClients } from '../../src/system/clients.js';
import { makeOpenUpdate, oneAddress } from '../../src/system/open-update.js';
import { bootAuth } from '../helpers.js';

/** A folder with an app and its signed text, as after a deploy. */
function signed(t, version = '0.15.28', words = 'a'.repeat(64)) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hetu-update-')),
    app = 'the app',
    sum = crypto.createHash('sha256').update(app).digest('hex');
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  fs.writeFileSync(path.join(dir, 'Hetu-Client.dmg'), app);
  fs.writeFileSync(path.join(dir, 'BUILT.json'), JSON.stringify({ words, files: { 'Hetu-Client.dmg': sum } }));
  fs.writeFileSync(
    path.join(dir, 'UPDATE.json'),
    JSON.stringify({ text: `hetu-client-update 1\nmac-arm64\n${version}\n2026-12-26\n7\n${sum}\n`, sig: 'x' }),
  );
  return dir;
}
/** Someone who fetches: a response that takes it in, or with hold one whose line stays open. */
function fetching(hold = false) {
  const got = [],
    res = hold ? new EventEmitter() : new Writable({ write: (c, _, ok) => (got.push(c), ok()) });
  if (hold) Object.assign(res, { write: () => false, end() {}, destroy() {} });
  res.writeHead = (status) => (res.status = status);
  return { res, text: () => Buffer.concat(got).toString(), over: new Promise((ok) => res.on('close', ok)) };
}

test('anyone can fetch the app, three times a day from one address', async (t) => {
  let time = 1e12;
  const u = makeOpenUpdate({ dir: signed(t), now: () => time });
  assert.match(u.about().text, /^hetu-client-update 1/);
  for (let i = 0; i < 3; i++) {
    const f = fetching();
    assert.equal(u.send('203.0.113.7', f.res), null);
    await f.over;
    assert.equal(f.text(), 'the app');
  }
  assert.equal(u.send('::ffff:203.0.113.7', fetching().res).status, 429, 'the same one written another way');
  assert.equal(u.send('203.0.113.8', fetching().res), null);
  time += 25 * 3600_000;
  assert.equal(u.send('203.0.113.7', fetching().res), null);
});

test('an app from before it was made for everyone is only for paired computers', (t) => {
  for (const v of ['0.15.9', '0.15.21', '0.15.27', '0.9.99', 'x']) {
    const u = makeOpenUpdate({ dir: signed(t, v) });
    assert.equal(u.about(), null, v);
    assert.equal(u.send('203.0.113.7', fetching().res).status, 404, v);
  }
  for (const v of ['0.15.28', '0.16.0', '1.0.0']) assert.ok(makeOpenUpdate({ dir: signed(t, v) }).about(), v);
  for (const words of [null, '', true, 'a'.repeat(63), 'g'.repeat(64)]) {
    const u = makeOpenUpdate({ dir: signed(t, '0.16.0', words) });
    assert.equal(u.about(), null, String(words));
    assert.equal(u.send('203.0.113.7', fetching().res).status, 404, String(words));
  }
});

test('one at a time from an address, four in all, and a hundred a day', async (t) => {
  let time = 1e12;
  const u = makeOpenUpdate({ dir: signed(t), now: () => time }),
    open = [];
  for (let i = 0; i < 4; i++) {
    open.push(fetching(true));
    assert.equal(u.send(`198.51.100.${i}`, open[i].res), null);
  }
  assert.equal(u.send('198.51.100.0', fetching().res).status, 429);
  assert.equal(u.send('198.51.100.9', fetching().res).status, 429);
  for (const f of open) f.res.emit('close');
  for (let i = 4; i < 100; i++) {
    const f = fetching(true);
    assert.equal(u.send(`192.0.2.${i}`, f.res), null, String(i));
    f.res.emit('close');
  }
  assert.equal(u.send('192.0.2.200', fetching().res).status, 429);
});

test('a home’s many IPv6 addresses count as one', () => {
  assert.equal(oneAddress('2001:db8:1:2:3:4:5:6'), '2001:db8:1:2');
  assert.equal(oneAddress('2001:0db8:1:2::9'), '2001:db8:1:2');
  assert.equal(oneAddress('2001:db8::1'), '2001:db8:0:0');
  assert.equal(oneAddress('::1'), '0:0:0:0');
  assert.equal(oneAddress('203.0.113.7'), '203.0.113.7');
});

test('only those two addresses are open without a token', async (t) => {
  const { base } = await bootAuth(t, { clients: makeClients({ db: new DatabaseSync(':memory:') }) }),
    ask = async (p, headers = {}, method = 'GET') =>
      (await fetch(`${base}/desk/client/${p}`, { method, headers })).status;
  assert.notEqual(await ask('update'), 401);
  assert.equal(await ask('update', { authorization: 'Bearer hetu_pc_wrong' }), 401);
  assert.equal(await ask('update', {}, 'POST'), 401);
  for (const p of ['jobs', 'boards', 'update/other']) assert.equal(await ask(p), 401, p);
});
