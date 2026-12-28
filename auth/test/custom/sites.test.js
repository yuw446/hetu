// Sites a custom card asks without a key: who may, by which of the three choices, and what goes out.
import crypto from 'node:crypto';
import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { makeSites, siteIn } from '../../src/custom/sites.js';
import { standing } from '../../desk/custom/sites.js';
import { makeDesk } from '../../src/boards/desk.js';
import { LAYOUT_VERSION } from '../../desk/boards/layout.js';
import { makeMade } from '../../src/custom/made.js';
import { makeRecords } from '../../src/cards/records.js';
import { bootAuth } from '../helpers.js';

const ME = 'fran@example.com',
  W = 'api.open-meteo.com';
function boot({ limits, alone = () => new Set(), out } = {}) {
  const arts = {
      w: { hosts: [W], given: false, held: false },
      s: { hosts: [W], given: true, held: false },
      h: { hosts: [W], given: true, held: true },
      o: { hosts: ['hetu.example.com', 'erb.example.com'], given: false, held: false },
    },
    stamps = { w: 'w1', s: 's1', h: 'h1', o: 'o1' },
    went = [],
    log = [];
  const trail = {
    act: (e) => {
      log.push(e);
      return e.id ?? 1;
    },
    tell: (e) => log.push(e),
  };
  const sites = makeSites({
    db: new DatabaseSync(':memory:'),
    art: (e, c) => arts[c] || null,
    stampOf: (e, c) => stamps[c] || null,
    home: 'hetu.example.com',
    site: 'example.com',
    alone,
    trail,
    ...(limits ? { limits } : {}),
    out:
      out ||
      (async (r, more) => {
        went.push({ ...r, more });
        return { status: 200, type: 'application/json', body: Buffer.from('{"t":3}') };
      }),
  });
  const ask = (card, more = {}) =>
    sites.send(ME, {
      card,
      stamp: stamps[card],
      host: W,
      method: 'GET',
      path: '/v1/forecast?q=1',
      lean: false,
      ...more,
    });
  return { sites, arts, stamps, went, log, ask };
}

test('each card asks: a yes is for one card, one site and its code', async () => {
  const { sites, stamps, went, ask, arts } = boot();
  assert.equal(sites.state(ME).mode, 'each');
  assert.equal((await ask('w')).status, 403);
  assert.equal(sites.allow(ME, 'w', W, 'old').status, 409);
  assert.equal(sites.allow(ME, 'w', 'evil.com', 'w1').status, 403);
  assert.equal(sites.allow(ME, 'w', W, 'w1').status, 200);
  assert.deepEqual((await ask('w')).reply, { status: 200, type: 'application/json', body: '{"t":3}' });
  assert.equal(went.length, 1);
  assert.equal((await ask('s')).status, 403, 'another card has none of it');
  // A site on the list for all counts only once that's chosen.
  sites.add(ME, W, 'open');
  assert.equal((await ask('s')).status, 403);
  stamps.w = 'w2';
  assert.equal((await ask('w')).status, 403, 'new code asks again');
  assert.deepEqual(sites.state(ME).cards, []);
  stamps.w = 'w1';
  sites.refuse(ME, 'w', W);
  assert.equal((await ask('w')).status, 403, 'taken back at once');
  arts.h.held = true;
  assert.equal(sites.allow(ME, 'h', W, 'h1').status, 403);
});

test('one list for all, and any site: not for a stranger’s code, a card that asks for itself, a blocked site or Hetu itself', async () => {
  let paused = false;
  const { sites, stamps, ask } = boot({ alone: () => new Set(paused ? ['s', 'w'] : ['s']) });
  assert.equal(sites.setMode(ME, 'all').status, 400);
  sites.setMode(ME, 'list');
  assert.equal((await ask('w')).status, 403);
  assert.equal(sites.add(ME, `https://${W}/v1/forecast`, 'open').host, W);
  assert.equal((await ask('w')).status, 200);
  stamps.w = 'w2';
  assert.equal((await ask('w')).status, 200);
  for (const c of ['s', 'h']) assert.equal((await ask(c)).status, 403);
  paused = true;
  assert.equal((await ask('w')).status, 403);
  assert.deepEqual(sites.state(ME).alone, ['s', 'w']);
  sites.allow(ME, 'w', W, 'w2');
  assert.equal((await ask('w')).status, 200, 'its own yes still holds');
  sites.refuse(ME, 'w', W);
  paused = false;
  sites.remove(ME, 'open', W);
  assert.equal((await ask('w')).status, 403);
  sites.setMode(ME, 'any');
  assert.equal((await ask('w')).status, 200);
  assert.equal((await ask('s')).status, 403);
  assert.equal((await ask('w', { host: 'evil.com' })).status, 403, 'only sites the code names');
  for (const host of ['hetu.example.com', 'erb.example.com'])
    assert.match((await ask('o', { host })).error, /Hetu itself/);
  assert.equal(sites.add(ME, 'erb.example.com', 'open').status, 400);
  sites.allow(ME, 's', W, 's1');
  assert.equal((await ask('s')).status, 200);
  sites.add(ME, 'open-meteo.com', 'blocked');
  for (const c of ['w', 's']) assert.match((await ask(c)).error, /blocked/);
  assert.equal(sites.closed(ME, W), true);
  assert.equal(sites.closed(ME, 'notopen-meteo.com'), false);
  assert.equal(sites.add(ME, W, 'open').status, 400);
  sites.forget(ME);
  assert.deepEqual(sites.state(ME), { mode: 'each', alone: ['s'], open: [], blocked: [], used: [], cards: [] });
});

test('a site opened to all cards is open for reading: changing something there needs a yes of the card’s own', async () => {
  for (const mode of ['list', 'any']) {
    const { sites, stamps, went, ask } = boot();
    sites.setMode(ME, mode);
    sites.add(ME, W, 'open');
    assert.equal((await ask('w', { method: undefined })).status, 200, 'reading is what it does when nothing is said');
    for (const method of ['POST', 'post', 'PUT', 'PATCH', 'DELETE', 'HEAD', ' GET'])
      assert.match((await ask('w', { method })).error, /change things/, method);
    assert.equal(went.length, 1);
    const at = (changes) => standing(sites.state(ME), W, { id: 'w', stamp: stamps.w }, changes);
    assert.equal(at(false), 'open');
    assert.equal(at(true), 'change');
    sites.allow(ME, 'w', W, 'w1');
    assert.equal((await ask('w', { method: 'DELETE' })).status, 200);
    assert.equal(at(true), 'open');
    stamps.w = 'w2';
    assert.equal((await ask('w', { method: 'DELETE' })).status, 403, 'new code asks again');
    assert.equal((await ask('w')).status, 200);
  }
});

test('the desk judges a site as the server does', async () => {
  for (const mode of ['each', 'list', 'any'])
    for (const open of [0, 1])
      for (const blocked of [0, 1])
        for (const yes of [0, 1])
          for (const id of ['w', 's']) {
            const { sites, stamps } = boot({ alone: () => new Set(['s']) });
            sites.setMode(ME, mode);
            if (open) sites.add(ME, W, 'open');
            if (yes) sites.allow(ME, id, W, stamps[id]);
            if (blocked) sites.add(ME, W, 'blocked');
            for (const method of ['GET', 'POST'])
              assert.equal(
                standing(sites.state(ME), W, { id, stamp: stamps[id] }, method !== 'GET') === 'open',
                !sites.refusal(ME, id, W, false, method),
                JSON.stringify({ mode, open, blocked, yes, id, method }),
              );
          }
});

test('code that opened by trust alone asks for each site itself, and so does whatever doesn’t say', async () => {
  const { sites, ask } = boot();
  sites.setMode(ME, 'any');
  for (const lean of [true, undefined, 'no']) assert.equal((await ask('w', { lean })).status, 403, String(lean));
  assert.equal(standing(sites.state(ME), W, { id: 'w', stamp: 'w1', lean: true }), 'ask');
  sites.allow(ME, 'w', W, 'w1');
  assert.equal((await ask('w', { lean: true })).status, 200);
  assert.equal(standing(sites.state(ME), W, { id: 'w', stamp: 'w1', lean: true }), 'open');
});

test('what goes out: a path, plain headers, not too much, and a line in the trail with no path', async () => {
  const { sites, went, log, ask } = boot({ limits: { perMinute: 2 } });
  sites.allow(ME, 'w', W, 'w1');
  for (const more of [
    { path: '//evil.com/x' },
    { path: 'https://evil.com/' },
    { headers: { Cookie: 'a' } },
    { headers: { Authorization: 'a' } },
    { headers: { 'X-Api-Key': 'a' } },
    { method: 'TRACE' },
  ])
    assert.equal((await ask('w', more)).status, 400, JSON.stringify(more));
  assert.equal((await ask('w', { method: 'POST', body: 'x'.repeat(100_001) })).status, 413);
  assert.equal((await ask('w', { method: 'POST', body: '河'.repeat(40_000) })).status, 413, 'bytes, not characters');
  assert.equal(went.length, 0);
  assert.equal(log.length, 0);
  await ask('w');
  await ask('w');
  assert.equal((await ask('w')).status, 429);
  assert.equal(typeof went[0].more.lookup, 'function');
  assert.deepEqual(went[0].headers, {});
  assert.equal(log[0].site, W);
  assert.ok(!JSON.stringify(log).includes('forecast'));
  assert.equal(sites.state(ME).used[0].card, 'w');
});

test('a site as typed', () => {
  for (const [typed, host] of [
    [' HTTPS://API.Example.com/a?b ', 'api.example.com'],
    ['example.com', 'example.com'],
    ['localhost', ''],
    ['10.0.0.1', ''],
    ['a.local', ''],
    ['user@example.com', ''],
    ['example.com:8080', ''],
    ['', ''],
    [null, ''],
  ])
    assert.equal(siteIn(typed), host, String(typed));
});

test('the routes are an owner’s, on the desk', async (t) => {
  const seen = [],
    sites = ({ db }) => {
      const s = makeSites({ db, art: () => null, stampOf: () => null });
      seen.push(s);
      return s;
    };
  const env = {
      SIGNIN_EMAILS: `${ME},gu@example.com`,
      OWNER_EMAILS: ME,
      APP_HETU_EMAILS: ME,
      APP_HETU_HOSTS: 'hetu.home.test',
    },
    a = await bootAuth(t, { sites, env });
  await a.call('/login?rd=/');
  const of = (what) => crypto.createHash('sha256').update(what).digest('base64url'); // what each check is about
  assert.equal(
    (await a.call('/desk/api/sites/mode', { method: 'PUT', body: { mode: 'list' }, headers: { origin: a.base } }))
      .status,
    428,
    'letting more in asks who it is',
  );
  assert.equal(
    (await a.call('/desk/api/sites/blocked', { method: 'POST', body: { host: W }, headers: { origin: a.base } }))
      .status,
    200,
    'blocking doesn’t',
  );
  assert.equal(
    (await a.call(`/desk/api/sites/blocked/${W}`, { method: 'DELETE', headers: { origin: a.base } })).status,
    428,
  );
  await a.call(`/login?check=sites&of=${of(`unblock ${W}`)}&rd=/`);
  assert.equal(
    (await a.call(`/desk/api/sites/blocked/${W}`, { method: 'DELETE', headers: { origin: a.base } })).status,
    200,
  );
  await a.call(`/login?check=sites&of=${of('mode list')}&rd=/`);
  assert.equal(
    (await a.call('/desk/api/sites/mode', { method: 'PUT', body: { mode: 'list' }, headers: { origin: a.base } }))
      .status,
    200,
  );
  await a.call(`/login?check=sites&of=${of(`open ${W}`)}&rd=/`);
  assert.equal(
    (await a.call('/desk/api/sites/open', { method: 'POST', body: { host: W }, headers: { origin: a.base } })).status,
    200,
  );
  assert.equal(
    (
      await a.call('/desk/api/sites/mode', {
        method: 'PUT',
        body: { mode: 'any' },
        headers: { origin: 'https://evil.com' },
      })
    ).status,
    403,
  );
  assert.deepEqual([seen[0].state(ME).mode, seen[0].state(ME).open], ['list', [W]]);
  assert.equal(
    (await a.call(`/desk/api/sites/open/${W}`, { method: 'DELETE', headers: { origin: a.base } })).status,
    200,
  );
  const b = await bootAuth(t, { sites, env, dev: 'gu@example.com' });
  await b.call('/login?rd=/');
  assert.equal((await b.call('/desk/api/sites')).status, 404);
});

test('which cards ask for themselves: private data, code of unknown hands, and every hand of a paused AI', async () => {
  const db = new DatabaseSync(':memory:'),
    desk = makeDesk({ db }),
    records = makeRecords({ db, desk }),
    made = makeMade({ db, desk, rowsIn: records.count });
  const paused = new Set(),
    alone = () => [...made.alone(ME, (e, c) => paused.has(c))].sort();
  const make = async (conn, code = '<p>a</p>') =>
    (
      await made.use(
        ME,
        'artifact_make',
        {
          about: 'A card to test with',
          name: 'Card',
          code,
          hosts: [W],
          reasons: { [W]: 'Gets the weather' },
          inlets: [{ name: 'in', type: 'text' }],
          place: false,
        },
        'claude',
        conn,
      )
    ).artifact;
  const a = await make('A'),
    none = await make(''),
    pasted = (await made.paste(ME, '<p>p</p>')).made.id;
  const pane = (id, m, x) => ({
    id,
    app: 'made',
    made: m,
    title: id,
    ports: { in: [{ name: 'in', type: 'text' }], out: [] },
    api: true,
    x,
    y: 0,
    w: 336,
    h: 336,
  });
  const put = (panes, cables = []) => {
    const r = desk.put(ME, 'desk', {
      name: 'Desk',
      position: 0,
      version: desk.list(ME)[0]?.version,
      layout: { v: 23, camera: { x: 0, y: 0, scale: 1 }, deck: [], cables, panes },
    });
    assert.equal(r.status, 200, r.error);
  };
  const all = [
    pane('a', a, 0),
    pane('n', none, 400),
    pane('p', pasted, 800),
    { id: 'r', app: 'records', title: 'Rows', x: 0, y: 400, w: 360, h: 288 },
  ];
  put(all);
  assert.deepEqual(alone(), ['n', 'p']);
  // B changes A's card: a pause of either counts.
  const b = await made.use(
    ME,
    'artifact_update',
    { artifact: a, from_version: made.get(ME, a).version, code: '<p>b</p>' },
    'claude',
    'B',
  );
  assert.equal(b.version, 2);
  for (const c of ['A', 'B']) {
    paused.add(c);
    assert.deepEqual(alone(), ['a', 'n', 'p'], c);
    paused.clear();
  }
  // C's suggestion that they save themselves has C's hand in it, and C isn't told of it elsewhere.
  const opened = made.edit(ME, a, { open: true });
  assert.equal(opened.status ?? 200, 200);
  const typed = await made.draft(ME, a, { rev: opened.draft.rev, code: '<p>mine</p>' });
  assert.equal(typed.status, 200);
  assert.equal(
    (await made.use(ME, 'artifact_update', { artifact: a, code: '<p>c</p>', from_version: 2 }, 'claude', 'C'))
      .suggested,
    true,
  );
  const offer = made.edit(ME, a).offer;
  assert.ok(offer.id);
  assert.ok(!('conn' in offer));
  const took = await made.draft(ME, a, { rev: made.edit(ME, a).draft.rev, code: '<p>c</p>', took: offer.id });
  assert.equal(took.status, 200);
  assert.equal((await made.save(ME, a, { rev: took.draft.rev, code: '<p>c</p>' })).version, 3);
  assert.deepEqual(alone(), ['n', 'p']);
  paused.add('C');
  assert.deepEqual(alone(), ['a', 'n', 'p']);
  paused.clear();
  // One whose place another took counts too, and so does one turned down.
  const more = made.edit(ME, a, { open: true });
  for (const c of ['D', 'E'])
    assert.equal(
      (await made.use(ME, 'artifact_update', { artifact: a, code: `<p>${c}</p>`, from_version: 3 }, 'claude', c))
        .suggested,
      true,
    );
  const left = await made.draft(ME, a, { rev: more.draft.rev, left: made.edit(ME, a).offer.id }),
    text = await made.draft(ME, a, { rev: left.draft.rev, code: '<p>D</p>' });
  assert.equal(text.status, 200);
  assert.equal((await made.save(ME, a, { rev: text.draft.rev, code: '<p>D</p>' })).version, 4);
  for (const c of ['D', 'E']) {
    paused.add(c);
    assert.ok(alone().includes('a'), c);
    paused.clear();
  }
  // Deleted and brought back, nobody knows whose it was.
  const was = { ...made.get(ME, a) },
    back = await made.bringBack(ME, 'gone', {
      name: 'Card',
      about: '',
      code: '<p>other</p>',
      hosts: [W],
      ports: was.ports,
      dress: {},
    });
  assert.equal(back.status, 200);
  put([...all, pane('z', back.made.id, 1200)]);
  assert.deepEqual(alone(), ['n', 'p', 'z']);
  // Rows reach it.
  put(all, [{ from: 'r', out: 'text', to: 'a', in: 'in' }]);
  assert.ok(alone().includes('a'), 'rows reach it');
});

test('with any site open, a card that items from Invento reach still asks for itself', async () => {
  const db = new DatabaseSync(':memory:'),
    desk = makeDesk({ db }),
    made = makeMade({ db, desk }),
    went = [];
  const sites = makeSites({
    db,
    art: made.artOf,
    stampOf: made.stampOf,
    home: 'hetu.example.com',
    site: 'example.com',
    alone: (e) => made.alone(e),
    out: async (r) => {
      went.push(r.host);
      return { status: 200, type: 'text/plain', body: Buffer.from('3') };
    },
  });
  const id = (
    await made.use(
      ME,
      'artifact_make',
      {
        about: 'A card to test with',
        name: 'Card',
        code: '<p>a</p>',
        hosts: [W],
        reasons: { [W]: 'Gets the weather' },
        inlets: [{ name: 'in', type: 'text' }],
        place: false,
      },
      'claude',
      'A',
    )
  ).artifact;
  const custom = {
      id: 'm',
      app: 'made',
      made: id,
      title: 'Card',
      ports: { in: [{ name: 'in', type: 'text' }], out: [] },
      api: true,
      x: 0,
      y: 0,
      w: 336,
      h: 336,
    },
    at = { x: 400, y: 0, w: 360, h: 312, from: 'invento' };
  const put = (panes, cables) => {
    const r = desk.put(ME, 'desk', {
      name: 'Desk',
      position: 0,
      version: desk.list(ME)[0]?.version,
      layout: { v: LAYOUT_VERSION, camera: { x: 0, y: 0, scale: 1 }, deck: [], cables, panes },
    });
    assert.equal(r.status, 200, r.error);
  };
  const ask = async () =>
    (await sites.send(ME, { card: 'm', stamp: made.stampOf(ME, 'm'), host: W, method: 'GET', path: '/', lean: false }))
      .status;
  sites.setMode(ME, 'any');
  for (const card of [
    { id: 'l', app: 'items', ...at },
    { id: 'i', app: 'item', item: '1', ...at },
  ]) {
    db.exec('DELETE FROM desk_private_rows');
    sites.refuse(ME, 'm', W);
    went.length = 0;
    put([custom, card], []);
    assert.equal(await ask(), 200, `${card.app}, not plugged in`);
    put([custom, card], [{ from: card.id, out: 'text', to: 'm', in: 'in' }]);
    assert.equal(await ask(), 403, `${card.app}, plugged in`);
    put([custom, card], []);
    assert.equal(await ask(), 403, `${card.app}, pulled again`);
    assert.equal(went.length, 1);
    assert.equal(sites.allow(ME, 'm', W, made.stampOf(ME, 'm')).status, 200);
    assert.equal(await ask(), 200, 'its own yes');
  }
});

test('a yes ends when its card leaves the boards, so bringing the card back doesn’t bring it', async () => {
  const { sites, ask } = boot();
  sites.allow(ME, 'w', W, 'w1');
  sites.swept(ME, () => new Set(['w']));
  assert.equal((await ask('w')).status, 200);
  sites.swept(ME, () => new Set());
  assert.equal((await ask('w')).status, 403);
});
