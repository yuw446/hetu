// Custom artifacts through Hetu's MCP, against a real sign-in service.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createApp } from '../src/server.js';
import { makeBoards, BOARD_TOOLS } from '../src/boards.js';
import { FEEDBACK_TOOLS } from '../src/feedback.js';
import { makeMcp } from '../src/mcp.js';
import { FOR_AGENTS } from '../auth/src/cards/feedback.js';
import { FILTERS } from '../auth/desk/video/filters.js';
import { tempStore } from './helpers.js';
import { bootAuth } from '../auth/test/helpers.js';

const TOKEN = 'x'.repeat(40),
  ADMIN = 'a'.repeat(40);
async function boot(t) {
  const a = await bootAuth(t, {
    env: { OWNER_EMAILS: 'fran@example.com', SIGNIN_EMAILS: 'fran@example.com', APP_HETU_EMAILS: 'fran@example.com' },
    adminToken: ADMIN,
  });
  const { store, cleanup } = tempStore();
  const app = createApp(store, { token: TOKEN, boards: makeBoards({ url: a.base, token: ADMIN }) });
  await new Promise((r) => app.listen(0, '127.0.0.1', r));
  t.after(() => {
    app.close();
    cleanup();
  });
  const rpc = async (method, params) =>
    (
      await (
        await fetch(`http://127.0.0.1:${app.address().port}/mcp`, {
          method: 'POST',
          headers: { 'content-type': 'application/json', authorization: `Bearer ${TOKEN}` },
          body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
        })
      ).json()
    ).result;
  const tool = (name, args = {}) => rpc('tools/call', { name, arguments: args });
  return { rpc, tool };
}
test('an agent makes an artifact, sees it on the board and changes it', async (t) => {
  const { rpc, tool } = await boot(t);
  const names = (await rpc('tools/list')).tools.map((x) => x.name);
  for (const x of BOARD_TOOLS) assert.ok(names.includes(x.name), x.name);
  assert.ok(!names.some((n) => /key/.test(n)), 'no tool reaches keys');
  const open = (await rpc('tools/list')).tools
    .filter((x) => !x._meta?.ui?.visibility || x._meta.ui.visibility.includes('app'))
    .map((x) => x.name);
  assert.deepEqual(open, ['artifact_page', 'artifact_keep'], 'a page in a chat can use nothing else');
  const uri = (await rpc('resources/list')).resources[0].uri,
    page = (await rpc('resources/read', { uri })).contents[0];
  assert.equal(page.mimeType, 'text/html;profile=mcp-app');
  assert.match(page.text, /ui\/initialize/);
  const made = await tool('artifact_make', {
    about: 'A card to test with',
    name: 'Dial',
    code: '<p>hi</p>',
    inlets: [{ name: 'level', type: 'number' }],
  });
  assert.ok(!made.isError, made.content[0].text);
  assert.equal((await tool('artifact_test', { code: 'x' })).structuredContent.state, 'not_tested');
  const { board } = (await tool('board_get')).structuredContent;
  assert.equal(board.cards[0].title, 'Dial');
  assert.equal(
    (await tool('artifact_update', { artifact: made.structuredContent.artifact, from_version: 1, code: 'x' }))
      .structuredContent.version,
    2,
  );
  assert.match(
    (await tool('board_folder', { name: 'x' })).content[0].text,
    /cards is needed/,
    'board_stack answers to its first name too',
  );
  assert.ok(names.includes('pending_messages') && !names.includes('wish_list'));
  for (const n of ['pending_messages', 'wish_list'])
    assert.deepEqual((await tool(n)).structuredContent, { wishes: [] }, `${n}: the new name, and the first one`);
  const no = await tool('artifact_get', { artifact: 'nope' });
  assert.ok(no.isError);
  assert.match(no.content[0].text, /artifact_list/);
});
test('an agent sends feedback and reads it back through Hetu', async (t) => {
  const { tool } = await boot(t);
  assert.deepEqual(
    FEEDBACK_TOOLS.map((x) => x.name),
    FOR_AGENTS,
  );
  assert.deepEqual(
    FEEDBACK_TOOLS.find((x) => x.name === 'feedback_list').inputSchema.properties.state.enum.slice(1, -1),
    ['new', 'chosen', 'being fixed', 'done', 'not now'],
  );
  const sent = await tool('feedback_send', { kind: 'bug', text: 'Cords vanish' });
  assert.ok(!sent.isError, sent.content[0].text);
  const { tickets } = (await tool('feedback_list')).structuredContent;
  assert.deepEqual(
    tickets.map((x) => [x.starts, x.sent_by]),
    [['Cords vanish', 'an agent']],
  );
  assert.equal((await tool('feedback_get', { ticket: tickets[0].ticket })).structuredContent.wrote, 'Cords vanish');
  const no = await tool('feedback_send', { kind: 'bug', text: ' ' });
  assert.ok(no.isError);
  assert.match(no.content[0].text, /Write what happened/);
});
test('the filters an agent may choose are the ones there are', () => {
  assert.deepEqual(
    BOARD_TOOLS.find((x) => x.name === 'board_add_card').inputSchema.properties.filter.enum,
    Object.keys(FILTERS),
  );
});
test('pictures of a tested card come as pictures, and only from that tool', async (t) => {
  const { store, cleanup } = tempStore();
  t.after(cleanup);
  const boards = {
      ...makeBoards({ url: 'http://x', token: 'x' }),
      call: async () => ({ state: 'tested', pictures: ['data:image/png;base64,QUJD', 'https://x/y.png'] }),
    },
    { handle } = makeMcp(store, { boards });
  const run = async (name) =>
    (await handle({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: {} } })).result;
  const r = await run('artifact_test');
  assert.deepEqual(r.content[1], { type: 'image', data: 'QUJD', mimeType: 'image/png' });
  assert.equal(r.content.length, 2);
  assert.deepEqual(r.structuredContent, { state: 'tested' });
  assert.deepEqual((await run('board_picture')).content[1], r.content[1]);
  assert.equal((await run('artifact_get')).content.length, 1);
  // At /mcp/answers too, for what comes with a message.
  const few = async (name) =>
    (await handle({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: {} } }, null, true)).result;
  for (const name of ['messages_take', 'card_chat']) {
    const r = await few(name);
    assert.deepEqual(
      [r.content[1], r.content.length, r.structuredContent],
      [{ type: 'image', data: 'QUJD', mimeType: 'image/png' }, 2, { state: 'tested' }],
      name,
    );
    assert.equal(r.content[0].text.includes('QUJD'), false);
  }
  assert.equal((await few('board_get')).content.length, 1);
});
