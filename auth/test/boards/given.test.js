// The boards that come with Hetu, for someone who hasn't signed in: what the server sends (src/boards/shown.js) and what the browser does with it (desk/boards/given.js).
import test from 'node:test';
import assert from 'node:assert/strict';
import zlib from 'node:zlib';
import { addCopy, clean, copyOf, makeLocal } from '../../desk/boards/local.js';
import { sent } from '../../desk/boards/given.js';
import { makeShown, SHOWN } from '../../src/boards/shown.js';
import { OURS } from '../../src/boards/ours.js';
import { bootAuth } from '../helpers.js';

const shown = await makeShown(),
  hetu = await import(
    `data:text/javascript;base64,${zlib.gunzipSync(shown.files.get(shown.script).body).toString('base64')}`
  );
function visitor({ m = new Map(), full = false, now, given = hetu } = {}) {
  const storage = {
    getItem: (k) => m.get(k) ?? null,
    setItem(k, v) {
      if (full) throw Object.assign(new Error('full'), { name: 'QuotaExceededError' });
      m.set(k, v);
    },
    removeItem: (k) => m.delete(k),
  };
  const local = makeLocal({ storage, hetu: given, ...(now ? { now } : {}) });
  const ask = async (path, method = 'GET', body) => {
    const r = await local(`/desk/api/${path}`, { method, body: body && JSON.stringify(body) });
    return { status: r.status, ...(await r.json()) };
  };
  return { m, ask, doc: () => JSON.parse(m.get('hetu-open')) };
}
const cardOf = (board, title) => board.layout.panes.find((p) => p.title === title);

test('visitors are sent the boards new people start with, the same each time, and nothing of anyone’s own', async (t) => {
  const again = await makeShown();
  assert.deepEqual([...again.files.keys()], [...shown.files.keys()]);
  assert.deepEqual(
    hetu.boards.map((b) => b.key),
    OURS.filter((x) => x.start).map((x) => x.key),
  );
  const all = JSON.stringify([hetu.boards, hetu.cards]);
  assert.doesNotMatch(all, /lamplight|nobody@|\bfran\b/i);
  assert.ok(hetu.cards.every((c) => !c.hosts.length && !('code' in c) && !('by' in c)));

  const w = await bootAuth(t, { dev: '' }),
    page = await (await w.call('/')).text();
  assert.equal(page.match(/data-open="([^"]+)"/)[1], shown.script);
  const { id, edition } = hetu.cards[0],
    r = await w.call(`${SHOWN}${id}/1?${edition}`),
    csp = r.headers.get('content-security-policy');
  assert.equal(r.status, 200);
  assert.match(csp, /^sandbox allow-scripts allow-forms;/, 'sealed off from the page, and from what it keeps');
  assert.match(csp, /connect-src 'none'/);
  assert.match(r.headers.get('cache-control'), /immutable/);
  assert.equal((await w.call(`${SHOWN}${id}/1?older`)).headers.get('cache-control'), 'no-store');
  for (const no of [`${id}/2`, `${id}`, 'a00000000000/1', 'boards-000000000000.js'])
    assert.equal((await w.call(SHOWN + no)).status, 404, no);
  assert.equal((await w.call(`/desk/made/${id}/1`)).status, 401, 'a card’s own page still needs a sign-in');
});

test('a visitor gets each once, after their own board; one from before gets them too', async () => {
  const v = visitor(),
    first = await v.ask('state');
  assert.deepEqual(
    first.boards.map((b) => b.name),
    ['Board', 'Neotype Lab', 'Light bar'],
  );
  assert.equal(first.beside.length, 2);
  assert.ok(
    first.boards
      .flatMap((b) => b.layout.panes)
      .every((p) => p.app !== 'made' || hetu.cards.some((c) => c.id === p.made)),
  );
  const next = await v.ask('state');
  assert.deepEqual([next.beside, next.boards], [[], first.boards]);
  const words = cardOf(first.boards[1], 'Words');
  assert.deepEqual((await v.ask(`made/cards/${words.id}`)).state, { words: 'NEOTYPE   LAB' });

  const old = visitor({
    m: new Map([['hetu-open', JSON.stringify({ boards: [{ id: 'mine', name: 'Mine', position: 4, layout: {} }] })]]),
  });
  assert.deepEqual(
    (await old.ask('state')).boards.map((b) => [b.name, b.position]),
    [
      ['Mine', 4],
      ['Neotype Lab', 5],
      ['Light bar', 6],
    ],
  );
  assert.deepEqual(
    (await visitor({ given: await sent('') }).ask('state')).boards.length,
    1,
    'without them it’s the open board as it was',
  );
});

test('closed, it waits as it was left; brought back or started afresh', async () => {
  const v = visitor(),
    { boards } = await v.ask('state'),
    neo = boards[1],
    words = cardOf(neo, 'Words');
  await v.ask(`made/cards/${words.id}`, 'PUT', { state: '{"words":"HI"}', version: 1 });
  const shut = await v.ask(`boards/${neo.id}`, 'DELETE');
  assert.deepEqual([shut.closed, shut.first, Object.values(shut.ours)], ['neotype', true, ['lightbar']]);
  assert.deepEqual((await v.ask('state')).boards.length, 2, 'it doesn’t come back by itself');
  const back = await v.ask('ours/neotype', 'POST', {});
  assert.deepEqual([back.board, back.fresh], [neo, undefined]);
  assert.deepEqual((await v.ask(`made/cards/${words.id}`)).state, { words: 'HI' });
  assert.equal((await v.ask(`boards/${neo.id}`, 'DELETE')).first, false);
  const anew = await v.ask('ours/neotype', 'POST', { fresh: true });
  assert.equal(anew.fresh, true);
  assert.notEqual(anew.board.id, neo.id);
  assert.deepEqual((await v.ask(`made/cards/${cardOf(anew.board, 'Words').id}`)).state, { words: 'NEOTYPE   LAB' });
  assert.equal((await v.ask('ours/music', 'POST', {})).status, 404);
});

test('what cards keep: emptied, too much, copied, forgotten a day after they’re gone, and along in a file', async () => {
  let now = Date.now();
  const v = visitor({ now: () => now }),
    neo = (await v.ask('state')).boards[1],
    { id } = cardOf(neo, 'Words'),
    at = `made/cards/${id}`;
  assert.equal((await v.ask(at, 'PUT', { state: `"${'x'.repeat(300_000)}"` })).status, 413);
  assert.equal((await v.ask(`${at}/saved/all`, 'DELETE')).status, 200);
  assert.equal((await v.ask(at)).state, null);
  assert.equal((await v.ask(at, 'PUT', { state: '1' })).turned, true, 'another tab has it from before');
  assert.equal((await v.ask(at, 'PUT', { state: '{"words":"MINE"}', turn: 1 })).status, 200);

  const copy = await v.ask('copy', 'POST', { board: neo.id, cards: [id] });
  assert.deepEqual((await v.ask(`made/cards/${copy.panes[0].id}`)).state, { words: 'MINE' });

  const file = JSON.parse(JSON.stringify(copyOf(clean(v.doc())))),
    here = addCopy(clean({}), file),
    mine = cardOf(
      here.boards.find((b) => b.name === 'Neotype Lab'),
      'Words',
    );
  assert.notEqual(mine.id, id);
  assert.deepEqual(here.made[mine.id].state, { words: 'MINE' });

  now += 2 * 864e5;
  await v.ask(at, 'PUT', { state: '{"words":"LATER"}', turn: 1 });
  assert.ok(!v.doc().made[copy.panes[0].id], 'the copy was never put on a board');
  assert.ok(v.doc().made[id]);
});

test('what needs signing in says so', async () => {
  const v = visitor();
  await v.ask('state');
  const { id, howto } = hetu.cards[0];
  const a = await v.ask(`made/${id}`);
  assert.deepEqual([a.status, a.id, a.hosts, 'words' in a], [200, id, [], false]);
  assert.deepEqual([(await v.ask(`made/${id}/howto`)).stamp, (await v.ask('changes')).howtos[id]], [howto, howto]);
  assert.match((await v.ask('made/a00000000000')).error, /isn’t part of Hetu/);
  for (const [path, how] of [
    [`made/${id}`, 'DELETE'],
    [`made/${id}/howto`, 'PUT'],
    [`made/${id}/versions`, 'GET'],
    ['ours/neotype', 'DELETE'],
  ])
    assert.match((await v.ask(path, how, {})).error, /needs signing in/, path);
});
