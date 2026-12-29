// The list of what Fran allowed, and taking one yes back (src/agents/allowed.js). Every kind there is has a yes made here, so a new one can't be left out.
import test from 'node:test';
import assert from 'node:assert/strict';
import { grouped } from '../../desk/agents/allowed.js';
import { migrate } from '../../desk/boards/layout.js';
import { KEY_IN, KEY_OUT } from '../../desk/cords/patch.js';
import { okKey, tickKey, yesesHere } from '../../desk/custom/allowed-here.js';
import { makeMoreRuns } from '../../src/agents/ai-more.js';
import { KINDS, makeAllowed } from '../../src/agents/allowed.js';
import { makeTravel } from '../../src/system/travel.js';
import { stampOf } from '../../src/agents/app-gate.js';
import { makeBoardOffers } from '../../src/agents/board-offers.js';
import { makeRoutines } from '../../src/agents/routines.js';
import { makeHarmless } from '../../src/agents/harmless.js';
import { makeLeave } from '../../src/agents/leave.js';
import { makeUses } from '../../src/agents/uses.js';
import { makeLoans } from '../../src/system/loans.js';
import { makeCalls } from '../../src/cards/api-calls.js';
import { makeWeb } from '../../src/cards/web.js';
import { makeBrowsers } from '../../src/cards/browsers.js';
import { makeSites } from '../../src/custom/sites.js';
import { oldSave, GRAPH, POLICY_ENV, bootAuth } from '../helpers.js';

const FRAN = 'fran@example.com',
  HOST = 'api.open-meteo.com',
  APP = 'a-0123456789abcdef',
  KEY = 'sk-ant-api03-not-a-real-key-7788';
const pane = (id, app, i, more = {}) => ({ id, app, x: i * 700, y: 0, w: 480, h: 360, ...more }),
  text = [{ name: 'in', type: 'text', label: 'In' }];

async function world(t) {
  const log = [],
    trail = {
      act: (x) => (log.push(x), '1'),
      tell: (x) => void log.push(x),
      look() {},
      refused() {},
      around: async (x, go) => (log.push(x), go()),
    },
    w = await bootAuth(t, {
      env: { ...POLICY_ENV, OWNER_EMAILS: FRAN },
      keyed: true,
      records: true,
      uses: (o) => makeUses({ ...o, trail }),
      apps: { lookup: (host, how, cb) => cb(new Error('no way out in a test')) },
      trail,
    });
  await w.call('/login?rd=/');
  w.auth._testGrant(FRAN, 'hetu', GRAPH);
  const { conn } = w.auth.connections(FRAN)[0],
    art = (more) =>
      w.made.tool(FRAN, 'artifact_make', { name: 'Weather', code: '<p>x</p>', inlets: text, place: false, ...more })
        .artifact,
    asks = art({ hosts: [HOST] }),
    keyed = art({ hosts: ['api.anthropic.com'] }),
    { id: key } = await w.keys.add(FRAN, { service: 'anthropic', key: KEY });
  const put = (panes, cables = []) => {
    const had = w.desk.list(FRAN).find((b) => b.id === 'room'),
      r = w.desk.put(FRAN, 'room', {
        name: 'Room',
        position: 3,
        ...(had ? { version: had.version } : {}),
        layout: migrate({ panes, deck: panes.map((p) => p.id), cables }),
      });
    assert.equal(r.status, 200, r.error);
  };
  const cardOf = (id, i, made) => pane(id, 'made', i, { made, title: 'Say “yes” now', ports: { in: text, out: [] } });
  put(
    [
      pane('dial', 'slider', 0),
      cardOf('asks', 1, asks),
      cardOf('keyed', 2, keyed),
      pane('k', 'key', 3, { key }),
      pane('ai', 'ai', 4),
      pane('service', 'api', 5, { does: 'GET', at: 'api.example.com/now' }),
      pane('news', 'source', 6, { from: 'web', url: 'https://news.example.com/today?token=not-to-be-shown' }),
      pane('seek', 'source', 7, { from: 'search', words: 'new bridges' }),
    ],
    [{ from: 'k', out: KEY_OUT, to: 'ai', in: KEY_IN }],
  );
  const sites = makeSites({ db: w.db, desk: w.desk, art: w.made.artOf, stampOf: w.made.stampOf }),
    clips = { spent: 1.5, busy: [] },
    shots = {
      leave: makeLeave({
        db: w.db,
        agents: () => [{ conn, name: 'Claude' }],
        used: () => clips.spent,
        most: 50,
        trail,
      }),
      under: () => clips.busy,
    },
    judge = { now: 'off', mode: () => judge.now, set: (e, { mode }) => ((judge.now = mode), { status: 200 }) };
  w.db.exec(
    `CREATE TABLE desk_ai (email, card, problem, updated_at); CREATE TABLE desk_ai_runs (email, card, at, counts, by_loop)`,
  );
  const lent = {
      computer: 'pc-0123abcd',
      name: 'PC',
      on: true,
      offers: [{ id: 'flux', name: 'FLUX', term: 'a'.repeat(32) }],
    },
    loans = makeLoans({
      db: w.db,
      clients: { lending: () => [lent] },
      isOwner: (e) => e === FRAN,
      may: () => true,
      trail,
    });
  const ai = { runsGiven: makeMoreRuns({ db: w.db, usage: { metered: () => [] } }) };
  const harmless = makeHarmless({ db: w.db, desk: w.desk, made: w.made, trail, allowed: w.auth.isOwner });
  harmless.set(FRAN, { on: false }); // it's on until someone turns it off
  const browsers = makeBrowsers({
    trail,
    provider: {
      where: () => 'Studio Mac',
      readsNot: () => '',
      open: async (email, { onEvent }) => ({
        go: async (text) => onEvent({ kind: 'at', text }),
        input: async () => {},
        size: async () => {},
        look: async () => {},
        close: async () => {},
      }),
    },
  });
  t.after(browsers.close);
  const PC = { id: 'pc-0a1b2c3d', name: 'Studio Mac', on: true, email: FRAN };
  w.db.exec('CREATE TABLE IF NOT EXISTS desk_computers (id TEXT PRIMARY KEY)');
  w.db.prepare('INSERT INTO desk_computers (id) VALUES (?)').run(PC.id);
  const travel = makeTravel({
    db: w.db,
    clients: { hears: () => {}, computers: (e) => (e === FRAN ? [PC] : []), tellOne: () => false },
    keysOf: () => ({ passkeys: [] }),
    trail,
  });
  browsers.travel = travel;
  const routines = makeRoutines({
    ...{ db: w.db, desk: w.desk, made: w.made, trail, may: (e) => e === FRAN },
    clients: {
      agentFor: () => ({ id: 'mac/claude', computer: 'mac', name: 'Mac', on: true, alone: true }),
      agents: () => [],
    },
  });
  const hetu = {
      ...w,
      harmless,
      browsers,
      routines,
      apps: w.linked,
      sites,
      shots,
      judge,
      calls: makeCalls({ db: w.db, desk: w.desk, trail }),
      webbed: makeWeb({
        ...{ db: w.db, desk: w.desk, auth: w.auth, keys: w.keys, sites, trail },
        way: { no: () => '' },
        ours: { home: 'hetu.example.org', site: 'example.org' },
        askOf: () => '',
        tokenFor: () => '',
      }),
      ai,
      clients: { loans },
      trail,
      agent: {
        offers: makeBoardOffers({
          ...{ db: w.db, desk: w.desk, made: w.made, talks: w.talks, halted: { at: () => 0 }, trail },
          clients: { has: () => true, agentFor: () => ({ computer: 'mac' }), agents: () => [] },
        }),
      },
    },
    allowed = makeAllowed(hetu);
  /** One yes of each kind, given the way it's given on the desk where that's short. */
  const give = {
    routine() {
      const { id } = routines.act(FRAN, {
        ...{ do: 'save', name: 'Tidy', words: 'Tidy the tabs' },
        ...{ often: 'day', time: '08:00', tz: 'UTC' },
      });
      return routines.act(FRAN, { do: 'on', id });
    },
    trust: () => w.trust.give(FRAN, conn),
    clips: () => shots.leave.give(FRAN, { conn, most: 5, hours: 1 }),
    yolo: () => w.linked.yolo(FRAN, true),
    'app-skip': () => w.linked.setSkips(FRAN, APP, true),
    // A session begins when the tool is used after a yes, whether or not the app answers.
    async 'app-session'() {
      await w.linked.tool(FRAN, 'app_use', { tool: `${APP}/tidy`, input: {} }, { conn });
      const [q] = w.linked.asks(FRAN),
        r = w.linked.answer(FRAN, { id: q.id, yes: true, session: true });
      while (!w.linked.sessions(FRAN).length) await new Promise((go) => setTimeout(go, 5));
      return r;
    },
    'app-change': () => w.linked.letChange(FRAN, APP, conn, true),
    app() {
      const shape = { name: 'tidy', inputSchema: { type: 'object' }, annotations: { destructiveHint: false } };
      w.db.exec(`INSERT INTO desk_apps (id, email, kind, name, url, how, header, place, state, at, used, looked)
        VALUES ('${APP}', '${FRAN}', 'custom', 'Pantry', 'https://app.example.net/mcp', 'none', '', '', 'on', 1, 1, ${Date.now()});
        INSERT INTO desk_app_tools (app, tool, stamp, shape, state) VALUES ('${APP}', 'tidy', '${stampOf(shape)}', '${JSON.stringify(shape)}', 'on');
        INSERT INTO desk_app_lets (app, conn, at) VALUES ('${APP}', '${conn}', 5)`);
    },
    'gate-auto': () => w.boardGate.set(FRAN, { conn, auto: true }),
    'board-users'() {
      w.boardGate.set(FRAN, { on: true });
      return w.boardGate.users.set(FRAN, { board: 'room', who: 'agents', level: 'edit' });
    },
    'chat-reader': () => w.boardGate.users.readers.set(FRAN, { board: 'room', conn, on: true }),
    'board-people': () => w.boardPeople.set(FRAN, { board: 'room', who: 'visitors', level: 'edit' }),
    'board-auto': () => hetu.agent.offers.allow(FRAN, true),
    access() {
      const refusal = w.access.refused(FRAN, conn, { rule: 'place', board: 'room', kind: 'happen' }),
        q = w.access.tool(FRAN, { refusal, why: 'For the show' }, conn);
      return w.asks.answer(FRAN, { id: q.asked, yes: true });
    },
    files() {
      w.fetchers.ask(FRAN, conn);
      return w.asks.answer(FRAN, { id: w.asks.list(FRAN).find((x) => /fetch files/.test(x.asks)).id, yes: true }, true);
    },
    history() {
      const { made } = w.desk
        .look(FRAN)
        .flatMap((b) => b.layout.panes)
        .find((p) => p.id === 'asks');
      oldSave(w.db, { email: FRAN, card: 'asks', made });
      return w.histories.set(FRAN, 'asks', { conn, on: true, up_to: Date.now() });
    },
    use() {
      const s = w.uses.state(FRAN, 'room').tools.dial;
      return w.uses.set(FRAN, 'dial', { on: true, name: s.name, about: s.about, seen: s.stamp });
    },
    travel: () => travel.offered(PC, { ready: true, until: '2099-01-04' }) && null,
    'new-versions': () => w.undoing.set(FRAN, true),
    loan: () =>
      loans.lend(FRAN, {
        computer: lent.computer,
        model: 'flux',
        to: 'ana@example.com',
        called: 'Ana',
        most: 10,
        adds: true,
      }),
    judge: () => judge.set(FRAN, { mode: 'decide' }),
    harmless: () => harmless.set(FRAN, { on: true }),
    more: () => w.db.prepare('INSERT INTO more_given VALUES (?, ?, 5, ?)').run(FRAN, 'boards', Date.now()),
    runs: () => ai.runsGiven.give(FRAN),
    async code() {
      const { artifact } = w.made.takeIn(FRAN, { name: 'Stranger', code: '<p>theirs</p>' });
      return w.made.letRun(FRAN, artifact, w.made.get(FRAN, artifact).stamp);
    },
    site: () => sites.allow(FRAN, 'asks', HOST, w.made.stampOf(FRAN, 'asks')),
    api: () => hetu.calls.allow(FRAN, 'service', 'as it was shown'),
    web: () => hetu.webbed.pages.allow(FRAN, 'news', 'https://news.example.com/today?token=not-to-be-shown'),
    search: () => hetu.webbed.searches.source.allow(FRAN, 'seek', 'new bridges'),
    sites: () => sites.setMode(FRAN, 'any'),
    'board-sites': () => sites.boards.add(FRAN, 'room', 'board.example.org', 'open'),
    key: () => w.keys.allow(FRAN, key, 'keyed', { title: 'x', stamp: w.made.stampOf(FRAN, 'keyed') }),
    cord: () => w.gate.allow(FRAN, 'room', { via: 'k', card: 'ai', key }, 'api.anthropic.com'),
    room: () => w.made.room.give(FRAN, 'asks', 3, asks),
    async page() {
      await browsers.act(FRAN, 'web', { do: 'open', url: 'https://shop.example/a' }, () => true);
      await new Promise((go) => setTimeout(go, 5));
      return browsers.act(FRAN, 'web', { do: 'let', on: true, host: 'shop.example' }, () => true);
    },
  };
  return { ...w, conn, log, allowed, give, clips, sites, shots, put, cardOf, asks, key, hetu };
}
const all = async (w) => {
  // From the last: an agent uses an app before it changes things there.
  for (const [kind, go] of Object.entries(w.give).reverse()) {
    const r = await go();
    assert.ok(!r?.status || r.status === 200, `${kind}: ${r?.error}`);
  }
};

test('every kind of yes is on the list, once, and nothing secret is', async (t) => {
  const w = await world(t);
  assert.deepEqual(await w.allowed.list(FRAN), { rows: [], lost: [] });
  assert.deepEqual(Object.keys(w.give).sort(), Object.keys(KINDS).sort(), 'a kind without a yes here isn’t tried');
  await all(w);
  const { rows, lost } = await w.allowed.list(FRAN);
  assert.deepEqual(lost, []);
  assert.deepEqual(rows.map((r) => r.kind).sort(), Object.keys(KINDS).sort());
  for (const r of rows) assert.ok(r.what && r.id && /^[\w-]{22}$/.test(r.stamp), r.kind);
  const said = JSON.stringify(rows);
  // Not inside a time or an id, where these four digits come by chance.
  assert.doesNotMatch(said, /sk-ant|(?<!\w)7788(?!\w)/, 'no key, nor its end');
  assert.doesNotMatch(said, /not-to-be-shown/, 'nor what an address carries');
  assert.doesNotMatch(
    said,
    new RegExp(w.made.stampOf(FRAN, 'asks')),
    'no stamp of code, which would let a page say yes',
  );
  assert.equal(rows.find((r) => r.kind === 'site').card.name, 'Say “yes” now');
  assert.deepEqual((await w.allowed.list('ana@example.com')).rows, []);
});

test('Take back ends that one yes and no other, for every kind', async (t) => {
  const w = await world(t);
  await all(w);
  for (const kind of Object.keys(KINDS).filter((k) => k !== 'code')) {
    const before = (await w.allowed.list(FRAN)).rows,
      row = before.find((r) => r.kind === kind);
    assert.ok(row, kind);
    assert.equal((await w.allowed.back(FRAN, { ...row, stamp: 'x'.repeat(22) })).status, 409, `${kind}: another stamp`);
    assert.equal((await w.allowed.back('ana@example.com', row)).status, 409, `${kind}: another person`);
    assert.equal((await w.allowed.list(FRAN)).rows.length, before.length, `${kind}: nothing ended by those`);
    const n = w.log.length,
      r = await w.allowed.back(FRAN, row);
    assert.deepEqual([r.status, r.gone, r.still], [200, true, false], `${kind}: ${r.error}`);
    assert.deepEqual(
      r.rows.map((x) => x.kind),
      before.filter((x) => x !== row).map((x) => x.kind),
      `${kind}: only that one`,
    );
    assert.ok(w.log.length > n, `${kind}: it’s in the log`);
    assert.equal((await w.allowed.back(FRAN, row)).status, 409, `${kind}: once`);
  }
  assert.equal((await w.allowed.back(FRAN, { kind: 'constructor', id: 'x', stamp: 'x' })).status, 404);
  assert.equal((await w.allowed.back(FRAN, null)).status, 404);
});

test('connected apps: taking back the app, or changing things there, ends what stands on it', async (t) => {
  const w = await world(t),
    apps = async () => (await w.allowed.list(FRAN)).rows.map((r) => r.kind),
    take = async (kind) =>
      w.allowed.back(
        FRAN,
        (await w.allowed.list(FRAN)).rows.find((r) => r.kind === kind),
      );
  for (const k of ['app', 'app-change', 'app-session', 'yolo']) await w.give[k]();
  assert.deepEqual(await apps(), ['yolo', 'app-session', 'app-change', 'app']);
  assert.equal((await take('app-change')).gone, true);
  assert.deepEqual(await apps(), ['yolo', 'app']);
  await w.give['app-change']();
  assert.equal((await take('app')).gone, true);
  assert.deepEqual(await apps(), ['yolo']);
});

test('connected apps: a pause ends the session, and signing out YOLO mode and going ahead too', async (t) => {
  const w = await world(t),
    apps = async () => (await w.allowed.list(FRAN)).rows.map((r) => r.kind);
  for (const k of ['app', 'app-change', 'app-session', 'yolo', 'app-skip']) await w.give[k]();
  w.rules.set(FRAN, w.conn, { paused: true });
  assert.deepEqual(await apps(), ['yolo', 'app-skip', 'app-change', 'app']);
  await w.call('/logout', { method: 'POST', form: {}, headers: { origin: w.base } });
  assert.deepEqual(await apps(), ['app-change', 'app']);
});

test('connected apps: when they can’t be reached, the list says it isn’t whole', async (t) => {
  const w = await world(t);
  t.mock.method(console, 'error', () => {});
  await w.give.trust();
  const { rows, lost } = await makeAllowed({
    ...w.hetu,
    apps: { allowed: () => Promise.reject(new Error('away')) },
  }).list(FRAN);
  assert.deepEqual(
    [rows.map((r) => r.kind), lost],
    [['trust'], ['yolo', 'app-skip', 'app-session', 'app-change', 'app']],
  );
});

test('someone else’s code is held again', async (t) => {
  const w = await world(t);
  await w.give.code();
  const [row] = (await w.allowed.list(FRAN)).rows;
  assert.equal((await w.allowed.back(FRAN, row)).gone, true);
  assert.equal(w.made.get(FRAN, row.id).held, true);
});

test('a yes that a use wouldn’t take isn’t on the list', async (t) => {
  const w = await world(t);
  await all(w);
  w.made.tool(FRAN, 'artifact_update', { artifact: w.asks, from_version: 1, code: '<p>new</p>' });
  const kinds = async () => (await w.allowed.list(FRAN)).rows.map((r) => r.kind);
  assert.ok(!(await kinds()).includes('site'), 'its code is another');
  assert.ok((await kinds()).includes('key'));
  w.rules.set(FRAN, w.conn, { paused: true });
  assert.deepEqual(
    (await kinds()).filter((k) => ['trust', 'access'].includes(k)),
    [],
    'a pause ends these',
  );
});

test('what still runs after its yes says so, and can’t be taken back twice', async (t) => {
  const w = await world(t);
  await w.give.clips();
  const [row] = (await w.allowed.list(FRAN)).rows;
  w.clips.busy = [row.id];
  assert.match((await w.allowed.list(FRAN)).rows[0].says, /being made now/);
  const r = await w.allowed.back(FRAN, row);
  assert.deepEqual([r.gone, r.still, r.rows[0].over], [true, true, true]);
  assert.equal((await w.allowed.back(FRAN, r.rows[0])).status, 409);
  w.clips.busy = [];
  assert.deepEqual((await w.allowed.list(FRAN)).rows, []);
});

test('a store that can’t be read is named, so the list doesn’t look whole', async (t) => {
  const w = await world(t);
  await w.give.trust();
  t.mock.method(console, 'error', () => {});
  w.hetu.gate = null;
  const list = await makeAllowed({
    ...w.hetu,
    sites: {
      state() {
        throw new Error('no');
      },
    },
  }).list(FRAN);
  assert.deepEqual([list.rows.map((r) => r.kind), list.lost], [['trust'], ['site', 'sites']]);
});

test('through the desk: signed in, from the desk’s own page', async (t) => {
  const w = await world(t);
  await w.give.trust();
  const get = async () => (await w.call('/desk/api/allowed')).json(),
    [row] = (await get()).rows;
  assert.equal(row.ai.conn, w.conn);
  const back = (origin) => w.call('/desk/api/allowed/back', { method: 'POST', body: row, headers: { origin } });
  assert.equal((await back('https://elsewhere.example')).status, 403);
  assert.equal((await get()).rows.length, 1);
  assert.equal((await back(w.base)).status, 200);
  assert.deepEqual((await get()).rows, []);
  w.jar.clear();
  assert.equal((await w.call('/desk/api/allowed')).status, 401);
});

/** A browser's storage, as far as the list reads it. */
const disk = (all) => ({ length: Object.keys(all).length, key: (i) => Object.keys(all)[i], getItem: (k) => all[k] });

test('this browser’s own: a yes to code counts only for as often as it was taken back', () => {
  const kept = disk({
    [okKey('m1', 3)]: '1',
    [okKey('m1', 4)]: 't',
    [okKey('m2', 1)]: '1',
    [okKey('m3', 1, 2)]: 't',
    [tickKey('c1')]: '{"stamp":"s","notes":["n1","n2"]}',
    [tickKey('c2')]: '{"stamp":"s","notes":[]}',
    [tickKey('c3')]: 'broken',
    'hetu-made-start:c1': '1',
  });
  assert.deepEqual(yesesHere(kept, { m2: 1, m3: 2 }), [
    { kind: 'opens', id: 'm1', by: '1' },
    { kind: 'opens', id: 'm3', by: 't' },
    { kind: 'ticks', id: 'c1', n: 2 },
  ]);
});

test('rows stand under who has the yes: AIs, cards, the rest, and this browser last', () => {
  const groups = grouped(
    [
      { kind: 'runs', what: 'r' },
      { kind: 'site', what: 's', card: { id: 'a', name: 'Tides', on: 'Sea' } },
      { kind: 'trust', what: 't', ai: { conn: 'c-1', name: 'Claude' } },
      { kind: 'use', what: 'u', card: { id: 'a', name: 'Tides', on: 'Sea' }, by: { id: 'b', name: '' } },
    ],
    [{ kind: 'opens', id: 'm1', by: '1' }],
    () => 'Clock',
  );
  assert.deepEqual(
    groups.map((g) => [g.name, g.rows.map((r) => r.what)]),
    [
      ['Claude', ['t']],
      ['Tides', ['s', 'Is used by the card “A card that’s closed”']],
      ['Everything else', ['r']],
      ['Only in this browser', ['“Clock” opens its code']],
    ],
  );
});
