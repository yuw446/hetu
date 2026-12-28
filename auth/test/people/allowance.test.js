import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { makeAllowance, mostFrom } from '../../src/people/allowance.js';
import { makePictures } from '../../src/cards/pictures.js';
import { makeDesk } from '../../src/boards/desk.js';
import { inShort } from '../../desk/settings/storage.js';
import { bootAuth, POLICY_ENV } from '../helpers.js';

const FRAN = 'fran@example.com',
  FRIEND = 'friend@example.com',
  GB = 1e9;
const said = { now: { n: 2, bytes: 300 }, old: { n: 3, bytes: 700 }, files: { n: 1, bytes: 2 * GB } };
function world(t, more = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hetu-room-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const db = new DatabaseSync(':memory:'),
    w = { db, disk: 50 * GB, up: true, asked: [], at: 1e12 };
  makeDesk({ db });
  makePictures({ db, dir });
  w.a = makeAllowance({
    db,
    dir,
    pieces: { url: 'http://127.0.0.1:1', token: 't' },
    notesFor: (e) => e === FRAN,
    room: () => w.disk,
    now: () => w.at,
    fetchImpl: async (url, o) => {
      w.asked.push(o.headers['x-pieces-email']);
      if (!w.up) throw new Error('down');
      return Response.json(said);
    },
    ...more,
  });
  w.picture = (email, id, size) =>
    db.prepare("INSERT INTO desk_pictures VALUES (?, ?, 'c', 0, 'image/png', ?)").run(id, email, size);
  return w;
}

test('everything of one person’s counts together, and nobody else’s', async (t) => {
  const w = world(t);
  w.picture(FRAN, 'a', 2 * GB);
  w.picture(FRIEND, 'b', 4 * GB);
  const d = await w.a.details('FRAN@example.com');
  assert.deepEqual(
    d.kinds.map((k) => [k.id, k.bytes]),
    [
      ['pictures', 2 * GB],
      ['files', 2 * GB],
      ['note-versions', 700],
      ['notes', 300],
    ],
  );
  assert.deepEqual([d.used, d.most, d.missing], [4 * GB + 1000, 5 * GB, false]);
  assert.equal(w.a.no(FRAN, 0.9 * GB), '');
  assert.match(w.a.no(FRAN, 1.1 * GB), /Your 5 GB .*Settings, Storage/);
  assert.equal(await w.a.leftNow(FRAN), GB - 1000);
  assert.equal((await w.a.details(FRIEND)).used, 4 * GB);
  assert.deepEqual([...new Set(w.asked)], [FRAN], 'nobody else has notes there');
});

test('what makes things smaller always goes, and a nearly full disk stops everyone’s', (t) => {
  const w = world(t);
  w.picture(FRIEND, 'a', 6 * GB);
  assert.equal(w.a.no(FRIEND, 0), '');
  assert.equal(w.a.no(FRIEND, -5), '');
  assert.notEqual(w.a.no(FRIEND, 1), '');
  assert.equal(w.a.no('new@example.com', 1), '');
  w.disk = 10 * GB;
  assert.match(w.a.no('new@example.com', 1), /disk of Hetu’s server/);
});

test('while the notes can’t be asked, what they said last counts', async (t) => {
  const w = world(t);
  await w.a.details(FRAN);
  w.up = false;
  w.at += 3600_000;
  const d = await w.a.details(FRAN);
  assert.deepEqual([d.used, d.missing], [2 * GB + 1000, true]);
  assert.notEqual(await w.a.noNow(FRAN, 3.5 * GB), '');
});

test('what’s left is whole bytes, whatever the most is', async (t) => {
  for (const gb of ['4.1', '8.2', '16.4', '0.3333333333']) {
    const w = world(t, { most: mostFrom({ STORAGE_GB: gb }) });
    assert.match(String(await w.a.leftNow(FRAN)), /^\d+$/, gb);
  }
});

test('the most is a number of GB', () => {
  assert.equal(mostFrom(), 5 * GB);
  assert.equal(mostFrom({ STORAGE_GB: '0.5' }), GB / 2);
  assert.throws(() => mostFrom({ STORAGE_GB: 'lots' }), /STORAGE_GB/);
  assert.throws(() => mostFrom({ STORAGE_GB: '-1' }), /STORAGE_GB/);
});

test('each person is told their own', async (t) => {
  const make = ({ db }) => makeAllowance({ db, dir: os.tmpdir() }),
    env = { ...POLICY_ENV, OWNER_EMAILS: FRAN, APP_HETU_EMAILS: `${FRAN},${FRIEND}` },
    friend = await bootAuth(t, { env, dev: FRIEND, allowance: make });
  assert.equal((await friend.call('/desk/api/storage')).status, 401, 'signed out');
  await friend.call('/login?rd=/');
  const r = await friend.call('/desk/api/storage'),
    d = await r.json();
  assert.equal(r.status, 200);
  assert.equal(d.most, 5 * GB);
  assert.ok(d.used < 1e6);
});

test('the page says what happens when it’s full', () => {
  assert.match(inShort(0.1, 5 * GB), /never deletes/);
  assert.match(inShort(0.95, 5 * GB), /250 MB left/);
  assert.match(inShort(1.01, 5 * GB), /are used up.*still saves/);
});
