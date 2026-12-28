// A page of a connected app on a card (src/agents/app-pages.js), with a pretend Notion.
import test from 'node:test';
import assert from 'node:assert/strict';
import { textOut } from '../../desk/cards/app-page-rules.js';
import { KINDS } from '../../src/boards/boardfile.js';
import { makeCopies } from '../../src/boards/copies.js';
import { MOST, pageId, readFound, readPage, toMarkdown } from '../../src/agents/app-page-text.js';
import { READS as PAGE_READS } from '../../src/agents/app-pages.js';
import { CHECKED } from '../../src/agents/app-checked.js';
import { doesOf } from '../../src/agents/app-gate.js';
import { canFollow } from '../../desk/boards/linked-rules.js';
import { DAY, FRAN, world } from './apps-world.js';
import { READS } from './pretend-app.js';

const NOTION = 'https://mcp.notion.com/mcp',
  OTTER = '1'.repeat(32),
  HERON = '2'.repeat(32),
  TABLE = '3'.repeat(32),
  LINK = `https://www.notion.so/Otter-${OTTER}`;
const obj = (properties, required) => ({ type: 'object', properties, required }),
  str = { type: 'string' };
const TOOLS = [
  {
    name: 'notion-search',
    annotations: READS,
    inputSchema: obj({ query: str, page_size: { type: 'number' } }, ['query']),
  },
  { name: 'notion-fetch', annotations: READS, inputSchema: obj({ id: str }, ['id']) },
];
const sent = (id, title, text, more = {}) =>
  JSON.stringify({
    metadata: { type: 'page' },
    title,
    url: `https://app.notion.com/p/${id}`,
    text: `<page url="https://app.notion.com/p/${id}">\n<ancestor-path>\n<parent-page title="Secret plans"/>\n</ancestor-path>\n<content>\n${text}\n</content>\n</page>`,
    page_last_edited_at: '2026-12-20T10:00:00.000Z',
    ...more,
  });

const until = async (is) => {
  for (let i = 0; i < 100; i++) {
    if (await is()) return;
    await new Promise((go) => {
      setTimeout(go, 20);
    });
  }
  assert.fail('it never came');
};
/** Hetu signed in to the pretend Notion, with two such cards, a note and a prompt on a board. api(card, step, body): the desk's own request. */
async function notion(t, more) {
  const w = await world(t, { app: { url: NOTION, issuer: 'https://mcp.notion.com' }, ...more });
  const pages = new Map([
    [OTTER, sent(OTTER, 'Otter', 'Swims at **dawn**.')],
    [HERON, sent(HERON, 'Heron', 'Waits.')],
    [TABLE, JSON.stringify({ metadata: { type: 'database' }, title: 'Animals', text: '<database>' })],
  ]);
  w.pages = pages;
  w.a.tools = structuredClone(TOOLS);
  w.a.about = { scopes_supported: ['all'] };
  const text = (s, isError) => ({ content: [{ type: 'text', text: s }], ...(isError ? { isError } : {}) });
  w.a.answer = ({ params: { name, arguments: a } }) =>
    name === 'notion-search'
      ? text(
          JSON.stringify({
            results: [
              { id: OTTER, title: 'Otter', type: 'page', path: 'Animals' },
              { id: TABLE, title: 'Animals', type: 'database' },
            ],
          }),
        )
      : pages.has(a.id)
        ? text(pages.get(a.id))
        : text('{"status":404,"code":"object_not_found"}', true);
  assert.equal((await w.signIn({ kind: 'notion' })).came.headers.get('location'), '/?apps');
  w.id = (await w.apps())[0].id;
  const board = w.desk.list(FRAN)[0];
  w.board = board.id;
  w.put = (panes, cables = []) => {
    const b = w.desk.list(FRAN).find((x) => x.id === board.id);
    const r = w.desk.put(FRAN, b.id, {
      name: 'Desk',
      version: b.version,
      layout: { panes: panes.map((p, i) => ({ x: i * 500, y: 0, w: 400, h: 400, ...p })), cables },
    });
    assert.equal(r.status, 200);
  };
  w.put([
    { id: 'one', app: 'apppage' },
    { id: 'two', app: 'apppage' },
    { id: 'n', app: 'note', piece: 'note1' },
  ]);
  w.api = async (card, step = '', body = null, method = body ? 'POST' : 'GET') => {
    const r = await w.call(`/desk/api/app-pages/${card}${step && `/${step}`}`, {
      method,
      headers: { origin: w.base },
      ...(body ? { body } : {}),
    });
    return { status: r.status, ...(await r.json()) };
  };
  w.choose = (card, what) => w.api(card, '', { app: w.id, what }, 'PUT');
  w.fetched = () => w.a.calls.filter((c) => c.name === 'notion-fetch').length;
  return w;
}

test('a page is found by name, chosen, and shown with its text', async (t) => {
  const w = await notion(t);
  const none = await w.api('one');
  assert.equal(none.page, null);
  assert.deepEqual(none.apps, [{ id: w.id, kind: 'notion', name: 'Notion', over: false }]);
  const { found } = await w.api('one', 'find', { app: w.id, words: 'ott' });
  assert.deepEqual(found, [{ id: OTTER, title: 'Otter', path: 'Animals' }], 'only pages');
  const r = await w.choose('one', OTTER);
  assert.equal(r.status, 200, r.error);
  assert.equal(r.page.title, 'Otter');
  assert.equal(r.page.text, 'Swims at **dawn**.');
  assert.equal(r.page.url, `https://www.notion.so/${OTTER}`);
  assert.equal(r.page.edited, Date.parse('2026-12-20T10:00:00.000Z'));
  assert.equal(JSON.stringify(r).includes('Secret plans'), false, 'the pages above it aren’t passed on');
  assert.equal((await w.choose('two', LINK)).page.title, 'Otter', 'a link does too');
  assert.match((await w.choose('two', 'https://example.com/x')).error, /isn’t a link to a page in Notion/);
  assert.match((await w.choose('two', TABLE)).error, /database/);
  assert.match((await w.choose('two', '9'.repeat(32))).error, /gone/);
  assert.equal((await w.api('two')).page.title, 'Otter', 'what it had stays');
});

test('a page is read again after a minute, or on a press, once for all its cards', async (t) => {
  const w = await notion(t);
  await w.choose('one', OTTER);
  await w.choose('two', OTTER);
  const n = w.fetched();
  w.pages.set(OTTER, sent(OTTER, 'Otter', 'Sleeps.'));
  assert.equal((await w.api('one', 'look', {})).page.text, 'Swims at **dawn**.');
  assert.equal(w.fetched(), n);
  w.clock.by += 10_000;
  assert.equal((await w.api('one', 'look', { now: true })).page.text, 'Sleeps.', 'a press');
  assert.equal((await w.api('two')).page.text, 'Sleeps.', 'the other card has it too');
  w.clock.by += 61_000;
  await Promise.all([w.api('one', 'look', {}), w.api('two', 'look', {})]);
  assert.equal(w.fetched(), n + 2, 'both looked at once, and it was read once');
});

test('a page that’s gone leaves no text, and trouble leaves what was read', async (t) => {
  const w = await notion(t);
  await w.choose('one', OTTER);
  const was = w.pages.get(OTTER),
    { answer } = w.a;
  w.clock.by += 61_000;
  w.a.answer = () => ({ content: [{ type: 'text', text: 'Busy, come back later' }], isError: true });
  const busy = await w.api('one', 'look', {});
  assert.match(busy.trouble, /couldn’t give that page just now/);
  assert.equal(busy.page.text, 'Swims at **dawn**.');
  w.a.answer = answer;
  w.pages.delete(OTTER);
  const gone = await w.api('one', 'look', {});
  assert.match(gone.trouble, /gone/);
  assert.equal(gone.page.text, '');
  assert.equal(w.db.prepare('SELECT count(*) AS n FROM desk_app_pages').get().n, 0);
  w.pages.set(OTTER, was);
  assert.equal((await w.api('one', 'look', { now: true })).page.text, 'Swims at **dawn**.', 'and it can come back');
});

test('disconnecting forgets the pages and their cards, and the text is sealed until then', async (t) => {
  const w = await notion(t);
  await w.choose('one', OTTER);
  const kept = Buffer.from(w.db.prepare('SELECT box FROM desk_app_pages').get().box);
  assert.equal(kept.includes('dawn'), false);
  assert.equal(JSON.stringify(w.desk.list(FRAN)).includes(OTTER), false, 'the board doesn’t say which page');
  const r = await w.desk_('DELETE', `/${w.id}`);
  assert.equal(r.status, 200, r.error);
  for (const table of ['desk_app_pages', 'desk_app_cards'])
    assert.equal(w.db.prepare(`SELECT count(*) AS n FROM ${table}`).get().n, 0, table);
  const { page, apps } = await w.api('one');
  assert.deepEqual([page, apps], [null, []]);
});

test('only the owner’s desk gets a page, for a card that’s there: no agent, no board file', async (t) => {
  const w = await notion(t);
  await w.choose('one', OTTER);
  const nothing = await w.api('nowhere');
  assert.equal(nothing.status, 404);
  assert.equal((await w.api('n')).status, 404, 'a note isn’t such a card');
  assert.equal((await w.choose('n', OTTER)).status, 404);
  for (const [tool, args] of [
    ['board_get', { board: w.board }],
    ['board_view', { board: w.board }],
    ['card_tools', {}],
    ['card_look', { card: 'one' }],
    ['app_tools', {}],
  ]) {
    const said = JSON.stringify(await w.tool(tool, args));
    for (const secret of ['dawn', OTTER, 'Otter']) assert.equal(said.includes(secret), false, `${tool}: ${secret}`);
  }
  // None of its tools is on for agents, and reading for the card changed none of that.
  assert.ok((await w.apps())[0].tools.every((x) => x.state !== 'on'));
  const n = w.fetched(),
    used = await w.tool('app_use', { tool: `${w.id}/notion-fetch`, inputs: { id: OTTER } });
  assert.equal(used.state, 'not_done');
  assert.equal(w.fetched(), n);
  assert.deepEqual(KINDS.apppage, [], 'a board file has only that the card was there');
  const other = await fetch(`${w.base}/desk/api/app-pages/one`);
  assert.notEqual(other.status, 200, 'nobody signed in');
});

test('a copy shows the same page, and what’s on no board is forgotten', async (t) => {
  const w = await notion(t);
  await w.choose('one', OTTER);
  const copies = makeCopies({ db: w.db, desk: w.desk, made: w.made, apps: w.linked });
  const b = w.desk.list(FRAN)[0],
    r = copies.copy(FRAN, { board: b.id, cards: ['one'] });
  assert.equal(r.status, 200, r.error);
  await new Promise((go) => {
    setImmediate(go);
  });
  const rows = () => w.db.prepare('SELECT card, page FROM desk_app_cards ORDER BY rowid').all();
  assert.equal(rows().length, 2);
  assert.ok(rows().every((x) => x.page === OTTER));
  w.put([{ id: 'one', app: 'apppage' }]);
  w.db.exec('DELETE FROM desk_closed');
  await w.linked.cards.tidy(FRAN);
  assert.deepEqual(
    rows().map((x) => x.card),
    ['one'],
  );
});

test('a chain gets the title and the text', async (t) => {
  const w = await notion(t);
  await w.choose('one', OTTER);
  assert.equal(await w.linked.cards.textOf(FRAN, 'one'), '# Otter\n\nSwims at **dawn**.');
  assert.equal(await w.linked.cards.textOf(FRAN, 'two'), '', 'none chosen');
  assert.equal(await w.linked.cards.textOf(FRAN, 'n'), null);
  assert.equal(textOut(null), '');
});

test('no more than 30 questions a minute', async (t) => {
  const w = await notion(t);
  for (let i = 0; i < 30; i++)
    assert.equal((await w.api('one', 'find', { app: w.id, words: `w${i}` })).status, 200, `${i}`);
  assert.equal((await w.api('one', 'find', { app: w.id, words: 'more' })).status, 429);
  w.clock.by += 61_000;
  assert.equal((await w.api('one', 'find', { app: w.id, words: 'more' })).status, 200);
});

test('Notion’s tags become Hetu’s Markdown', () => {
  const is = (raw, want, why) => assert.equal(toMarkdown(raw), want, why);
  is('# Hi\n\n- a\n- b', '# Hi\n\n- a\n- b');
  is('<callout icon="💡" color="blue">\n\tMind the gap\n</callout>', '> Mind the gap');
  is(
    '<table header-row="true">\n<tr>\n<td>Name</td>\n<td>Age</td>\n</tr>\n<tr>\n<td>Otter</td>\n<td>3 | 4</td>\n</tr>\n</table>',
    '| Name | Age |\n| --- | --- |\n| Otter | 3 \\| 4 |',
  );
  is(
    '<page url="https://www.notion.so/22222222222222222222222222222222">Heron</page>',
    '[Heron](https://www.notion.so/22222222222222222222222222222222)',
  );
  is('<page url="https://evil.example/x">Heron</page>', 'Heron', 'not to another place');
  is('![A pond](https://files.example/a.png?key=1)', '(Picture: A pond)', 'no address of a file');
  is('<span color="red">Red</span> and <mention-date start="2026-12-20"/>x', 'Red and x', 'an unknown tag goes');
  is('```html\n<b>stays</b>\n```', '```html\n<b>stays</b>\n```');
  is('```html\n<b>stays</b>', '```html\n<b>stays</b>', 'never closed');
  is('Use `<b>` and ``a ` b`` or <b>so</b>', 'Use `<b>` and ``a ` b`` or **so**');
  is('a \\< b', 'a \\< b');
  is('<b>never closed', '**never closed**');
  is('<script>alert(1)</script>', 'alert(1)', 'only its words');
});

test('no page is slow to read, whatever is in it', () => {
  const at = performance.now();
  for (const part of [
    '<div>',
    '<',
    '`',
    '`a',
    '\n```',
    '` ``',
    '![',
    '![a](',
    '<b>',
    '<a b ',
    ' ',
    '\t\n',
    '<quote>',
    '<ul><li>',
  ])
    toMarkdown(part.repeat(100_000 / part.length) + 'x');
  toMarkdown(`<table>${`<tr>${'<td>a</td>'.repeat(5000)}</tr>${'<tr><td>b</td></tr>'.repeat(5000)}`}</table>`);
  assert.ok(performance.now() - at < 5000, `${performance.now() - at}`);
});

test('links, long pages and answers that aren’t pages', () => {
  const dashed = '11111111-1111-1111-1111-111111111111';
  assert.equal(pageId(dashed), OTTER);
  assert.equal(pageId(LINK), OTTER);
  assert.equal(pageId(`https://www.notion.so/x?v=1&p=${HERON}`), HERON, 'open over another');
  for (const x of ['', 'otter', `https://notion.so.evil.example/${OTTER}`, `javascript:${OTTER}`, null])
    assert.equal(pageId(x), '', `${x}`);
  const long = readPage(sent(OTTER, 'Long', 'word '.repeat(20_000)), OTTER);
  assert.equal(long.text.length, MOST);
  assert.equal(long.cut, true);
  assert.equal(readPage('not json', OTTER), null);
  assert.equal(readPage('{"text":3}', OTTER), null);
  assert.deepEqual(readFound('{}'), []);
});

test('a card can only look things up: nothing in its table changes anything', () => {
  for (const [kind, its] of Object.entries(PAGE_READS))
    for (const { tool } of [its.find, its.page]) {
      assert.ok(CHECKED[kind].tools[tool], `${tool} is one somebody read`);
      assert.equal(doesOf(kind, { name: tool, annotations: {} }), 'looks', tool);
    }
});

test('what a board says of such a card is only that it’s there', async (t) => {
  const w = await notion(t);
  await w.choose('one', OTTER);
  // A page can't come in with a board, whoever sent it.
  w.put([
    { id: 'one', app: 'apppage' },
    { id: 'x', app: 'apppage', page: OTTER, what: LINK, text: 'dawn', piece: 'p' },
  ]);
  const kept = w.desk.list(FRAN)[0].layout.panes.find((p) => p.id === 'x');
  for (const k of ['page', 'what', 'text', 'piece']) assert.equal(k in kept, false, k);
  assert.equal((await w.api('x')).page, null);
  // Not in a linked copy of a stack, which an agent's change could reach.
  assert.equal(canFollow({ id: 'one', app: 'apppage' }), false);
});

test('a card after it is closed to agents, friends and websites as after a table', async (t) => {
  const w = await notion(t);
  await w.choose('one', OTTER);
  w.put(
    [
      { id: 'one', app: 'apppage' },
      { id: 'after', app: 'ai' },
      { id: 'far', app: 'ai' },
      { id: 'free', app: 'ai' },
    ],
    [
      { from: 'one', out: 'text', to: 'after', in: 'text' },
      { from: 'after', out: 'answer', to: 'far', in: 'text' },
    ],
  );
  // What agents' tools, what friends see, websites and pictures of a board all leave out (rowCards).
  const shut = w.desk.rowCards(FRAN);
  assert.deepEqual(
    ['after', 'far', 'free'].map((id) => shut.has(id)),
    [true, true, false],
  );
});

test('disconnecting ends a reading that’s under way, and signing in again empties the text', async (t) => {
  const w = await notion(t);
  await w.choose('one', OTTER);
  const { answer } = w.a;
  assert.equal((await w.signIn({ again: w.id })).came.headers.get('location'), '/?apps');
  assert.equal((await w.api('one')).page.text, '', 'it may be another account');
  assert.equal((await w.api('one', 'look', {})).page.title, 'Otter');
  w.clock.by += 61_000;
  let asked;
  const began = new Promise((go) => {
    asked = go;
  });
  w.a.answer = () => (asked(), null); // it never answers
  const looking = w.api('one', 'look', {});
  await began;
  w.a.answer = answer;
  const at = Date.now();
  assert.equal((await w.desk_('DELETE', `/${w.id}`)).status, 200);
  assert.equal((await looking).page, null);
  assert.ok(Date.now() - at < 3000, 'at once');
});

test('reading for a card keeps the app, and not an agent that left it alone for 30 days', async (t) => {
  const w = await notion(t);
  assert.equal((await w.let()).status, 200);
  await w.choose('one', OTTER);
  w.clock.by += 29 * DAY;
  await w.api('one', 'look', {});
  w.linked.tidy();
  await new Promise((go) => {
    setTimeout(go, 50);
  });
  assert.deepEqual((await w.apps())[0].lets, [w.one]);
  w.clock.by += 2 * DAY;
  w.linked.tidy();
  await until(async () => (await w.apps())[0]?.lets.length === 0);
  assert.equal((await w.api('one')).page.title, 'Otter', 'the app is still there');
  assert.ok(w.log.some((x) => x.do === 'app-unlet' && x.why === 'unused'));
  const read = w.log.find((x) => x.do === 'app-page' && x.how === 'read');
  assert.equal(read.chars, 'Swims at **dawn**.'.length);
  assert.equal(JSON.stringify(w.log).includes('dawn'), false, 'the trail has no words of it');
});
