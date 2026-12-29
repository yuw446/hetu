// An outside AI on the boards of Work (src/people/own-door.js, src/agents/own.js): how it gets in, that it finds nothing of Personal, and what ends it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { claims, connect, GRAPH } from '../helpers.js';
import { isSpace } from '../../src/people/profiles.js';
import { makeWishes } from '../../src/agents/wishes.js';
import { TOOLS } from '../../src/agents/own.js';
import { makeAuthVerifier } from '../../../src/authjwt.js';
import { FRAN, FRIEND, WORD, layout, open, stateOf, whole } from './whole.js';

const hi = { jsonrpc: '2.0', id: 1, method: 'ping' },
  note = (id, more = {}) => ({ id, app: 'ai', x: 0, y: 0, w: 360, h: 360, ...more });

/** An AI connected from this browser, with what's open in it: { token, conn, page, reg, tok, use, post }. */
async function ai(s, call = s.call) {
  const at = `${s.auth.baseOrigin}/boards/mcp`,
    got = await connect(call, at),
    token = got.tok.access_token;
  return { ...got, token, conn: claims(token).conn, ...using(s, token) };
}
function using(s, token) {
  const post = async (body, bearer = token) => {
    const r = await fetch(`${s.base}/boards/mcp`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${bearer}` },
      body: JSON.stringify(body),
    });
    return { status: r.status, body: await r.json() };
  };
  const use = async (name, args = {}) => {
    const r = await post({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } });
    assert.equal(r.status, 200);
    return r.body.error ? { error: r.body.error } : r.body.result;
  };
  return { post, use };
}
/** With them there's a privacy notice, so an AI has its tool. */
const TERMS = Object.fromEntries(
  'WHO CONTACT PLACE AGE SERVER HOST BACKUPS LAW'.split(' ').map((k) => [`TERMS_${k}`, 'Test']),
);
const again = (s, { reg, tok }) =>
  fetch(`${s.base}/oauth/token`, {
    method: 'POST',
    body: new URLSearchParams({
      grant_type: 'refresh_token',
      refresh_token: tok.refresh_token,
      client_id: reg.client_id,
    }),
  });

test('an AI connects to Work from a browser that has Work open, and the page says what it reaches', async (t) => {
  const s = await whole(t),
    { call } = s;
  // From Personal it's turned away, and told where to go.
  const q = new URLSearchParams({
    client_id: s.auth.register({ redirect_uris: ['https://claude.ai/api/mcp/auth_callback'] }).client_id,
    redirect_uri: 'https://claude.ai/api/mcp/auth_callback',
    response_type: 'code',
    code_challenge: 'a'.repeat(43),
    code_challenge_method: 'S256',
    resource: `${s.auth.baseOrigin}/boards/mcp`,
  });
  const no = await call(`/oauth/authorize?${q}`);
  assert.equal(no.status, 403);
  assert.match(await no.text(), /Open Work in the Hetu menu/);
  await open(call, 'work');
  const { email: space, connectors, ais } = await stateOf(call),
    a = await ai(s);
  assert.deepEqual(connectors, [{ name: 'hetu', url: `${s.auth.baseOrigin}/boards/mcp`, own: true, work: true }]);
  assert.equal(ais, true);
  assert.match(a.page, /Connect an AI to Work\?/);
  assert.match(a.page, /or anything in Personal/);
  const c = claims(a.token);
  assert.deepEqual([c.email, c.sub, c.space], [FRAN, FRAN, space]);
  assert.ok(isSpace(c.space));
  assert.equal((await a.post(hi)).status, 200);
  const made = await a.use('board_make', { name: 'By the AI' });
  assert.ok(!made.isError, made.content[0].text);
  assert.ok((await stateOf(call)).boards.some((b) => b.name === 'By the AI'));
  // It lasts when the browser goes back to Personal, which says that it's there.
  await open(call, 'personal');
  const personal = await stateOf(call);
  assert.ok(!personal.boards.some((b) => b.name === 'By the AI'));
  assert.equal(personal.workAis, 1);
  assert.equal((await a.post(hi)).status, 200);
});

test('it finds nothing of Personal, by any tool or id, and isn’t told of an app', async (t) => {
  const s = await whole(t, {
      more: {
        APP_HETU_RESOURCES: GRAPH,
        APP_INVENTO_RESOURCES: 'https://invento.example.com/mcp',
        APP_INVENTO_MCP: 'http://127.0.0.1:9/mcp',
        ...TERMS,
      },
    }),
    { call, desk } = s,
    chain = { panes: [note(`${WORD}card`, { title: `${WORD} one` })], cables: [] };
  assert.equal(desk.put(FRAN, 'secret', { name: `${WORD} board`, layout: chain, version: 0 }).status, 200);
  const left = { board: 'secret', place: { x: 0, y: 0 }, text: `${WORD} wish` },
    { id: wish } = makeWishes({ db: s.db, desk }).act(FRAN, 'POST', left);
  assert.match(wish, /^wish-/);
  await open(call, 'work');
  const { email: space } = await stateOf(call),
    a = await ai(s);
  assert.equal(
    desk.put(space, 'plans', { name: 'Plans', layout: { panes: [note('its')], cables: [] }, version: 0 }).status,
    200,
  );
  const first = await a.post({ jsonrpc: '2.0', id: 1, method: 'initialize', params: {} }),
    list = await a.post({ jsonrpc: '2.0', id: 1, method: 'tools/list' });
  assert.ok(!/invento|the person can use/i.test(first.body.result.instructions), first.body.result.instructions);
  assert.deepEqual(
    list.body.result.tools.map((x) => x.name),
    TOOLS.map((x) => x.name),
  );
  // Each tool with an id of Personal's says just what it says for nobody's.
  const cord = (id) => ({ from: id, out: 'text', to: 'its', in: 'text' });
  const calls = (board, card, wish) => [
    ['board_get', { board }],
    ['board_get', { board: 'plans', card }],
    ['board_make', { name: 'Chain', cards: [{ key: 'a', kind: 'chain', holds: board }] }],
    ['board_add_card', { board, kind: 'usage' }],
    ['board_add_card', { board: 'plans', kind: 'chain', holds: board }],
    ['board_add_card', { board: 'plans', kind: 'usage', cords: [cord(card)] }],
    ['board_set_card', { board, card, prompt: 'x' }],
    ['board_set_card', { board: 'plans', card, prompt: 'x' }],
    ['board_cords', { board: 'plans', plug: [cord(card)] }],
    ['board_stack', { board: 'plans', cards: ['its', card], name: 'x' }],
    ['board_look', { board, icon: 'star' }],
    ['board_card_look', { board: 'plans', card, icon: 'star' }],
    ['card_howto', { card }],
    ['pending_messages', { board }],
    ['pending_messages', {}],
    ['wish_comment', { wish, words: 'A slider does it' }],
    ['wish_take', { wish }],
    ['wish_done', { wish }],
    ['privacy_notice', {}],
  ];
  assert.deepEqual([...new Set(calls('', '').map(([n]) => n))].sort(), TOOLS.map((x) => x.name).sort());
  const theirs = calls('secret', `${WORD}card`, wish),
    nobodys = calls('nobody', 'nobodyscard', `wish-${'0'.repeat(12)}`),
    plain = (x) =>
      JSON.stringify(x)
        .replaceAll(`${WORD}card`, '~')
        .replaceAll('nobodyscard', '~')
        .replaceAll('secret', '^')
        .replaceAll('nobody', '^');
  for (const [i, [name, args]] of theirs.entries()) {
    const said = plain(await a.use(name, args));
    assert.ok(!said.includes(WORD), `${name} tells of Personal: ${said.slice(0, 300)}`);
    assert.equal(said, plain(await a.use(...nobodys[i])), name);
  }
  assert.ok(!JSON.stringify(await a.use('board_get')).includes(WORD));
  // What usage cards count of "all boards" is Work's.
  const usage = await a.use('board_add_card', { board: 'plans', kind: 'usage', all_boards: true });
  assert.ok(!usage.isError && !JSON.stringify(usage).includes(WORD));
  assert.equal(desk.all(FRAN).find((b) => b.id === 'secret').layout.panes.length, 1);
  // And what Work's page is told of it names nothing of Personal either, nor the other way round.
  const live = async () => {
    const r = await call('/desk/api/ais'),
      reader = r.body.getReader(),
      text = new TextDecoder().decode((await reader.read()).value);
    await reader.cancel();
    return JSON.parse(text.slice(6));
  };
  const here = await live();
  assert.deepEqual(
    here.connections.map((c) => c.conn),
    [a.conn],
  );
  assert.ok(!JSON.stringify(here).includes(WORD) && !JSON.stringify(here).includes('@'));
  await open(call, 'personal');
  const there = await live();
  assert.deepEqual([there.connections, there.calls], [[], []]);
});

test('a token opens the one door it’s for, and only with its own profile on it', async (t) => {
  const s = await whole(t),
    { call, auth, db } = s,
    at = `${auth.baseOrigin}/boards/mcp`;
  await open(call, 'work');
  const { email: space } = await stateOf(call),
    a = await ai(s);
  // The graph takes tokens for itself only.
  const graph = makeAuthVerifier({
    issuer: auth.baseOrigin,
    jwksUrl: `${s.base}/.well-known/jwks.json`,
    hosts: ['graph.home.test', new URL(auth.baseOrigin).host],
    allowed: [FRAN],
  });
  const all = auth._testGrant(FRAN, 'hetu', GRAPH),
    owners = await (await again(s, { tok: { refresh_token: all.refresh }, reg: { client_id: all.client } })).json();
  assert.equal((await graph.read(owners.access_token))?.email, FRAN);
  assert.equal(await graph.read(a.token), null);
  for (const [what, make] of Object.entries({
    'the owner’s, with no profile on it': () => auth._testGrant(FRAN, 'own-boards', at),
    'a friend’s, with the owner’s Work on it': () => auth._testGrant(FRIEND, 'own-boards', at, '', space),
    'the owner’s, with a profile there isn’t': () =>
      auth._testGrant(FRAN, 'own-boards', at, '', `space:${'0'.repeat(32)}`),
    'Work’s, for the whole of Hetu': () => auth._testGrant(FRAN, 'hetu', GRAPH, '', space),
  })) {
    const g = make(),
      r = await again(s, { tok: { refresh_token: g.refresh }, reg: { client_id: g.client } });
    assert.equal(r.status, 400, what);
  }
  // The row and the token have to say the same.
  db.prepare("UPDATE oauth_grants SET space = '' WHERE conn = ?").run(a.conn);
  assert.equal((await a.post(hi)).status, 401);
  db.prepare('UPDATE oauth_grants SET space = ? WHERE conn = ?').run(space, a.conn);
  assert.equal((await a.post(hi)).status, 200);
});

test('Allow counts for the profile it was shown in', async (t) => {
  const s = await whole(t),
    { call } = s,
    asked = [];
  await open(call, 'work');
  // Between the page and the press, the browser goes back to Personal.
  const between = async (p, how = {}) => {
    if (p === '/oauth/authorize' && how.method === 'POST') {
      await open(call, 'personal');
      const r = await call(p, how);
      asked.push(r.status);
      await open(call, 'work');
    }
    return call(p, how);
  };
  await connect(between, `${s.auth.baseOrigin}/boards/mcp`);
  assert.deepEqual(asked, [403]);
});

test('switched off, it’s out at once, and back only while the connection is still there', async (t) => {
  const s = await whole(t),
    { call, auth, db } = s;
  await open(call, 'work');
  const a = await ai(s),
    b = await ai(s),
    owner = db.prepare('SELECT person FROM profiles').get().person,
    whose = db.prepare('UPDATE profiles SET person = ?');
  // As when they aren't an owner any more.
  whose.run(FRIEND);
  assert.equal((await a.post(hi)).status, 401);
  assert.equal((await again(s, b)).status, 400, 'and this one is gone for good');
  whose.run(owner);
  assert.equal((await a.post(hi)).status, 200);
  assert.equal((await b.post(hi)).status, 401);
  // A refresh keeps it in Work.
  const more = await (await again(s, a)).json();
  assert.equal(claims(more.access_token).space, claims(a.token).space);
  assert.equal((await using(s, more.access_token).post(hi)).status, 200);
  // Personal ends them all, from the account page.
  await open(call, 'personal');
  assert.match(await (await call('/account')).text(), /The boards in your Work profile \(1 AI\)/);
  assert.equal((await call('/disconnect', { method: 'POST', form: { app: 'own-boards' } })).status, 200);
  assert.equal((await using(s, more.access_token).post(hi)).status, 401);
  assert.equal((await stateOf(call)).workAis, 0);
  // And signing out everywhere does.
  await open(call, 'work');
  const c = await ai(s);
  await call('/logout', { method: 'POST', form: { everywhere: '1' } });
  assert.equal((await c.post(hi)).status, 401);
  assert.equal(auth.connections(claims(c.token).space).length, 0);
});

test('Work pauses its AIs, and “Stop everything” is for both, and is let go in Personal', async (t) => {
  const s = await whole(t),
    { call } = s;
  await open(call, 'work');
  const a = await ai(s);
  await a.use('board_make', { name: 'One' });
  const send = (p, method, body) => call(`/desk/api/${p}`, { method, body });
  assert.equal((await send(`ais/${a.conn}`, 'PUT', { paused: true })).status, 200);
  assert.match((await a.use('board_get')).content[0].text, /paused/);
  s.db.prepare('DELETE FROM ai_rules').run();
  assert.equal((await send('halt', 'POST', { on: true })).status, 200);
  const no = (await a.use('board_get')).content[0].text;
  assert.match(no, /stopped everything/);
  assert.ok(!/Fran|Personal/.test(no), no);
  const go = await send('halt', 'POST', { on: false });
  assert.equal(go.status, 409);
  assert.match((await go.json()).error, /in Personal/);
  assert.ok((await a.use('board_get')).isError);
});

test('what a person’s AIs may do in an hour and the room for it are counted for both profiles', async (t) => {
  const s = await whole(t),
    { call, desk } = s;
  await open(call, 'work');
  const a = await ai(s);
  assert.ok(!(await a.use('board_make', { name: 'One' })).isError);
  // Personal's boards fill the room.
  const full = { ...layout, panes: [note('big', { title: 'x' })] };
  assert.equal(desk.put(FRAN, 'big', { name: 'Big', layout: full, version: 0 }).status, 200);
  s.db
    .prepare('UPDATE desk_boards SET layout = ? WHERE email = ? AND id = ?')
    .run(JSON.stringify({ ...full, odd: 'x'.repeat(17 * 1024 * 1024) }), FRAN, 'big');
  assert.match((await a.use('board_make', { name: 'Two' })).content[0].text, /all the room/);
  assert.ok(!(await a.use('board_get')).isError);
});

test('Work’s AI never waits for an agreement, since its owner is never asked', async (t) => {
  const s = await whole(t, { more: TERMS });
  await open(s.call, 'work');
  const a = await ai(s);
  assert.ok((await a.use('board_make', { name: 'Plans' })).structuredContent.board.id);
  const told = (await a.use('privacy_notice')).structuredContent;
  assert.deepEqual(told.person, { runs_this_hetu: true, asked_to_agree: false });
  assert.equal(told.texts[0].link, `${s.auth.baseOrigin}/privacy`);
});
