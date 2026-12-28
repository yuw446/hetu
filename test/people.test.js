// Inviting people through Hetu: the people_… tools, against a real sign-in service.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createApp } from '../src/server.js';
import { makePeople } from '../src/people.js';
import { tempStore } from './helpers.js';
import { bootAuth, GRAPH, ERB, INVENTO } from '../auth/test/helpers.js';

const TOKEN = 'x'.repeat(40);
const ADMIN = 'a'.repeat(40);
const ENV = {
  OWNER_EMAILS: 'fran@example.com',
  SIGNIN_EMAILS: 'fran@example.com',
  APP_HETU_EMAILS: 'fran@example.com',
  APP_HETU_RESOURCES: GRAPH,
  APP_INVENTO_EMAILS: 'fran@example.com',
  APP_INVENTO_RESOURCES: INVENTO,
  APP_ERB_EMAILS: 'fran@example.com',
  APP_ERB_HOSTS: 'erb.home.test',
  APP_ERB_RESOURCES: ERB,
  APP_ERB_SHARE: 'tree',
};

async function boot(t, { adminToken = ADMIN } = {}) {
  const a = await bootAuth(t, { env: ENV, adminToken: ADMIN });
  const { store, cleanup } = tempStore();
  const people = makePeople({ url: a.base, token: adminToken });
  const app = createApp(store, { token: TOKEN, people });
  await new Promise((r) => app.listen(0, '127.0.0.1', r));
  t.after(() => {
    app.close();
    cleanup();
  });
  const g = `http://127.0.0.1:${app.address().port}`;
  let id = 0;
  const rpc = async (method, params) =>
    (
      await (
        await fetch(g + '/mcp', {
          method: 'POST',
          headers: { 'content-type': 'application/json', authorization: `Bearer ${TOKEN}` },
          body: JSON.stringify({ jsonrpc: '2.0', id: ++id, method, params }),
        })
      ).json()
    ).result;
  const tool = (name, args = {}) => rpc('tools/call', { name, arguments: args });
  return { tool, rpc, a };
}

test('Hetu lists the people tools beside its own', async (t) => {
  const { rpc } = await boot(t);
  const names = (await rpc('tools/list')).tools.map((x) => x.name);
  for (const n of ['people_list', 'people_invite', 'people_cut_off', 'people_let_back_in', 'search'])
    assert.ok(names.includes(n), n);
});

test('invite, see the tree, cut off a branch and let someone back in: letting in waits for Fran, cutting off doesn’t', async (t) => {
  const { tool, a } = await boot(t);
  /** Their yes on /account, after a check. */
  const yes = async () => {
    const id = (await (await a.call('/account')).text()).match(
      /action="\/asked"><input type="hidden" name="id" value="([\w-]{24})"/,
    )[1];
    return a.confirmed('/asked', { id, yes: '1' });
  };
  await a.call('/login?rd=/');
  let r = await tool('people_invite', { app: 'erb', email: 'ana@example.com', may_invite: true });
  assert.ok(!r.isError, r.content?.[0]?.text);
  assert.equal(r.structuredContent.waiting, true);
  r = await tool('people_list', { app: 'erb' });
  assert.equal(r.structuredContent.people.length, 0);
  assert.deepEqual(
    r.structuredContent.waiting.map((w) => w.email),
    ['ana@example.com'],
  );
  assert.equal((await yes()).status, 200);
  r = await tool('people_list', { app: 'erb' });
  assert.deepEqual(
    r.structuredContent.people.map((p) => [p.email, p.may_invite]),
    [['ana@example.com', true]],
  );
  assert.equal(r.structuredContent.apps.find((x) => x.name === 'hetu').sharing, 'off');
  r = await tool('people_cut_off', { email: 'ana@example.com', app: 'erb' });
  assert.ok(!r.isError);
  r = await tool('people_list');
  assert.equal(r.structuredContent.people.length, 0);
  assert.deepEqual(
    r.structuredContent.cut_off.map((b) => b.email),
    ['ana@example.com'],
  );
  assert.ok(r.structuredContent.recent.some((e) => e.kind === 'cutoff'));
  r = await tool('people_let_back_in', { email: 'ana@example.com' });
  assert.ok(!r.isError);
  assert.equal((await tool('people_list')).structuredContent.cut_off.length, 1, 'still cut off');
  assert.equal((await yes()).status, 200);
  assert.equal((await tool('people_list')).structuredContent.cut_off.length, 0);
});

test('Hetu itself and unshared apps refuse invitations, with a reason', async (t) => {
  const { tool } = await boot(t);
  for (const app of ['hetu', 'invento']) {
    const r = await tool('people_invite', { app, email: 'ana@example.com' });
    assert.equal(r.isError, true, app);
    assert.match(r.content[0].text, /isn’t shared/);
  }
});

test('a wrong admin token says so plainly', async (t) => {
  const { tool } = await boot(t, { adminToken: 'b'.repeat(40) });
  const r = await tool('people_list');
  assert.equal(r.isError, true);
  assert.match(r.content[0].text, /AUTH_ADMIN_TOKEN/);
});
