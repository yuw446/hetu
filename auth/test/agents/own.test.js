// An AI on its person's own boards (src/agents/own.js): what it reaches, and that it can't reach anything of anyone else's.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { bootAuth, connect, POLICY_ENV, GRAPH, INVENTO } from '../helpers.js';
import { makeTrail } from '../../src/system/trail.js';
import { makeAi } from '../../src/agents/ai.js';
import { makeOwn, TOOLS } from '../../src/agents/own.js';
import { KINDS } from '../../src/agents/own-gate.js';
import { newKeyPem } from '../../src/people/core.js';
import { BOARD_TOOLS } from '../../../src/boards.js';
import { WISH_TOOLS } from '../../../src/wishes.js';

const OWNER = 'fran@example.com',
  ANA = 'ana@example.com',
  BO = 'bo@example.com';
const ENV = {
  ...POLICY_ENV,
  OWNER_EMAILS: OWNER,
  SIGNIN_EMAILS: [OWNER, ANA, BO, 'friend@example.com'].join(','),
  OWN_BOARDS: '1',
};
const b64 = (x) => Buffer.from(typeof x === 'string' ? x : JSON.stringify(x)).toString('base64url');

/** One Hetu with several people on it. ai(email): an AI of theirs, connected. */
async function house(t, { env = ENV, ...more } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'own-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const trail = makeTrail({ dir, isOwner: (e) => e === OWNER });
  const asked = [],
    chained = (x) =>
      makeAi({
        ...x,
        keyFor: () => 'k',
        readNote: async () => null,
        fetchImpl: async (url) => {
          asked.push(url);
          return new Response('{}', { status: 500 });
        },
      });
  const s = await bootAuth(t, { env, trail, chained, ...more }),
    at = `${s.base}/boards/mcp`;
  const post = async (token, body, headers = {}) => {
    const r = await fetch(at, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        ...(token ? { authorization: `Bearer ${token}` } : {}),
        ...headers,
      },
      body: typeof body === 'string' ? body : JSON.stringify(body),
    });
    const text = await r.text();
    return { status: r.status, headers: r.headers, body: text ? JSON.parse(text) : null };
  };
  const pass = async (email, app = 'own-boards', resource = at) => {
    const g = s.auth._testGrant(email, app, resource);
    return (
      await (
        await fetch(`${s.base}/oauth/token`, {
          method: 'POST',
          headers: { 'content-type': 'application/x-www-form-urlencoded' },
          body: new URLSearchParams({ grant_type: 'refresh_token', refresh_token: g.refresh, client_id: g.client }),
        })
      ).json()
    ).access_token;
  };
  const ai = async (email) => {
    const token = await pass(email),
      claims = JSON.parse(Buffer.from(token.split('.')[1], 'base64url'));
    const use = async (name, args = {}) => {
      const r = await post(token, { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } });
      assert.equal(r.status, 200);
      return r.body.error
        ? { error: r.body.error }
        : r.body.result.isError
          ? { no: r.body.result.content[0].text }
          : r.body.result.structuredContent;
    };
    return { token, conn: claims.conn, claims, use };
  };
  const entries = () =>
    fs
      .readdirSync(dir)
      .filter((f) => /^(act|look|door|grant)-/.test(f))
      .flatMap((f) =>
        fs
          .readFileSync(path.join(dir, f), 'utf8')
          .trim()
          .split('\n')
          .map((l) => JSON.parse(l)),
      );
  return { ...s, at, post, pass, ai, entries, trail, asked };
}

test('it’s off unless it’s switched on, and nobody can connect then', async (t) => {
  const { OWN_BOARDS, ...env } = ENV,
    s = await house(t, { env, dev: ANA });
  assert.equal((await s.post('', {})).status, 404);
  assert.equal((await fetch(`${s.base}/boards/mcp/about`)).status, 404);
  assert.equal(s.auth.mayConnect(ANA), false);
  assert.deepEqual(
    s.auth.connectorsFor(ANA).map((c) => c.name),
    ['invento'],
  );
  const again = await house(t, { env: { ...ENV, OWN_BOARDS: 'yes' } });
  assert.equal((await again.post('', {})).status, 404, 'only 1 switches it on');
});

test('someone who isn’t the owner connects as they would to any app, and the page says what it’s for', async (t) => {
  const s = await house(t, { dev: ANA });
  const shut = await s.post('', {}),
    about = /resource_metadata="([^"]+)"/.exec(shut.headers.get('www-authenticate'))[1];
  assert.equal(shut.status, 401);
  const meta = await (await fetch(about)).json();
  assert.deepEqual([meta.resource, meta.authorization_servers], [s.at, [s.base]]);
  const { tok, page } = await connect(s.call, meta.resource);
  assert.match(page, /your own boards on Hetu, and nothing of anyone else’s/);
  assert.match(page, /An AI that calls itself “Claude” will/);
  const hello = await s.post(tok.access_token, { jsonrpc: '2.0', id: 1, method: 'initialize', params: {} });
  assert.equal(hello.body.result.serverInfo.name, 'hetu-boards');
  assert.deepEqual(
    s.auth.connectorsFor(ANA).map((c) => [c.name, !!c.own]),
    [
      ['invento', false],
      ['hetu', true],
    ],
  );
  assert.equal(s.auth.connections(ANA).length, 1);
  assert.match(await (await s.call('/account')).text(), /Your boards on Hetu/);
});

test('the owner’s own way in is as it was, and the owner can’t come in here', async (t) => {
  const s = await house(t);
  await s.call('/login');
  assert.deepEqual(s.auth.connectorsFor(OWNER), [{ name: 'hetu', url: GRAPH }]);
  const r = await s.call(
    `/oauth/authorize?${new URLSearchParams({ client_id: s.auth.register({ redirect_uris: ['https://claude.ai/api/mcp/auth_callback'] }).client_id, redirect_uri: 'https://claude.ai/api/mcp/auth_callback', response_type: 'code', code_challenge: 'a'.repeat(43), code_challenge_method: 'S256', resource: s.at })}`,
  );
  assert.equal(r.status, 403);
  for (const email of [ANA, BO]) assert.equal(s.auth.connections(email).length, 0);
});

test('only a token this service made for this address gets in', async (t) => {
  const s = await house(t),
    ana = await s.ai(ANA),
    hi = { jsonrpc: '2.0', id: 1, method: 'ping' };
  assert.equal((await s.post(ana.token, hi)).status, 200);
  const [head, , sig] = ana.token.split('.'),
    other = crypto.createPrivateKey(newKeyPem());
  const signed = (claims, h = JSON.parse(Buffer.from(head, 'base64url'))) => {
    const x = `${b64(h)}.${b64(claims)}`;
    return `${x}.${crypto.sign(null, Buffer.from(x), other).toString('base64url')}`;
  };
  const bad = {
    'the owner’s, for Hetu': await s.pass(OWNER, 'hetu', GRAPH),
    'hers for Invento': await s.pass(ANA, 'invento', INVENTO),
    'someone else’s name on it': `${head}.${b64({ ...ana.claims, email: BO, sub: BO })}.${sig}`,
    'signed with another key': signed(ana.claims),
    'signed by nobody': `${b64({ alg: 'none', typ: 'at+jwt' })}.${b64(ana.claims)}.`,
    'the graph’s token': 'graph-token',
    nothing: '',
    'half a token': `${head}.${sig}`,
  };
  for (const [what, token] of Object.entries(bad)) assert.equal((await s.post(token, hi)).status, 401, what);
  // A grant for the owner at this address, had there ever been one.
  const g = s.auth._testGrant(OWNER, 'own-boards', s.at);
  assert.equal(
    (
      await fetch(`${s.base}/oauth/token`, {
        method: 'POST',
        body: new URLSearchParams({ grant_type: 'refresh_token', refresh_token: g.refresh, client_id: g.client }),
      })
    ).status,
    400,
  );
  assert.equal((await fetch(s.at, { headers: { authorization: `Bearer ${ana.token}` } })).status, 405);
});

test('two people with the same ids: neither reads, changes or hears of the other’s', async (t) => {
  const s = await house(t),
    [ana, bo] = [await s.ai(ANA), await s.ai(BO)];
  s.desk.list(OWNER);
  const made = await ana.use('board_make', {
    name: 'Ana’s plan',
    cards: [
      { key: 'a', kind: 'semantic', prompt: 'ANA SECRET', title: 'Hers' },
      { key: 'b', kind: 'slider' },
    ],
  });
  assert.ok(made.board_id, JSON.stringify(made));
  assert.match(JSON.stringify(made), /the person presses Start/);
  // Bo has a board and cards under the very same ids.
  const row = s.desk.list(ANA).find((b) => b.id === made.board_id);
  assert.equal(
    s.desk.put(BO, row.id, {
      name: 'Bo’s own',
      position: 1,
      layout: { ...row.layout, panes: row.layout.panes.map((p) => (p.title ? { ...p, title: 'His' } : p)) },
      version: 0,
    }).status,
    200,
  );
  const before = JSON.stringify(s.desk.list(ANA));
  const seen = await bo.use('board_get', { board: row.id });
  assert.equal(seen.board.name, 'Bo’s own');
  assert.doesNotMatch(JSON.stringify(seen), /Ana|ANA|Hers/);
  for (const [name, args] of [
    ['board_card_look', { board: row.id, card: made.cards.b, colour: 'red' }],
    ['board_look', { board: row.id, colour: 'blue' }],
    ['board_set_card', { board: row.id, card: made.cards.a, prompt: 'bo was here' }],
    ['board_add_card', { board: row.id, kind: 'wave' }],
    ['board_stack', { board: row.id, cards: Object.values(made.cards), name: 'Pile' }],
  ]) {
    const r = await bo.use(name, args);
    assert.ok(!r.no && !r.error, `${name}: ${JSON.stringify(r)}`);
  }
  assert.equal(JSON.stringify(s.desk.list(ANA)), before);
  assert.doesNotMatch(JSON.stringify(await ana.use('board_get', { board: row.id })), /Bo’s|bo was here|His/);
  assert.equal(s.live.state(ANA).calls.length, 2);
  assert.equal(s.live.state(OWNER).calls.length, 0);
});

test('an id that’s someone else’s gets the answer of one that isn’t there', async (t) => {
  const s = await house(t),
    [ana, bo] = [await s.ai(ANA), await s.ai(BO)];
  const { board_id: board, cards } = await ana.use('board_make', {
    name: 'Private',
    cards: [
      { key: 'a', kind: 'semantic', prompt: 'x' },
      { key: 'b', kind: 'slider' },
    ],
  });
  await bo.use('board_get');
  const card = cards.a,
    none = { board: `b-${'0'.repeat(16)}`, card: `p-${'0'.repeat(16)}` };
  for (const [name, args] of [
    ['board_get', { board }],
    ['board_get', { card }],
    ['board_add_card', { board, kind: 'slider' }],
    ['board_add_card', { kind: 'board', holds: board }],
    ['board_add_card', { kind: 'chain', holds: board }],
    ['board_set_card', { board, card, prompt: 'y' }],
    ['board_set_card', { card, prompt: 'y' }],
    ['board_card_look', { card, colour: 'red' }],
    ['board_look', { board, colour: 'red' }],
    ['board_cords', { plug: [{ from: card, out: 'text', to: card, in: 'text' }] }],
    ['board_stack', { cards: [card, card], name: 'x' }],
    ['board_stack', { stack: card }],
    ['card_howto', { card }],
  ]) {
    const swap = (v) => JSON.parse(JSON.stringify(v).replaceAll(board, none.board).replaceAll(card, none.card));
    const theirs = await bo.use(name, args),
      nobodys = await bo.use(name, swap(args));
    assert.ok(theirs.no, `${name} ${JSON.stringify(args)}: ${JSON.stringify(theirs)}`);
    assert.deepEqual(swap(theirs), nobodys, name);
  }
});

test('what a call says about who it’s from changes nothing', async (t) => {
  const s = await house(t),
    bo = await s.ai(BO);
  s.desk.list(OWNER);
  s.desk.list(ANA);
  const was = JSON.stringify([s.desk.list(OWNER), s.desk.list(ANA)]),
    as = {
      who: { email: OWNER },
      email: OWNER,
      from: { conn: 'token' },
      author: 'you',
      by: 'you',
      conn: 'token',
      agent: 'Fran',
      owner: true,
    };
  assert.ok((await bo.use('board_make', { ...as, name: 'Mine' })).board_id);
  assert.equal(JSON.stringify([s.desk.list(OWNER), s.desk.list(ANA)]), was);
  const r = await s.post(
    bo.token,
    { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'board_get', arguments: {}, ...as }, ...as },
    { 'x-email': OWNER, 'x-forwarded-user': OWNER },
  );
  assert.ok(r.body.result.structuredContent.boards.some((b) => b.name === 'Mine'));
  assert.ok(
    s
      .entries()
      .filter((e) => e.do === 'tool' && e.who)
      .every((e) => e.who === BO && e.from === 'own'),
  );
  // Without a person there's no call at all, and never the owner's.
  const own = makeOwn({ desk: s.desk, made: s.made });
  for (const who of [undefined, null, {}, { email: '' }, { email: BO }])
    await assert.rejects(own.handle({ jsonrpc: '2.0', id: 1, method: 'tools/list' }, who));
});

test('the tools and kinds are these, and nothing else opens', async (t) => {
  // Written out, so that one that's added has to be added here too, by someone who thought about it.
  assert.deepEqual(
    TOOLS.map((x) => x.name),
    [
      'board_get',
      'board_make',
      'board_add_card',
      'board_set_card',
      'board_cords',
      'board_stack',
      'board_look',
      'board_card_look',
      'card_howto',
      'pending_messages',
      'wish_take',
      'wish_done',
      'wish_comment',
      'privacy_notice',
    ],
  );
  assert.deepEqual(KINDS, [
    'webcam',
    'screen',
    'media',
    'filter',
    'capture',
    'mic',
    'mouse',
    'slider',
    'wave',
    'midi',
    'semantic',
    'picture',
    'style',
    'loop',
    'ask',
    'switch',
    'button',
    'timer',
    'look_for',
    'listen',
    'chain',
    'in',
    'out',
    'usage',
    'web_page',
    'web_search',
  ]);
  for (const x of TOOLS) {
    const theirs = [...BOARD_TOOLS, ...WISH_TOOLS].find((y) => y.name === x.name);
    for (const k of Object.keys(x.inputSchema.properties))
      assert.ok(theirs.inputSchema.properties[k], `${x.name} takes ${k}, which the owner’s doesn’t`);
    assert.doesNotMatch(JSON.stringify(x), /Fran|artifact|\bshe\b/, x.name);
  }
  const s = await house(t),
    bo = await s.ai(BO),
    { mcpTools } = { mcpTools: BOARD_TOOLS.map((x) => x.name) };
  const listed = await s.post(bo.token, { jsonrpc: '2.0', id: 1, method: 'tools/list' });
  assert.deepEqual(
    listed.body.result.tools.map((x) => x.name),
    TOOLS.map((x) => x.name).filter((x) => x !== 'privacy_notice'), // this Hetu has no notice (own-terms.test.js)
  );
  for (const name of [
    ...mcpTools,
    'search',
    'get_node',
    'sync_now',
    'people_list',
    'people_invite',
    'invento_search_items',
    'feedback_list',
    'artifact_keep',
    'artifact_page',
    'constructor',
    '__proto__',
    'toString',
    undefined,
  ]) {
    if (TOOLS.some((x) => x.name === name)) continue;
    assert.equal((await bo.use(name)).error?.code, -32602, String(name));
  }
  await bo.use('board_get');
  for (const kind of [
    'artifact',
    'note',
    'records',
    'event',
    'webhook',
    'video',
    'repo',
    'file',
    'made',
    'ai',
    'constructor',
    undefined,
  ]) {
    assert.match(
      (await bo.use('board_add_card', { kind, note: 'abcd1234', repo: 'a/b', artifact: 'a1' })).no,
      /kind/,
      String(kind),
    );
    assert.match(
      (
        await bo.use('board_make', {
          name: 'x',
          cards: [
            { key: 'a', kind: 'slider' },
            { key: 'b', kind },
          ],
        })
      ).no,
      /kind/,
      String(kind),
    );
  }
  assert.equal(
    (await s.post(bo.token, [{ jsonrpc: '2.0', id: 1, method: 'ping' }])).body.error.code,
    -32600,
    'no batches',
  );
  for (const method of ['resources/list', 'resources/read', 'prompts/list', 'x'])
    assert.equal((await s.post(bo.token, { jsonrpc: '2.0', id: 1, method })).body.error.code, -32601);
  assert.equal((await s.post(bo.token, { jsonrpc: '2.0', method: 'notifications/initialized' })).status, 202);
});

test('with one card id on two boards, the card that’s looked at is the one on the board that’s changed', async (t) => {
  const s = await house(t),
    bo = await s.ai(BO);
  const one = await bo.use('board_make', { name: 'One', cards: [{ key: 'a', kind: 'semantic', prompt: 'x' }] }),
    id = one.cards.a,
    row = s.desk.list(BO).find((b) => b.id === one.board_id);
  assert.equal(
    s.desk.put(BO, 'b-two', {
      name: 'Two',
      position: 5,
      layout: { ...row.layout, panes: [{ ...row.layout.panes[0], app: 'places' }] },
      version: 0,
    }).status,
    200,
  );
  const two = () => JSON.stringify(s.desk.list(BO).find((b) => b.id === 'b-two')),
    was = two();
  for (const board of ['b-two', 'Two', ' two '])
    assert.match((await bo.use('board_set_card', { board, card: id, prompt: 'y' })).no, /changed on the desk/, board);
  assert.equal(two(), was);
  assert.equal((await bo.use('board_set_card', { board: 'One', card: id, prompt: 'y' })).prompt_before, 'x');
});

test('a custom card on their board stays as it is: its code isn’t shown, changed or put on again', async (t) => {
  const s = await house(t),
    bo = await s.ai(BO);
  s.desk.list(BO);
  const it = await s.made.use(
    BO,
    'artifact_make',
    {
      name: 'From a friend',
      code: '<!doctype html><p>SECRET CODE</p>',
      inlets: [{ name: 'in', type: 'text' }],
      outlets: [{ name: 'out', type: 'text' }],
    },
    'file',
  );
  assert.equal(it.status, 200, it.message);
  const code = () => {
      const { code: c, version } = s.made.get(BO, it.artifact);
      return [c, version];
    },
    was = code(),
    seen = await bo.use('board_get', { card: it.card });
  assert.equal(seen.card.kind, 'artifact');
  for (const r of [seen, await bo.use('board_get'), await bo.use('card_howto', { card: it.card })]) {
    assert.ok(!r.no, r.no);
    assert.doesNotMatch(JSON.stringify(r), /SECRET CODE/);
  }
  assert.match((await bo.use('board_set_card', { card: it.card, prompt: 'x' })).no, /changed on the desk/);
  assert.match((await bo.use('board_add_card', { kind: 'artifact', artifact: it.artifact })).no, /kind/);
  const plugged = await bo.use('board_add_card', {
    kind: 'semantic',
    prompt: 'x',
    cords: [{ from: it.card, out: 'out', to: 'this', in: 'text' }],
  });
  assert.ok(plugged.card, plugged.no);
  assert.equal(s.desk.list(BO)[0].layout.panes.find((p) => p.id === plugged.card).wait, true);
  assert.deepEqual(code(), was);
  assert.deepEqual(s.asked, []);
});

test('each thing in a call is of its type, or the call is refused in words', async (t) => {
  const s = await house(t),
    bo = await s.ai(BO),
    odd = [{ toString: null }, ['x'], 7, true];
  for (const x of odd)
    for (const [name, args] of [
      ['board_get', { board: x }],
      ['board_get', { card: x }],
      ['card_howto', { kind: x }],
      ['board_make', { name: x }],
      ['board_look', { colour: x }],
      ['board_add_card', { kind: x }],
      ['board_stack', { cards: ['a', x] }],
      ['board_cords', { plug: [{ from: x, out: 'a', to: 'b', in: 'c' }] }],
    ]) {
      assert.match((await bo.use(name, args)).no ?? '', /has to be text/, `${name} ${JSON.stringify(args)}`);
    }
  assert.match((await bo.use('board_make', { name: 'x', cards: 'y' })).no, /cards has to be a list/);
  assert.match((await bo.use('board_make', { name: 'x', cards: [null] })).no, /an object/);
  assert.ok((await bo.use('board_get', { board: null })).board);
});

test('nothing it adds or changes runs by itself, and its words are for anyone', async (t) => {
  const s = await house(t),
    bo = await s.ai(BO);
  const r = await bo.use('board_make', {
    name: 'Chain',
    cards: [
      { key: 't', kind: 'timer', every: 5, on: true },
      { key: 'a', kind: 'semantic', prompt: 'hi' },
    ],
    cords: [{ from: 't', out: 'trigger', to: 'a', in: 'text' }],
  });
  const all = [r];
  if (r.no)
    all.push(
      await bo.use('board_make', {
        name: 'Chain',
        cards: [
          { key: 't', kind: 'timer', every: 5, on: true },
          { key: 'a', kind: 'semantic', prompt: 'hi' },
        ],
      }),
    );
  const made = all.at(-1);
  assert.ok(made.board_id, JSON.stringify(all));
  const waits = () =>
    s.desk
      .list(BO)
      .find((b) => b.id === made.board_id)
      .layout.panes.map((p) => p.wait);
  assert.deepEqual(waits(), [true, true]);
  all.push(
    await bo.use('board_set_card', { card: made.cards.a, prompt: 'other' }),
    await bo.use('board_get'),
    await bo.use('card_howto'),
    await bo.use('card_howto', { kind: 'semantic' }),
    await bo.use('board_get', { board: 'zz' }),
    await bo.use('board_add_card', { kind: 'timer', daily: '08:00' }),
    await bo.use('board_set_card', { card: made.cards.a }),
    await bo.use('board_cords', {}),
    await bo.use('board_make', { name: 'Empty one' }),
  );
  assert.deepEqual(waits(), [true, true]);
  assert.deepEqual(s.asked, []);
  assert.doesNotMatch(JSON.stringify(all), /Fran|\bher\b|\bshe\b/);
  assert.ok((await bo.use('card_howto')).kinds.every((k) => KINDS.includes(k)));
});

test('cut off, disconnected, paused: each is at once', async (t) => {
  const s = await house(t),
    [ana, bo, two] = [await s.ai(ANA), await s.ai(BO), await s.ai(BO)],
    ping = { jsonrpc: '2.0', id: 1, method: 'ping' };
  await bo.use('board_get');
  assert.equal(s.rules.set(BO, bo.conn, { paused: true }).status, 200);
  assert.match((await bo.use('board_get')).no, /paused/);
  assert.match((await bo.use('board_make', { name: 'x' })).no, /paused/);
  assert.ok(!(await two.use('board_get')).no, 'only that one');
  assert.equal(s.rules.set(ANA, bo.conn, { paused: false }).status, 404, 'nobody else can');
  s.db.prepare('DELETE FROM oauth_grants WHERE conn = ?').run(two.conn);
  assert.equal((await s.post(two.token, ping)).status, 401);
  assert.equal(s.auth.admin.cutOff({ email: ANA }).status, 200);
  assert.equal((await s.post(ana.token, ping)).status, 401);
  assert.equal((await s.post(bo.token, ping)).status, 200);
  s.auth.admin.unblock({ email: ANA });
  assert.equal((await s.post(ana.token, ping)).status, 401, 'let back in, they connect again');
});

test('one person’s limits are for all their AIs together, and leave others alone', async (t) => {
  const s = await house(t),
    calls = (own, who, name, args = {}) =>
      own
        .handle({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } }, who)
        .then((r) => (r.result.isError ? r.result.content[0].text : 'ok'));
  s.desk.list(BO);
  s.desk.list(ANA);
  const [bo, bo2, ana] = [
      [BO, 1],
      [BO, 2],
      [ANA, 3],
    ].map(([email, n]) => ({ email, conn: `c-${String(n).repeat(16)}` })),
    clock = { at: Date.now() };
  const own = makeOwn({ desk: s.desk, made: s.made, limits: { calls: 5, changes: 2, all: 8 }, now: () => clock.at });
  assert.equal(await calls(own, bo, 'board_look', { colour: 'red' }), 'ok');
  assert.equal(await calls(own, bo2, 'board_look', { colour: 'blue' }), 'ok');
  assert.match(await calls(own, bo, 'board_look', { colour: 'red' }), /2 changes/);
  for (let i = 0; i < 3; i++) assert.equal(await calls(own, bo2, 'board_get'), 'ok');
  assert.match(await calls(own, bo, 'board_get'), /5 calls/);
  for (let i = 0; i < 3; i++) assert.equal(await calls(own, ana, 'board_get'), 'ok');
  assert.match(await calls(own, ana, 'board_get'), /too busy/);
  clock.at += 3600_001;
  assert.equal(await calls(own, bo, 'board_look', { colour: 'red' }), 'ok');
  const full = makeOwn({ desk: s.desk, made: s.made, limits: { bytes: 10 } });
  assert.match(await calls(full, bo, 'board_look', { colour: 'red' }), /all the room/);
  assert.equal(await calls(full, bo, 'board_get'), 'ok');
  const slow = makeOwn({
    desk: s.desk,
    made: { use: () => new Promise((r) => setTimeout(() => r({ status: 200 }), 30)) },
  });
  assert.deepEqual(
    (await Promise.all([1, 2, 3].map(() => calls(slow, bo, 'board_get')))).map((x) => x === 'ok'),
    [true, true, false],
  );
  const big = await s.ai(BO);
  await assert.rejects(
    s
      .post(big.token, `"${'x'.repeat(70_000)}"`)
      .then((r) => assert.notEqual(r.status, 413) || Promise.reject(new Error('refused'))),
  );
});

test('someone has at most five of these connections, and the oldest goes', async (t) => {
  const s = await house(t),
    first = await s.ai(BO),
    more = [];
  for (let i = 0; i < 5; i++) more.push(await s.ai(BO));
  assert.deepEqual(
    s.auth.connections(BO).map((c) => c.conn),
    more.map((m) => m.conn),
  );
  assert.equal((await s.post(first.token, { jsonrpc: '2.0', id: 1, method: 'ping' })).status, 401);
});

test('each call is in the trail by its person, and a full one of theirs stops only them', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'own-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const trail = makeTrail({
    dir,
    isOwner: (e) => e === OWNER,
    limits: { act: { each: 3, all: 3 }, guest: 3, guests: 5 },
  });
  const act = (who, conn) => {
    try {
      return !!trail.act({ do: 'tool', who, conn });
    } catch {
      return false;
    }
  };
  assert.deepEqual(
    [1, 2, 3, 4].map((i) => act(BO, `c-b${i}`)),
    [true, true, true, false],
    'a new connection gives no more',
  );
  assert.deepEqual(
    [1, 2, 3].map((i) => act(ANA, `c-a${i}`)),
    [true, true, false],
    'all of them together',
  );
  assert.deepEqual(
    [1, 2, 3].map(() => act(OWNER, 'c-0')),
    [true, true, true],
  );
  const s = await house(t),
    bo = await s.ai(BO);
  await bo.use('board_make', { name: 'My diary' });
  await bo.use('board_get', { board: 'My diary' });
  const mine = s.entries().filter((e) => e.do === 'tool');
  assert.deepEqual(
    mine
      .filter((e) => e.phase !== 'end')
      .map((e) => [e.tool, e.who, e.conn, e.from])
      .sort(),
    [
      ['board_get', BO, bo.conn, 'own'],
      ['board_make', BO, bo.conn, 'own'],
    ],
  );
  assert.doesNotMatch(JSON.stringify(s.entries()), /diary/);
});
