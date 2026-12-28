// Which sites the cards of one board may ask (src/custom/board-sites.js): which list wins, what a copy takes along, and who's asked.
import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { boardsOfCards, onBoards, strictness } from '../../desk/custom/board-sites.js';
import { standing, thereOf } from '../../desk/custom/sites.js';
import { migrate } from '../../desk/boards/layout.js';
import { makeDesk } from '../../src/boards/desk.js';
import { makeMoves } from '../../src/boards/moves.js';
import { makeMade } from '../../src/custom/made.js';
import { makeSites } from '../../src/custom/sites.js';
import { makeWay, PAUSED } from '../../src/system/gate.js';
import { FRAN, open, whole } from '../people/whole.js';

const ME = 'fran@example.com',
  W = 'api.example.net',
  X = 'other.example.net';
const pane = (id, app = 'slider', more = {}) => ({ id, app, x: 0, y: 0, w: 480, h: 360, ...more });

function boot() {
  const db = new DatabaseSync(':memory:'),
    desk = makeDesk({ db }),
    went = [],
    always = new Set();
  desk.list(ME);
  const put = (id, panes) => {
    const had = desk.list(ME).find((b) => b.id === id),
      r = desk.put(ME, id, { name: id, position: 1, version: had?.version || 0, layout: { ...migrate({}), panes } });
    assert.equal(r.status, 200, r.error);
  };
  put('one', [pane('w'), pane('s')]);
  put('two', [pane('z')]);
  const ours = { home: 'hetu.example.com', site: 'example.com' };
  const way = makeWay({
    db,
    ...ours,
    blocked: (...a) => sites.closed(...a),
    onBoard: (...a) => sites.boards.no(...a),
  });
  const sites = makeSites({
    ...{ db, desk, way, ...ours },
    art: () => ({ hosts: [W, X], given: false, held: false }),
    stampOf: (e, c) => `${c}1`,
    alone: () => always,
    out: async (r) => (went.push(r.host), { status: 200, type: 'application/json', body: Buffer.from('{}') }),
  });
  desk.onChange((e) => sites.swept(e, () => desk.cardsOn(e)), 'acts');
  const ask = async (card, host = W, method = 'GET') => {
    const r = await sites.send(ME, { card, stamp: `${card}1`, host, method, path: '/', lean: false });
    return r.status === 200 ? 'went' : r.error;
  };
  return { db, desk, put, way, sites, boards: sites.boards, ask, went, always };
}

test('a board as usual changes nothing, and what’s on neither list asks', async () => {
  const { ask, way, boards } = boot();
  assert.deepEqual(boards.state(ME), {});
  assert.match(await ask('w'), /hasn’t been allowed/);
  assert.equal(way.no(ME, W, 'w'), '');
});

test('a board’s own list opens a site to its custom cards for reading, and to no others', async () => {
  const { ask, boards, always, sites } = boot();
  assert.equal(boards.add(ME, 'one', `https://${W}/x`, 'open').status, 200);
  assert.equal(await ask('w'), 'went');
  assert.match(await ask('w', W, 'POST'), /change things/);
  assert.match(await ask('z'), /hasn’t been allowed/, 'another board has none of it');
  assert.match(await ask('w', X), /hasn’t been allowed/);
  always.add('w');
  assert.match(await ask('w'), /hasn’t been allowed/, 'a card that always asks still does');
  always.clear();
  sites.add(ME, W, 'blocked');
  assert.match(await ask('w'), /blocked in Settings/, 'a board can’t open again what Settings blocks');
  assert.equal(boards.add(ME, 'one', W, 'open').status, 400);
  assert.equal(boards.add(ME, 'one', 'erb.example.com', 'open').status, 400, 'nor Hetu itself');
});

test('blocked on a board wins over a yes of the card and over Settings, for every kind of card', async () => {
  const { ask, boards, sites, way } = boot();
  sites.allow(ME, 'w', W, 'w1');
  sites.allow(ME, 'z', W, 'z1');
  assert.equal(await ask('w'), 'went');
  boards.add(ME, 'one', 'example.net', 'blocked');
  assert.match(await ask('w'), /blocked on this board/, 'a name blocks those under it');
  assert.match(way.no(ME, W, 'w'), /blocked on this board/);
  assert.equal(sites.allow(ME, 's', W, 's1').status, 403);
  assert.equal(await ask('z'), 'went', 'only there');
  assert.equal(boards.add(ME, 'one', W, 'open').status, 400);
});

test('“Only listed” refuses the rest, “None” all of it, whatever was allowed, and a pause goes first', async () => {
  const { ask, boards, sites, way } = boot();
  sites.setMode(ME, 'any');
  assert.equal(await ask('w', X), 'went');
  assert.equal(boards.setWay(ME, 'one', 'listed', [W]).status, 200);
  assert.equal(await ask('w'), 'went');
  assert.match(await ask('w', X), /isn’t on this board’s list/);
  boards.setWay(ME, 'one', 'none');
  sites.allow(ME, 'w', W, 'w1');
  assert.match(await ask('w'), /ask nothing on the internet/);
  assert.match(way.no(ME, W, 'w'), /ask nothing/);
  way.pause(ME, true);
  assert.equal(way.no(ME, W, 'w'), PAUSED);
  assert.equal(boards.setWay(ME, 'one', 'all').status, 400);
  assert.equal(boards.setWay(ME, 'gone', 'none').status, 404);
  assert.equal(boards.setWay(ME, 'one', 'listed', [W, 'hetu.example.com']).status, 400);
  assert.equal(boards.wayOf(ME, 'one'), 'none', 'all of it or nothing');
});

test('a yes that was taken away while a site was asked gives no answer', async () => {
  const b = boot();
  b.boards.add(ME, 'one', W, 'open');
  b.went.push = () => b.boards.setWay(ME, 'one', 'none');
  assert.match(await b.ask('w'), /taken back/);
});

test('of several boards the strictest counts: a board that has another as a card, or runs it', async () => {
  const { ask, boards, put } = boot();
  put('two', [pane('z'), pane('f', 'folder', { board: 'one', title: 'One' })]);
  boards.add(ME, 'one', W, 'open');
  assert.match(await ask('w'), /hasn’t been allowed/, 'the outer one leaves it to a question');
  boards.add(ME, 'two', W, 'open');
  assert.equal(await ask('w'), 'went');
  boards.setWay(ME, 'two', 'none');
  assert.match(await ask('w'), /ask nothing/);
  const loop = [
    { id: 'a', layout: { panes: [{ id: '1', board: 'b' }] } },
    { id: 'b', layout: { panes: [{ id: '2', board: 'a' }] } },
  ];
  assert.deepEqual(boardsOfCards(loop).get('1').sort(), ['a', 'b'], 'and it ends');
  assert.equal(
    onBoards(['a'], W, () => ({ way: 'later', open: [W], blocked: [] })),
    'none',
    'a way it doesn’t know',
  );
  assert.ok(strictness('later') > strictness('none'));
});

test('a card that moves goes by its new board. An agent takes none off a board that’s stricter than usual', () => {
  const { db, desk, boards, way } = boot(),
    moves = makeMoves({ db, desk, made: makeMade({ db, desk }), strict: boards.strict }),
    v = (id) => desk.list(ME).find((b) => b.id === id).version,
    go = (by) => moves.move(ME, { board: 'one', to: 'two', cards: ['w'], version: v('one'), toVersion: v('two') }, by);
  boards.add(ME, 'one', W, 'blocked');
  assert.equal(go('claude').status, 400);
  assert.match(way.no(ME, W, 'w'), /blocked/);
  const r = go('you');
  assert.equal(r.status, 200, r.error);
  assert.equal(way.no(ME, W, 'w'), '');
});

test('an agent gets no card out from under a stricter board, not by a board inside it either', () => {
  const { db, desk, boards, way, put } = boot(),
    moves = makeMoves({ db, desk, made: makeMade({ db, desk }), strict: boards.strict }),
    v = (id) => desk.list(ME).find((b) => b.id === id).version,
    holder = (id, board) => pane(id, 'folder', { board, title: 'Inner' });
  put('free', []);
  put('two', [pane('z'), holder('f', 'one'), pane('c', 'chain')]);
  desk.lastLook(boards.parts);
  const change = (fn) => desk.change(ME, 'two', fn),
    off = (l) => {
      l.panes = l.panes.filter((p) => p.id !== 'f');
    };
  boards.setWay(ME, 'two', 'none');
  assert.match(way.no(ME, W, 'w'), /ask nothing/);
  const body = { board: 'one', to: 'free', cards: ['w'], version: v('one'), toVersion: v('free') };
  assert.match(moves.move(ME, body, 'claude').error, /only Fran moves/, 'the inner one is as usual, the outer isn’t');
  assert.match(change(off).error, /only Fran takes a board off/);
  assert.match(
    change((l) => {
      l.panes.find((p) => p.id === 'f').board = 'free';
    }).error,
    /only Fran takes a board off/,
    'nor by pointing its card elsewhere',
  );
  assert.equal(
    change((l) => {
      l.panes = l.panes.filter((p) => p.id !== 'z');
    }).status,
    200,
    'another card goes as before',
  );
  assert.match(way.no(ME, W, 'w'), /ask nothing/);
  boards.setWay(ME, 'two', 'usual');
  assert.equal(change(off).status, 200, 'and with a board as usual, that one too');
});

test('a closed board keeps its lists, and a deleted one’s go with it', () => {
  const { desk, boards, db } = boot();
  boards.setWay(ME, 'two', 'listed', [W]);
  desk.close(ME, 'two');
  assert.equal(boards.wayOf(ME, 'two'), 'listed');
  desk.openAgain(ME, 'two');
  assert.deepEqual(boards.said(ME, 'two'), { way: 'listed', open: [W], blocked: [] });
  desk.remove(ME, 'two');
  assert.equal(db.prepare('SELECT COUNT(*) n FROM desk_board_sites').get().n, 0);
  assert.equal(boards.wayOf(ME, 'two'), 'usual');
});

test('the desk shows what the server decides', async () => {
  const { ask, boards, sites, desk } = boot();
  const shown = (card, host = W) => {
    const now = { ...sites.state(ME), boards: boards.state(ME) },
      there = thereOf(now, host, card, desk.look(ME));
    return standing(now, host, { id: card, stamp: `${card}1`, lean: false }, false, there);
  };
  const both = async (card, host) => [shown(card, host), await ask(card, host)];
  assert.equal(shown('w'), 'ask');
  boards.add(ME, 'one', W, 'open');
  assert.deepEqual(await both('w'), ['open', 'went']);
  boards.setWay(ME, 'one', 'listed');
  assert.equal(shown('w', X), 'unlisted');
  boards.add(ME, 'one', X, 'blocked');
  assert.equal(shown('w', X), 'shut');
  boards.setWay(ME, 'one', 'none');
  assert.equal(shown('w'), 'none');
  sites.add(ME, W, 'blocked');
  assert.equal(shown('z'), 'blocked');
});

test('over the desk’s addresses: loosening needs a check, tightening none, and a copy into Work takes the setting and the blocked ones', async (t) => {
  const w = await whole(t),
    { call, desk, db } = w;
  await open(call, 'work');
  await open(call, 'personal');
  const r = desk.put(FRAN, 'src', {
    name: 'Src',
    version: 0,
    layout: { ...migrate({}), panes: [pane('s1')], cables: [] },
  });
  assert.equal(r.status, 200, r.error);
  const go = async (method, at, body) => {
    const r = await call(`/desk/api/sites/boards/src/${at}`, { method, body });
    return { status: r.status, ...(await r.json().catch(() => ({}))) };
  };
  assert.equal((await go('PUT', 'way', { way: 'listed' })).status, 200);
  assert.equal((await go('POST', 'blocked', { host: X })).status, 200);
  assert.equal((await go('POST', 'blocked', { host: 'no' })).status, 400);
  assert.equal((await go('PUT', 'way', { way: 'any' })).status, 400);
  assert.equal((await go('GET', 'way')).status, 404);
  const now = await (await call('/desk/api/sites')).json();
  assert.deepEqual(now.boards, { src: { way: 'listed', open: [], blocked: [X] } });
  await go('POST', 'open', { host: W });
  const said = await (await call('/desk/api/boards/src/file')).json();
  assert.equal(said.doc.boards[0].sites, 'listed');
  assert.doesNotMatch(JSON.stringify(said.doc), /example\.net/, 'no list leaves in a file');
  const { stamp } = await (await call('/desk/api/boards/src/work')).json(),
    copy = await call('/desk/api/boards/src/work', { method: 'POST', body: { stamp } });
  assert.equal(copy.status, 200, JSON.stringify(await copy.json()));
  const theirs = db.prepare('SELECT kind, host FROM desk_board_sites WHERE email LIKE ?').all('space:%');
  assert.deepEqual(
    theirs.map((x) => ({ ...x })),
    [{ kind: 'blocked', host: X }],
  );
  assert.equal(db.prepare('SELECT way FROM desk_board_ways WHERE email LIKE ?').get('space:%').way, 'listed');
});
