// Taking a yes back (Access, desk/custom/access.js): on the server, for code from someone else and for a person's own, and that a yes is for what was on the page.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { makeDesk } from '../../src/boards/desk.js';
import { makeMade } from '../../src/custom/made.js';
import { makeSites } from '../../src/custom/sites.js';
import { reaching } from '../../desk/agents/uses.js';
import { bootAuth } from '../helpers.js';

const E = 'fran@example.com',
  W = 'api.open-meteo.com',
  CODE = `<b>hello</b><script>hetu.fetch('https://${W}/v1')</script>`;
const pane = (id, app, more = {}) => ({ id, app, x: 0, y: 0, w: 480, h: 360, ...more });
function boot() {
  const db = new DatabaseSync(':memory:'),
    clock = { at: Date.UTC(2026, 11, 25) },
    now = () => clock.at;
  const desk = makeDesk({ db, now }),
    made = makeMade({ db, desk, now });
  desk.list(E);
  const put = (...panes) => {
    const b = structuredClone(desk.list(E)[0]);
    b.layout.panes = panes;
    b.layout.cables = [];
    const r = desk.put(E, b.id, b);
    assert.equal(r.status, 200, r.error);
  };
  const bring = (code = CODE) => made.takeIn(E, { name: 'Strange', code, hosts: [W] }).artifact;
  return { db, desk, made, put, bring, clock, of: (id) => made.get(E, id) };
}

test('taking back a stranger’s code holds it everywhere, and a yes that was on its way doesn’t count', async () => {
  const b = boot(),
    one = b.bring(),
    two = b.bring(),
    other = b.bring('<i>other</i>'),
    { stamp } = b.of(one);
  b.put(pane('p1', 'made', { made: one }), pane('p2', 'made', { made: two }), pane('p3', 'made', { made: other }));
  for (const id of [one, two, other]) assert.equal((await b.made.letRun(E, id, b.of(id).stamp)).status, 200);
  assert.equal(b.of(one).ranAt, b.clock.at);
  assert.ok(await b.made.page(E, one, 1));
  assert.deepEqual(b.made.backs(E), {});
  assert.equal(b.made.takeBack(E, one, 'another').status, 409);
  assert.equal(b.made.takeBack(E, 'nope', stamp).status, 404);
  const r = b.made.takeBack(E, one, stamp);
  assert.deepEqual([r.status, r.cards], [200, ['p1', 'p2']], 'every artifact with that code');
  for (const id of [one, two]) {
    assert.ok(b.of(id).held);
    assert.equal(b.of(id).ranAt, undefined);
    assert.equal(await b.made.page(E, id, 1), null);
  }
  assert.ok(!b.of(other).held);
  assert.deepEqual(b.made.backs(E), { [one]: 1, [two]: 1 });
  // Neither an agent nor the editor gets round it.
  assert.equal(b.made.tool(E, 'artifact_make', { name: 'Copy', code: CODE, author: 'claude', conn: 'c' }).status, 200);
  assert.ok(b.made.list(E).find((a) => a.name === 'Copy').held);
  // Pressed before, and still fetching while it was taken back.
  const late = b.made.letRun(E, one, stamp);
  b.made.takeBack(E, one, stamp);
  assert.equal((await late).status, 409);
  assert.ok(b.of(one).held);
  assert.equal((await b.made.letRun(E, one, stamp)).status, 200);
  assert.ok(!b.of(one).held);
  assert.equal(b.of(one).backs, 2, 'what browsers kept from before stays ended');
});

test('taking back one’s own agent’s code holds nothing, and only raises the number', () => {
  const b = boot(),
    { artifact: id } = b.made.tool(E, 'artifact_make', { name: 'Mine', code: '<b>x</b>', author: 'claude', conn: 'c' });
  assert.equal(b.made.takeBack(E, id, b.of(id).stamp).status, 200);
  assert.ok(!b.of(id).held);
  assert.equal(b.of(id).backs, 1);
});

test('a yes is for what was plugged in on the page', () => {
  const b = boot(),
    id = b.bring(),
    l = (cables) => {
      const x = structuredClone(b.desk.list(E)[0]);
      x.layout.panes = [
        pane('n', 'note'),
        pane('s', 'slider'),
        pane('m', 'made', { made: id, ports: { in: [{ name: 'text', type: 'text', label: 'Text' }], out: [] } }),
      ];
      x.layout.cables = cables;
      assert.equal(b.desk.put(E, x.id, x).status, 200);
    };
  l([]);
  assert.equal(b.made.unseen(E, { made: id }, []), false);
  l([{ from: 'n', out: 'text', to: 'm', in: 'text' }]);
  assert.deepEqual(reaching(b.desk.list(E), ['m']), ['n']);
  assert.equal(b.made.unseen(E, { made: id }, []), true);
  assert.equal(b.made.unseen(E, { card: 'm' }, ['n']), false);
  assert.equal(b.made.unseen(E, { card: 'm' }, ['n', 'gone']), false, 'less than was shown is fine');
});

test('an answer that comes after the yes was taken back isn’t handed on', async () => {
  let answer;
  const stamps = { w: 'w1' },
    arts = { w: { hosts: [W], given: true, held: false } };
  const sites = makeSites({
    db: new DatabaseSync(':memory:'),
    art: (e, c) => arts[c] || null,
    stampOf: (e, c) => stamps[c] || null,
    home: 'hetu.example.com',
    site: 'example.com',
    out: () =>
      new Promise((go) => {
        answer = () => go({ status: 200, type: 'text/plain', body: Buffer.from('late') });
      }),
  });
  sites.allow(E, 'w', W, 'w1');
  const r = sites.send(E, { card: 'w', stamp: 'w1', host: W, method: 'GET', path: '/', lean: false });
  await new Promise((go) => setImmediate(go));
  sites.refuseAll(E, ['w']);
  assert.deepEqual(sites.state(E).cards, []);
  answer();
  const got = await r;
  assert.equal(got.status, 403);
  assert.ok(!JSON.stringify(got).includes('late'));
});

test('the ways in need a sign-in', async (t) => {
  const w = await bootAuth(t, { env: { OWNER_EMAILS: E, SIGNIN_EMAILS: '*', APP_HETU_EMAILS: E } });
  assert.equal(
    (await fetch(`${w.base}/desk/api/made/a0000000000000/back`, { method: 'POST', body: '{}' })).status,
    401,
  );
  assert.equal((await fetch(`${w.base}/desk/api/made/backs`)).status, 401);
});
