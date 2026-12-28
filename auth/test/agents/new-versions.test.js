// New versions of cards that go in at once, and Revert (src/agents/new-versions.js, desk/custom/newer.js).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { joined } from '../../desk/custom/newer.js';
import { DatabaseSync } from 'node:sqlite';
import { makeDesk } from '../../src/boards/desk.js';
import { makeRecords } from '../../src/cards/records.js';
import { makeMade } from '../../src/custom/made.js';
import { makeNewVersions } from '../../src/agents/new-versions.js';
import { bootAuth } from '../helpers.js';
import { E, boot, until } from './agent-boot.js';

const CONN = 'c-1111111111111111';
/** An agent on the MCP whose change has to wait, as with the board gate on. */
async function waits(b, more) {
  const { made } = b.site,
    r = await made.suggest(E, { artifact: b.art, from_version: made.get(E, b.art).version, ...more }, CONN);
  assert.equal(r.suggested, true, JSON.stringify(r));
  return r;
}
const version = (b) => b.site.made.get(E, b.art).version;

test('it’s off until it’s turned on by a fresh check', async (t) => {
  const b = await boot(t);
  await waits(b, { code: 'two' });
  assert.equal(await b.site.undoing.take(E, b.art, CONN), null);
  assert.equal(version(b), 1);
  assert.deepEqual((await b.api('/desk/api/changes')).newer, { on: false, done: [] });
  const post = (on) =>
    b.site.call('/desk/api/made/at-once', { method: 'POST', body: { on }, headers: { origin: b.site.base } });
  const no = await post(true);
  assert.equal(no.status, 428, 'it asks for the check first');
  assert.equal(b.site.undoing.since(E), 0);
  await b.site.call('/login?check=versions&rd=/');
  assert.deepEqual(await (await post(true)).json(), { on: true });
  assert.equal((await b.api('/desk/api/changes')).newer.on, true);
  assert.deepEqual(await (await post(false)).json(), { on: false });
});

test('a change from the Work chat goes in by itself, with its Story, and Revert brings the version before back', async (t) => {
  const b = await boot(t);
  b.site.undoing.set(E, true);
  await b.join();
  await b.offers();
  await b.write('Say two instead');
  const job = await b.next(0);
  await b.use(job, 'card_read');
  const r = await b.use(job, 'card_suggest', { edits: [{ old: 'one', new: 'two' }], changes: 'It says two.' });
  assert.equal(r.version, 2, JSON.stringify(r));
  assert.equal(b.site.made.waitsOn(E, b.art), null);
  await b.say(job, { took: true }, { done: true });
  await until(async () => (await b.chat()).length === 2);
  const story = async () => (await b.api('/desk/api/talks')).story[b.art];
  assert.deepEqual(
    (await story()).kept.map((x) => [x.what, x.version, x.said]),
    [['It says two.', 2, 'Say two instead']],
  );
  const { newer } = await b.api('/desk/api/changes');
  assert.deepEqual(newer.done, [{ id: b.art, version: 2, from: 1 }]);
  const revert = (body) => b.api(`/desk/api/made/${b.art}/revert`, 'POST', body);
  assert.match((await revert({ to: 2, version: 2 })).error, /which version/);
  assert.equal((await revert({ to: 1, version: 2 })).version, 3);
  assert.match(b.site.made.get(E, b.art).code, /one/);
  assert.deepEqual((await b.api('/desk/api/changes')).newer.done, [], 'nothing left to revert');
  assert.ok((await revert({ to: 1, version: 2 })).error, 'a second press on an old notice does nothing');
  assert.equal(version(b), 3);
  await b.write('Hm, make it three');
  assert.equal((await b.next(1)).request.chat, job.request.chat, 'the conversation goes on');
});

test('an invited person’s change says what to look at first too, as someone else’s code', async (t) => {
  const G = 'friend@example.com',
    site = await bootAuth(t, { dev: G, env: { SIGNIN_EMAILS: `${E},${G}`, OWNER_EMAILS: E } });
  await site.call('/login?rd=/');
  const { artifact } = site.made.tool(G, 'artifact_make', { name: 'Dial', code: 'one' }),
    r = await site.made.suggest(G, { artifact, from_version: 1, code: 'two' }, CONN),
    said = async () => (await (await site.call('/desk/api/changes')).json()).offered[0];
  assert.equal(r.suggested, true, JSON.stringify(r));
  assert.deepEqual([(await said()).care, (await said()).asks], ['', undefined]);
  site.db.prepare('UPDATE desk_made SET given = 1 WHERE email = ? AND id = ?').run(G, artifact);
  assert.equal((await said()).care, 'This card’s code came from someone else.');
});

test('a change that waits says why, and names the setting only where that would have let it in', async (t) => {
  const b = await boot(t),
    { undoing } = b.site,
    asks = async () => (await b.api('/desk/api/changes')).offered[0].asks;
  await waits(b, { code: 'two' });
  assert.deepEqual(await asks(), { off: true });
  const said = (await b.api('/desk/api/changes')).offered[0];
  assert.deepEqual([said.care, said.mind], ['', ''], '“Update all” ticks it');
  await waits(b, { code: 'two', hosts: ['api.example.com'], reasons: { 'api.example.com': 'Gets the figures' } });
  assert.deepEqual(await asks(), { because: 'it asks a new site' });
  undoing.set(E, true);
  assert.deepEqual(await asks(), { because: 'it asks a new site' });
});

test('what a press would have to look at still waits', async (t) => {
  const b = await boot(t),
    { undoing, made, db } = b.site,
    why = async (more, conn = CONN, wary = false) => {
      await waits(b, more);
      const r = await undoing.take(E, b.art, conn, wary);
      assert.equal(version(b), 1, JSON.stringify(r));
      return r.why;
    };
  undoing.set(E, true);
  assert.match(
    await why({ code: 'a', hosts: ['api.example.com'], reasons: { 'api.example.com': 'Gets the figures' } }),
    /asks a new site/,
  );
  assert.match(await why({ code: 'b', hosts: [] }, CONN, true), /outside Hetu/);
  db.prepare('UPDATE desk_made SET given = 1 WHERE id = ?').run(b.art);
  assert.match(await why({ code: 'c' }), /someone else/);
  db.prepare('UPDATE desk_made SET given = 0 WHERE id = ?').run(b.art);
  await waits(b, { code: 'd' });
  db.prepare('UPDATE desk_made_drafts SET seen_at = ? WHERE id = ?').run(Date.now(), b.art);
  assert.match((await undoing.take(E, b.art, CONN)).why, /editor/);
  db.prepare('UPDATE desk_made_drafts SET seen_at = 0 WHERE id = ?').run(b.art);
  assert.equal((await undoing.take(E, b.art, CONN)).version, 2, 'and then it goes in');
  undoing.allOver(E);
  assert.equal(undoing.since(E), 0, 'stopping everything turns it off');
  assert.ok(made.get(E, b.art));
});

test('Revert also brings back what the new version converted, and leaves other data as it is', async (t) => {
  const saves = (type, more = '') =>
      `<script type="hetu/saves">${JSON.stringify({ kind: 'plan', schema: { type: 'object', properties: { stack: { type } }, required: ['stack'] } })}</script><script>${more}</script>`,
    b = await boot(t),
    { made, undoing } = b.site,
    save = (state) => {
      const r = made.keep(E, b.one, {
        ...{ state: JSON.stringify(state), by: 'you', version: version(b), turn: made.turnOf(E, b.one) },
      });
      assert.equal(r.status, 200, r.error);
    },
    has = () => JSON.parse(b.site.db.prepare('SELECT state FROM desk_made_cards WHERE card = ?').get(b.one).state);
  undoing.set(E, true);
  await waits(b, { code: saves('string') });
  await undoing.take(E, b.art, CONN);
  save({ stack: 'mine' });
  await waits(b, { code: `${saves('string')} ` });
  await undoing.take(E, b.art, CONN);
  save({ stack: 'mine, longer' });
  assert.equal((await undoing.revert(E, b.art, { to: 2, version: 3 })).data, undefined);
  assert.deepEqual(has(), { stack: 'mine, longer' }, 'nothing was converted, so what was typed since stays');
  await waits(b, { code: saves('array', 'hetu.convert((x) => ({ stack: [x.stack] }))') });
  await undoing.take(E, b.art, CONN);
  save({ stack: ['mine, longer'] });
  assert.equal((await undoing.revert(E, b.art, { to: 4, version: 5 })).data, 1);
  assert.deepEqual(has(), { stack: 'mine, longer' });
  assert.ok(
    made.savesOf(E, b.one).saves.some((s) => s.code === 5),
    'the converted data is kept as an older save',
  );
});

test('four versions in a row on a card that can change rows: the copy from before the first stays', async () => {
  const db = new DatabaseSync(':memory:'),
    desk = makeDesk({ db }),
    clock = { at: Date.now() },
    now = () => clock.at,
    records = makeRecords({ db, desk, now }),
    made = makeMade({ db, desk, rowsIn: records.count, copyRows: records.snap }),
    newer = makeNewVersions({ db, undoing: {}, made, copies: records.copies, now });
  desk.list(E);
  const { artifact, card } = made.tool(E, 'artifact_make', {
    about: 'A card to test with',
    name: 'Log',
    code: 'one',
    outlets: [{ name: 'log', type: 'text' }],
    board: 'desk',
  });
  const b = desk.list(E).find((x) => x.id === 'desk'),
    { layout } = b;
  layout.panes.push({ id: 'r', app: 'records', title: 'Plants', x: 600, y: 0, w: 360, h: 288 });
  layout.cables.push({ from: card, out: 'log', to: 'r', in: 'changes' });
  const kept = desk.put(E, 'desk', { name: b.name, position: b.position, layout, version: b.version });
  assert.equal(kept.status, 200, JSON.stringify(kept));
  const change = (n) => records.change(E, 'r', { log: [{ n: `${n}`, put: { id: `p${n}`, Name: `Row ${n}` } }] }),
    send = async (code) => {
      const r = await made.tool(E, 'artifact_update', { artifact, from_version: made.get(E, artifact).version, code });
      assert.equal(r.suggested, true, JSON.stringify(r));
      return newer.take(E, artifact, CONN);
    };
  change(1);
  assert.deepEqual(made.rowsFrom(E, artifact), [{ card: 'r', title: 'Plants' }]);
  newer.set(E, true);
  assert.equal((await send('two')).version, 2);
  assert.deepEqual(
    newer.state(E).done,
    [{ id: artifact, version: 2, from: 1, rows: ['Plants'] }],
    'the notice names it',
  );
  for (const n of [3, 4, 5]) {
    change(n);
    assert.match((await send(`code ${n}`)).why, /it can change rows/);
  }
  assert.deepEqual(
    records.copies(E, 'r').copies.map((c) => [c.why, c.n]),
    [['Before version 2 of Log', 1]],
  );
  clock.at += 25 * 3600_000;
  assert.equal((await send('the next day')).version, 3);
});

test('several versions in a row are one row, that goes back to before the first', () => {
  const rows = joined(
    [{ id: 'a', version: 2, from: 1 }],
    [
      { id: 'b', version: 5, from: 4 },
      { id: 'a', version: 3, from: 2 },
    ],
  );
  assert.deepEqual(rows, [
    { id: 'b', version: 5, from: 4 },
    { id: 'a', version: 3, from: 1 },
  ]);
  assert.equal(
    joined([{ id: 'a', version: 2, from: 1 }], [{ id: 'a', version: 9, from: 8 }])[0].from,
    8,
    'others were in between',
  );
});
