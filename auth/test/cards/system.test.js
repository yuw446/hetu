import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { makeDesk } from '../../src/boards/desk.js';
import { makeMade } from '../../src/custom/made.js';
import { makeTour } from '../../src/boards/tour.js';
import { graphView } from '../../src/boards/graph.js';
import { MAX_BOARDS, keepLook, migrate } from '../../desk/boards/layout.js';
import { makeMoves } from '../../src/boards/moves.js';
import { SHOWS, SYSTEM, homeOnly, inPlace, systemCards } from '../../desk/cards/system-rules.js';
import { bootAuth, POLICY_ENV } from '../helpers.js';

const me = 'fran@example.com',
  CODE = '<canvas></canvas><script>hetu.mod({ move() { return {}; } });</script>';
function setup() {
  const db = new DatabaseSync(':memory:'),
    desk = makeDesk({ db }),
    made = makeMade({ db, desk });
  desk.system(me);
  return {
    db,
    desk,
    made,
    tool: (name, args) => made.tool(me, name, args),
    sys: () => desk.list(me).find((b) => b.id === SYSTEM),
    save: (b, by) => desk.put(me, b.id, b, by),
  };
}

test('it’s made once, stands last, and stays as it was left', () => {
  const s = setup(),
    b = s.sys();
  assert.deepEqual(
    b.layout.panes.map((p) => p.shows || p.app),
    ['mods', 'performance', 'computers', 'trust', 'ais', 'usage'],
  );
  assert.equal(s.desk.list(me).at(-1).id, SYSTEM);
  assert.equal(b.layout.icon, 'vitals', 'not the gear, which is Settings');
  b.layout.panes = b.layout.panes.slice(0, 1);
  b.layout.deck = b.layout.deck.slice(0, 1);
  assert.equal(s.save(b).status, 200);
  s.desk.system(me);
  assert.equal(s.sys().layout.panes.length, 1, 'closed cards don’t come back');
  assert.equal(s.desk.list(me).filter((x) => x.id === SYSTEM).length, 1);
});

test('its cards don’t lie over each other', () => {
  let n = 0;
  const c = systemCards(() => `p-${n++}`);
  for (const a of c)
    for (const b of c)
      if (a !== b)
        assert.ok(a.x + a.w <= b.x || b.x + b.w <= a.x || a.y + a.h <= b.y || b.y + b.h <= a.y, `${a.id} and ${b.id}`);
});

test('it can’t be deleted or made by a page, and one board of their own stays', () => {
  const s = setup();
  assert.equal(s.desk.remove(me, SYSTEM).status, 400);
  assert.equal(s.desk.remove(me, 'desk').status, 400, 'the last of their own');
  assert.equal(s.desk.list(me).length, 2);
  const fresh = makeDesk({ db: new DatabaseSync(':memory:') });
  fresh.list(me);
  assert.equal(fresh.put(me, SYSTEM, { name: 'System', position: 1, layout: migrate({}) }).status, 400);
});

test('it isn’t made past the most boards', () => {
  const desk = makeDesk({ db: new DatabaseSync(':memory:') });
  desk.list(me);
  for (let i = 1; i < MAX_BOARDS; i++) desk.put(me, `b${i}`, { name: `B${i}`, position: i, layout: migrate({}) });
  desk.system(me);
  assert.equal(desk.list(me).length, MAX_BOARDS);
  assert.ok(!desk.list(me).some((b) => b.id === SYSTEM));
});

test('agents see its name and nothing on it, and can’t change it', () => {
  const s = setup(),
    card = s.sys().layout.panes[0].id,
    before = JSON.stringify(s.sys());
  const got = s.tool('board_get', { board: SYSTEM });
  assert.match(got.board.private, /System board/);
  assert.equal(got.board.cards, undefined);
  assert.ok(!JSON.stringify(got).includes(card));
  const x = s.tool('artifact_make', { name: 'Trail', about: 'A trail', code: CODE, board: 'Desk' });
  for (const [name, args] of [
    ['board_add_card', { board: SYSTEM, kind: 'made', artifact: x.artifact }],
    ['board_remove_card', { board: SYSTEM, card }],
    ['board_set_card', { board: SYSTEM, card, title: 'x' }],
    ['board_card_look', { board: SYSTEM, card, icon: 'gear' }],
    ['board_look', { board: SYSTEM, colour: 'red' }],
    ['card_check', { card }],
  ]) {
    const r = s.tool(name, args);
    assert.ok(r.message, `${name}: ${JSON.stringify(r).slice(0, 200)}`);
  }
  assert.equal(JSON.stringify(s.sys()), before);
  assert.ok(!JSON.stringify(graphView({ desk: s.desk, made: s.made }, me)).includes('"shows"'));
});

test('an agent that names no board never gets it, also when it was changed last', async () => {
  const s = setup(),
    b = s.sys();
  s.db.prepare('UPDATE desk_boards SET updated_at = ? WHERE id = ?').run(Date.now() + 1e6, b.id);
  assert.equal(s.tool('board_get', {}).board.id, 'desk');
  const x = s.tool('artifact_make', { name: 'Trail', about: 'A trail', code: CODE });
  assert.ok(x.artifact, JSON.stringify(x));
  assert.ok(
    s.desk
      .list(me)
      .find((y) => y.id === 'desk')
      .layout.panes.some((p) => p.made === x.artifact),
  );
  const tour = makeTour({ desk: s.desk, limits: { hold: 20, answer: 20 } });
  tour.heard(me);
  tour.tool(me, { about: 'A look' });
  const { id } = tour.heard(me),
    page = 'a'.repeat(24);
  assert.equal(tour.press(me, { page, tour: id, what: 'allow' }).status, 200);
  assert.equal((await tour.next(me, { page, tour: id })).step.board, 'desk');
});

test('a mod moved there keeps its card, an agent can write new code for it, and what it saved stays on the desk', () => {
  const s = setup(),
    x = s.tool('artifact_make', { name: 'Trail', about: 'A trail', code: CODE, board: 'Desk' }),
    desk = s.desk.list(me).find((b) => b.id === 'desk'),
    p = desk.layout.panes.find((y) => y.made === x.artifact);
  const b = s.sys();
  b.layout.panes.push({ ...p, x: 432, y: 336 });
  b.layout.deck.push(p.id);
  assert.equal(s.save(b).status, 200);
  const from = s.desk.list(me).find((y) => y.id === 'desk');
  from.layout.panes = from.layout.panes.filter((y) => y.id !== p.id);
  from.layout.deck = from.layout.deck.filter((y) => y !== p.id);
  assert.equal(s.save(from).status, 200);
  assert.ok(s.desk.privateCards(me).has(p.id));
  assert.equal(s.made.get(me, x.artifact).id, x.artifact);
  const r = s.tool('artifact_update', {
    artifact: x.artifact,
    from_version: 1,
    code: CODE.replace('{}', '{ marks: [] }'),
  });
  assert.equal(r.version, 2, JSON.stringify(r));
  const at = s.sys(),
    back = s.desk.list(me).find((y) => y.id === 'desk'),
    mine = at.layout.panes.find((y) => y.id === p.id);
  at.layout.panes = at.layout.panes.filter((y) => y !== mine);
  at.layout.deck = at.layout.deck.filter((y) => y !== p.id);
  back.layout.panes.push(mine);
  back.layout.deck.push(p.id);
  assert.equal(s.save(at).status, 200);
  assert.equal(s.save(back).status, 200);
  assert.ok(!s.desk.privateCards(me).has(p.id), 'only while it’s there');
});

test('a page from before v46 doesn’t lose what a System card shows', () => {
  const was = migrate({ panes: [{ id: 'p-1', app: 'system', shows: 'performance', x: 0, y: 0, w: 400, h: 300 }] }),
    sent = { ...was, v: 45, panes: was.panes.map(({ shows, ...p }) => p) };
  assert.equal(migrate(keepLook(sent, was)).panes[0].shows, 'performance');
  assert.equal(
    migrate({ panes: [{ id: 'p-1', app: 'system', shows: 'constructor', x: 0, y: 0, w: 400, h: 300 }] }).panes[0].shows,
    undefined,
  );
  assert.ok(Object.values(SHOWS).every((x) => x.name && x.icon));
  assert.ok(inPlace({ id: SYSTEM, position: 0 }, { id: 'b', position: 9 }) > 0);
});

test('the Trusted agents card comes once to a System board from before it, moves nothing, and stays on that board', () => {
  const s = setup(),
    b = s.sys(),
    older = (panes) => {
      s.db.prepare('UPDATE desk_settings SET trust_card = 0').run();
      s.db
        .prepare('UPDATE desk_boards SET layout = ? WHERE id = ?')
        .run(JSON.stringify({ ...b.layout, v: 57, panes, deck: panes.map((p) => p.id) }), SYSTEM);
    };
  const four = b.layout.panes.filter((p) => !homeOnly(p)),
    free = (all) =>
      all.every((a) =>
        all.every((z) => a === z || a.x + a.w <= z.x || z.x + z.w <= a.x || a.y + a.h <= z.y || z.y + z.h <= a.y),
      );
  older(four);
  s.desk.system(me);
  assert.deepEqual(s.sys().layout.panes.slice(0, -1), four);
  assert.ok(homeOnly(s.sys().layout.panes.at(-1)));
  assert.ok(s.sys().layout.deck.includes(s.sys().layout.panes.at(-1).id));
  older([...four, { ...four[0], id: 'p-there', x: 480, y: 360 }]);
  s.desk.system(me);
  const all = s.sys().layout.panes;
  assert.equal(all.length, 7);
  assert.ok(free(all), 'its place was taken, so it’s under them');
  const now = s.sys();
  now.layout.panes = four;
  now.layout.deck = four.map((p) => p.id);
  assert.equal(s.save(now).status, 200);
  s.desk.system(me);
  assert.ok(!s.sys().layout.panes.some(homeOnly), 'closed, it doesn’t come back');
  older([]);
  s.desk.system(me);
  assert.ok(homeOnly(s.sys().layout.panes[0]), 'also on an empty one');
  // On another board it isn't kept, whoever sends it, and a move is refused.
  const card = s.sys().layout.panes[0],
    other = s.desk.list(me).find((x) => x.id === 'desk');
  other.layout.panes.push({ ...card, id: 'p-astray' });
  other.layout.deck.push('p-astray');
  assert.equal(s.save(other).status, 200);
  const desk = s.desk.list(me).find((x) => x.id === 'desk'),
    sys = s.sys();
  assert.ok(!desk.layout.panes.some(homeOnly));
  assert.ok(!desk.layout.deck.includes('p-astray'));
  const r = makeMoves({ db: s.db, desk: s.desk, made: s.made }).move(me, {
    board: SYSTEM,
    version: sys.version,
    cards: [card.id],
    to: 'desk',
    toVersion: desk.version,
  });
  assert.equal(r.status, 400);
  assert.match(r.error, /stays on the System board/);
  assert.ok(s.sys().layout.panes.some(homeOnly));
  // A page from before there was one doesn't know it, and sends it without what it shows.
  sys.layout.v = 57;
  delete sys.layout.panes[0].shows;
  assert.equal(s.save(sys).status, 200);
  assert.ok(homeOnly(s.sys().layout.panes[0]));
  assert.ok(
    !JSON.stringify([
      s.tool('board_get', { board: SYSTEM }),
      s.tool('board_get', { board: 'desk' }),
      graphView({ desk: s.desk, made: s.made }, me),
    ]).includes('trust'),
  );
});

test('only an owner gets it', async (t) => {
  for (const [owners, has] of [
    [me, true],
    ['someone@example.com', false],
  ]) {
    const w = await bootAuth(t, { env: { ...POLICY_ENV, DEV_LOGIN_EMAIL: me, OWNER_EMAILS: owners } });
    await w.call('/login');
    const s = await (await w.call('/desk/api/state')).json();
    assert.equal(
      s.boards.some((b) => b.id === SYSTEM),
      has,
      owners,
    );
  }
});
