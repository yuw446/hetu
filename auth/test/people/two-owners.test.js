// A second owner of the same Hetu: the graph on this server holds the first one's apps, so nothing from those is theirs to read or change.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { makeDesk } from '../../src/boards/desk.js';
import { makeItems } from '../../src/cards/items.js';
import { POLICY_ENV, bootAuth } from '../helpers.js';

const FIRST = 'fran@example.com',
  SECOND = 'second@example.com';

test('names, items, tasks and thoughts are the first owner’s, also when there are two', async (t) => {
  const apps = Object.fromEntries(
    ['TODO', 'GARDEN'].flatMap((a) => [
      [`APP_${a}_EMAILS`, '*'],
      [`APP_${a}_HOSTS`, `${a.toLowerCase()}.home.test`],
    ]),
  );
  const env = {
      ...POLICY_ENV,
      ...apps,
      SIGNIN_EMAILS: `${FIRST},${SECOND}`,
      APP_HETU_EMAILS: '*',
      OWNER_EMAILS: `${FIRST},${SECOND}`,
    },
    asked = [],
    says = (what, more) => async () => {
      asked.push(what);
      return { status: 200, ...more };
    };
  const has = {
    env,
    words: { all: says('names', { things: [] }), one: says('name', { thing: {} }) },
    items: { state: says('items', { items: [] }) },
    tasks: { since: says('tasks', { docs: [] }), save: says('tasks saved', { docs: [] }) },
    thoughts: { since: says('thoughts', { docs: [] }), save: says('thoughts saved', { docs: [] }) },
  };
  for (const [dev, ok] of [
    [FIRST, true],
    [SECOND, false],
  ]) {
    const x = await bootAuth(t, { ...has, dev });
    await x.call('/login');
    asked.length = 0;
    const s = await (await x.call('/desk/api/state')).json();
    assert.deepEqual([s.words, s.items, s.tasks, s.thoughts].map(Boolean), [ok, ok, ok, ok], dev);
    for (const path of ['words', 'words/thing?id=erb:herb:gui-zhi', 'items', 'tasks?since=0', 'garden?since=0'])
      assert.equal((await x.call(`/desk/api/${path}`)).status, ok ? 200 : 404, `${dev} ${path}`);
    for (const path of ['tasks', 'garden'])
      assert.equal(
        (
          await x.call(`/desk/api/${path}`, {
            method: 'POST',
            headers: { origin: x.base },
            body: { docs: [{ id: 'abcd' }] },
          })
        ).status,
        ok ? 200 : 404,
        `${dev} saves ${path}`,
      );
    assert.equal(asked.length, ok ? 7 : 0, dev);
  }
});
test('nor do items come to them through a card', async () => {
  const db = new DatabaseSync(':memory:'),
    desk = makeDesk({ db });
  let reads = 0;
  const items = makeItems({
    db,
    desk,
    may: (e) => e === FIRST,
    read: async () => {
      reads++;
      return { ok: true, at: '2026-12-25T00:00:00Z', boxes: [], items: [{ id: '31', name: 'SECRETPART' }] };
    },
  });
  assert.match(JSON.stringify(await items.state(FIRST)), /SECRETPART/);
  assert.equal(reads, 1);
  const r = await items.state(SECOND);
  assert.deepEqual([r.status, r.ok, r.items, r.gone], [200, false, [], []]);
  assert.equal(await items.textOf(SECOND, { app: 'item', item: '31' }), null);
  assert.equal(reads, 1);
});
