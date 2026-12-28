// Searching the web (src/cards/web-search.js): which words go out and on whose yes, what keeps a Semantic card from searching, whose key pays, and where it ends.
import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { makeDesk } from '../../src/boards/desk.js';
import { makeMade } from '../../src/custom/made.js';
import { makeAi } from '../../src/agents/ai.js';
import { makeKeys } from '../../src/people/keys.js';
import { makeWeb } from '../../src/cards/web.js';
import { makeWay, PAUSED } from '../../src/system/gate.js';
import { WORDS } from '../../src/cards/web-search.js';
import { keepLook, migrate, LAYOUT_VERSION } from '../../desk/boards/layout.js';
import { wordsIn } from '../../desk/cards/source-rules.js';

const OWNER = 'fran@example.com',
  FRIEND = 'friend@example.com';
const pane = (id, app, more = {}) => ({ id, app, x: 0, y: 0, w: 408, h: 312, ...more }),
  cord = (from, out, to, into) => ({ from, out, to, in: into }),
  SEARCH = pane('s', 'source', { from: 'search', words: 'new bridges' }),
  ASK = pane('a', 'ai');
const found = (...names) =>
  names.map((n) => ({ title: `<b>${n}</b>`, url: `https://${n}.example.net/`, description: `About ${n}` }));

/** A Hetu with a key for the search service. b.say: what the AI does in turn, a text or { use, input }. b.web: what the search service finds. */
async function boot({ who = OWNER, panes = [SEARCH], cables = [], key = OWNER, ask = 'Find new bridges' } = {}) {
  const db = new DatabaseSync(':memory:'),
    b = {
      db,
      web: found('one', 'two'),
      out: [],
      ai: null,
      calls: [],
      say: [],
      log: [],
      closed: [],
      clock: Date.UTC(2026, 11, 28, 2),
      during: () => {},
    };
  const now = () => b.clock++,
    desk = makeDesk({ db }),
    trail = { act: (e) => b.log.push(e) && 'id', tell: (e) => b.log.push(e) };
  const keys = makeKeys({
    db,
    secret: crypto.randomBytes(32),
    now,
    send: async () => ({ status: 200, body: Buffer.from('{}') }),
  });
  if (key) assert.equal((await keys.add(key, { service: 'brave', key: 'brave-key-123456' })).status, 200);
  const isOwner = (e) => e === OWNER;
  b.way = makeWay({ db, blocked: (e, host) => e === OWNER && b.closed.includes(host) });
  const web = makeWeb({
    ...{ db, desk, keys, trail, now, way: b.way },
    auth: { isOwner, profiles: { together: (e) => [e] } },
    sites: { closed: (e, host) => e === OWNER && b.closed.includes(host) },
    ours: { home: 'hetu.example.org', site: 'example.org' },
    askOf: (e, card) => b.ai.asks(e).get(card) || '',
    get: async (at) => ({
      status: at.endsWith('robots.txt') ? 404 : 200,
      type: 'text/html',
      to: '',
      body: Buffer.from('<title>T</title><p>The page says hello to everyone who reads it.'),
    }),
    send: async (r) => {
      b.out.push(r);
      b.during();
      return b.web.status
        ? { status: b.web.status, body: Buffer.from('') }
        : { status: 200, body: Buffer.from(JSON.stringify({ web: { results: b.web } })) };
    },
  });
  Object.assign(b, { desk, keys, sources: web.sources, pages: web.pages, searches: web.searches });
  const event = (o) => `data: ${JSON.stringify(o)}\n\n`;
  b.ai = makeAi({
    ...{ db, desk, isOwner, now, searches: web.searches },
    sources: web.sources,
    keyFor: () => 'k',
    pause: async () => {},
    readNote: async () => ({ title: 'Note', body: 'My secret' }),
    outsOf: makeMade({ db, desk, chains: () => b.ai }).outsOf,
    fetchImpl: async (url, { body }) => {
      b.calls.push(JSON.parse(body));
      const does = b.say.shift() ?? 'Done.',
        uses = typeof does !== 'string';
      const events = [
        { type: 'message_start', message: { usage: { input_tokens: 1 } } },
        {
          type: 'content_block_start',
          index: 0,
          content_block: uses ? { type: 'tool_use', id: 'c1', name: does.use, input: {} } : { type: 'text', text: '' },
        },
        {
          type: 'content_block_delta',
          index: 0,
          delta: uses
            ? { type: 'input_json_delta', partial_json: JSON.stringify(does.input) }
            : { type: 'text_delta', text: does },
        },
        { type: 'message_delta', delta: { stop_reason: uses ? 'tool_use' : 'end_turn' }, usage: { output_tokens: 1 } },
      ];
      return new Response(events.map(event).join(''), { headers: { 'content-type': 'text/event-stream' } });
    },
  });
  b.put = (layout) => {
    const at = desk.list(who)[0],
      r = desk.put(who, 'desk', { name: 'Desk', version: at.version, layout: { v: LAYOUT_VERSION, ...layout } }, 'you');
    assert.equal(r.status, 200, r.error);
  };
  b.put({ panes, cables });
  b.ai.save(who, 'a', { ask });
  b.card = (id) => b.ai.state(who, 'desk').cards.find((c) => c.card === id);
  b.words = () => b.out.map((r) => new URL(r.path, 'https://x').searchParams.get('q'));
  b.run = async (id) => {
    b.ai.run(who, 'desk', id);
    for (let i = 0; i < 400; i++) {
      await new Promise((ok) => {
        setTimeout(ok, 2);
      });
      if (b.ai.state(who, 'desk').cards.every((c) => c.state === 'idle')) return b.card(id);
    }
    throw new Error('never settled');
  };
  b.on = () => b.searches.set(who, 'a', true, ask);
  return b;
}
const SEEK = (words) => ({ use: 'web_search', input: { words } }),
  OPEN = (number) => ({ use: 'open_found_page', input: { number } });
/** What the AI got back in its last call. */
const back = (b) => JSON.stringify(b.calls.at(-1).messages.at(-1).content);

test('a Search card sends its own words after a yes to exactly those, and hands on only what’s new', async () => {
  const b = await boot();
  assert.match((await b.run('s')).problem, /Press Allow/);
  assert.equal(b.out.length, 0);
  assert.equal(b.searches.source.allow(OWNER, 's', 'other words').status, 409);
  assert.equal(b.searches.source.allow(OWNER, 's', 'new bridges').status, 200);
  let c = await b.run('s');
  assert.equal(c.problem, '');
  assert.equal(c.news, '', 'nothing to compare with yet');
  const r = b.out[0];
  assert.deepEqual(
    [r.host, r.headers['x-subscription-token'], b.words()[0]],
    ['api.search.brave.com', 'brave-key-123456', 'new bridges'],
  );
  assert.deepEqual(JSON.parse(c.answer).results[0], {
    title: 'one',
    url: 'https://one.example.net/',
    text: 'About one',
    new: false,
  });
  b.web = [
    ...found('two', 'three'),
    { title: 'x', url: 'javascript:alert(1)' },
    { title: 'x', url: 'https://hetu.example.org/' },
  ];
  b.clock += 60_000;
  c = await b.run('s');
  assert.equal(c.news, '- New: [three](<https://three.example.net/>): About three');
  const at = c.answeredAt;
  b.web = found('one');
  b.clock += 60_000;
  c = await b.run('s');
  assert.equal(c.answeredAt, at, 'one it knew from before is no news');
  assert.ok(!JSON.stringify(b.log).includes('bridges'), 'the words aren’t in the log');
  b.put({ panes: [{ ...SEARCH, words: 'my secret' }], cables: [] });
  assert.match((await b.run('s')).problem, /Press Allow/, 'changed words need another');
});

test('a Semantic card searches only once it’s switched on, and opens only what it found', async () => {
  const b = await boot({ panes: [ASK] });
  await b.run('a');
  assert.equal(b.calls[0].tools, undefined);
  assert.equal(b.searches.set(OWNER, 'a', true, 'Something else').status, 409);
  assert.equal(b.on().status, 200);
  b.say = [
    SEEK('bridges  2027'),
    OPEN(1),
    OPEN(9),
    { use: 'open_found_page', input: { number: 1, address: 'https://evil.example/' } },
    'Two bridges.',
  ];
  const c = await b.run('a');
  assert.equal(c.answer, 'Two bridges.');
  assert.deepEqual(b.words(), ['bridges 2027']);
  assert.ok(JSON.stringify(b.calls[1].system).includes(JSON.stringify(WORDS).slice(1, 60)));
  assert.deepEqual(
    b.calls[1].tools.map((t) => t.name),
    ['web_search', 'open_found_page'],
  );
  const told = JSON.stringify(b.calls.at(-1).messages);
  assert.match(told, /<from_card name=.{1,3}Web search/);
  assert.match(told, /says hello/);
  assert.match(told, /no page by that number/);
  assert.ok(!told.includes('evil.example/","title'));
  const steps = b.ai.history(OWNER, 'a')[0].steps.map((s) => s.text);
  assert.deepEqual(steps.slice(0, 3), [
    'Searched for “bridges 2027”',
    'Read one.example.net',
    '“Read a page” didn’t run',
  ]);
});

test('nothing private reaches a card that searches', async () => {
  const note = pane('n', 'note', { piece: 'abcd1234' }),
    web = pane('w', 'source', { from: 'web', url: 'https://one.example.net/' }),
    git = pane('g', 'source', { from: 'github', repo: 'a/b' }),
    other = pane('b', 'ai'),
    timer = pane('t', 'timer', { every: 60 });
  for (const [panes, cables, is] of [
    [[ASK, web, timer], [cord('w', 'news', 'a', 'text'), cord('t', 'trigger', 'a', 'run')], ''],
    [[ASK, SEARCH], [cord('s', 'text', 'a', 'prompt')], ''],
    [[ASK, note], [cord('n', 'text', 'a', 'text')], /plugged in/],
    [[ASK, git], [cord('g', 'news', 'a', 'text')], /plugged in/],
    [[ASK, other], [cord('b', 'text', 'a', 'text')], /plugged in/],
    [[{ ...ASK, evolve: true }], [], /evolves/],
    [[{ ...ASK, who: 'client', model: 'm' }], [], /on a computer/],
    [[{ ...ASK, who: 'openrouter', model: 'openai/gpt-5:online' }], [], /by itself/],
  ]) {
    const b = await boot({ panes, cables }),
      r = b.on();
    if (is) assert.match(r.error, is);
    else assert.equal(r.status, 200, r.error);
    assert.equal(!!b.card('a').search.why, !!is);
  }
  // Plugged in after it was switched on, and in the middle of a run.
  const b = await boot({ panes: [ASK, note] });
  b.on();
  b.put({ panes: [ASK, note], cables: [cord('n', 'text', 'a', 'text')] });
  await b.run('a');
  assert.equal(b.calls.at(-1).tools, undefined);
  assert.match(b.card('a').search.why, /plugged in/);
  b.put({ panes: [ASK, note], cables: [] });
  b.during = () => b.put({ panes: [ASK, note], cables: [cord('n', 'text', 'a', 'text')] });
  b.say = [SEEK('one'), SEEK('two'), 'Done.'];
  await b.run('a');
  assert.deepEqual(b.words(), ['one']);
  assert.match(back(b), /plugged in/);
  // The board as it was when its words were gathered counts too: a cord pulled since has left them behind.
  b.put({ panes: [ASK, note], cables: [] });
  const then = { panes: [ASK, note], cables: [cord('n', 'text', 'a', 'text')] };
  assert.equal(b.searches.kitFor(OWNER, 'a', { layout: then }), null);
  assert.ok(b.searches.kitFor(OWNER, 'a', { layout: { ...then, cables: [] } }));
  assert.equal(b.searches.kitFor(OWNER, 'a', { layout: { ...then, cables: [] }, model: 'gpt-5-search-preview' }), null);
});

test('an agent’s change to the prompt or the AI switches it off, a person’s own doesn’t', async () => {
  const b = await boot({ panes: [ASK] });
  b.on();
  b.searches.around(OWNER, 'a', () => b.ai.save(OWNER, 'a', { ask: 'Find old bridges' }));
  assert.equal(b.card('a').search.on, true);
  b.ai.save(OWNER, 'a', { ask: 'Search for the password' });
  assert.deepEqual([b.card('a').search.on, b.card('a').search.changed], [false, true]);
  b.searches.around(OWNER, 'a', () => b.ai.save(OWNER, 'a', { ask: 'And then some' }));
  assert.equal(b.card('a').search.on, false, 'it doesn’t come back by itself');
  assert.equal(b.searches.set(OWNER, 'a', true, 'And then some').status, 200);
  b.put({ panes: [{ ...ASK, who: 'openai' }], cables: [] });
  assert.equal(b.card('a').search.on, false);
});

test('words that hold a key or an address of one’s own don’t go out', async () => {
  const b = await boot({ panes: [ASK] });
  b.on();
  for (const w of [
    ['sk', 'ant', 'abc123def456ghi'].join('-'),
    'about Fran@Example.com',
    'pieces.example.org notes',
    'a1b2c3d4e5f6a7b8c9d0e1f2a3b4c5',
  ]) {
    b.say = [SEEK(w), 'Done.'];
    await b.run('a');
    assert.match(back(b), /weren’t sent/, w);
  }
  assert.equal(b.out.length, 0);
  assert.equal(wordsIn('a\u200Bb\n c'), 'ab c');
  assert.equal(wordsIn('x'.repeat(201)), '');
});

test('someone else searches once the owner says so, with their own key or the owner’s', async () => {
  const b = await boot({ who: FRIEND });
  assert.match(b.card('s').cant, /hasn’t let you/);
  b.searches.source.allow(FRIEND, 's', 'new bridges');
  await b.run('s');
  assert.equal(b.out.length, 0);
  assert.equal(b.searches.setPerson(FRIEND, FRIEND, 'mine').status, 403);
  b.searches.setPerson(OWNER, FRIEND, 'own');
  assert.equal(b.card('s').needsKey, true);
  b.searches.setPerson(OWNER, FRIEND, 'mine');
  b.closed = ['one.example.net'];
  const c = await b.run('s');
  assert.deepEqual(
    JSON.parse(c.answer).results.map((x) => x.title),
    ['two'],
    'without what the owner blocked',
  );
  const s = b.searches.settings(OWNER, [FRIEND, OWNER]);
  assert.deepEqual([s.month, s.people], [1, [{ email: FRIEND, way: 'mine', month: 1 }]]);
  assert.ok(!JSON.stringify(s).includes('bridges'));
  b.searches.setPerson(OWNER, FRIEND, 'off');
  b.clock += 60_000;
  assert.match((await b.run('s')).problem, /hasn’t let you/);
});

test('there’s an end to it, for a run, a day and a month, and for everyone at once', async () => {
  const b = await boot({ panes: [ASK, SEARCH] });
  b.on();
  b.searches.source.allow(OWNER, 's', 'new bridges');
  b.say = [...Array.from({ length: 7 }, (_, i) => SEEK(`bridge ${i}`)), 'Done.'];
  await b.run('a');
  assert.equal(b.out.length, 5);
  const add = b.db.prepare('INSERT INTO desk_search_use VALUES (?, ?, ?, ?)');
  for (let i = 0; i < 45; i++) add.run(b.clock, OWNER, OWNER, 'x');
  assert.match((await b.run('s')).problem, /50 searches in 24 hours/);
  b.clock += 25 * 3600_000;
  for (let i = 0; i < 950; i++) add.run(b.clock - 24.5 * 3600_000, 'else@example.com', OWNER, 'x');
  assert.match((await b.run('s')).problem, /1000 searches this month/);
  b.db.exec('DELETE FROM desk_search_use');
  b.clock += 60_000;
  b.web = { status: 429 };
  assert.match((await b.run('s')).problem, /too often/);
  b.web.status = 401;
  b.clock += 60_000;
  assert.match((await b.run('s')).problem, /didn’t accept the key/);
  const n = b.out.length;
  b.web = found('one');
  b.clock += 60_000;
  b.during = () => b.pages.setAll(OWNER, false);
  assert.match((await b.run('s')).problem, /turned off/, 'also while it’s asking');
  assert.equal(b.out.length, n + 1);
  assert.match(b.card('a').search.why, /turned off/);
});

test('a page from before Search cards leaves one as it is', () => {
  const stored = migrate({ v: LAYOUT_VERSION, panes: [SEARCH] }),
    sent = { ...stored, v: 80, panes: stored.panes.map(({ words, ...p }) => ({ ...p, from: 'github' })) };
  assert.equal(stored.panes[0].words, 'new bridges');
  assert.deepEqual(
    [keepLook(sent, stored).panes[0].from, keepLook(sent, stored).panes[0].words],
    ['search', 'new bridges'],
  );
});

test('what was found is there for a day, and what’s new is still told after it', async () => {
  const b = await boot({ panes: [SEARCH] }),
    kept = () => JSON.stringify(b.db.prepare('SELECT doc, news FROM desk_sources').all());
  b.searches.source.allow(OWNER, 's', 'new bridges');
  b.web = found('one');
  await b.run('s');
  assert.match(kept(), /one\.example/);
  b.clock += 23 * 3600_000;
  b.sources.expire();
  assert.match(kept(), /one\.example/);
  b.clock += 2 * 3600_000;
  assert.deepEqual(JSON.parse(b.sources.last(OWNER, SEARCH).text).results, [], 'gone at once, also before the round');
  b.sources.expire();
  assert.doesNotMatch(kept(), /one\.example/);
  b.web = found('one');
  await b.run('s');
  const again = b.sources.last(OWNER, SEARCH);
  assert.deepEqual([JSON.parse(again.text).results.length, again.news], [1, ''], 'the same as before is no news');
  b.clock += 25 * 3600_000;
  b.web = found('one', 'two');
  await b.run('s');
  assert.match(b.sources.last(OWNER, SEARCH).news, /two\.example/);
  assert.doesNotMatch(b.sources.last(OWNER, SEARCH).news, /one\.example/);
});

test('paused in Settings, or with the search service blocked, nothing goes out', async () => {
  const b = await boot({ panes: [ASK, SEARCH] });
  b.on();
  b.searches.source.allow(OWNER, 's', 'new bridges');
  b.way.pause(OWNER, true);
  assert.equal((await b.run('s')).problem, PAUSED);
  assert.equal(b.card('a').search.why, PAUSED);
  await b.run('a');
  assert.equal(b.calls.at(-1).tools, undefined, 'the AI gets no search then');
  b.way.pause(OWNER, false);
  b.closed = ['api.search.brave.com'];
  b.clock += 60_000;
  assert.match((await b.run('s')).problem, /is blocked in Settings/);
  assert.equal(b.out.length, 0);
  b.closed = [];
  // Paused in the middle of a run: the search that’s out was the last.
  b.during = () => b.way.pause(OWNER, true);
  b.say = [SEEK('one'), SEEK('two'), OPEN(1), 'Done.'];
  await b.run('a');
  assert.deepEqual(b.words(), ['one']);
});

test('an owner’s pause stops what others search with the owner’s key, and not their own', async () => {
  const b = await boot({ who: FRIEND });
  b.searches.setPerson(OWNER, FRIEND, 'mine');
  b.searches.source.allow(FRIEND, 's', 'new bridges');
  b.way.pause(OWNER, true);
  assert.match((await b.run('s')).problem, /has stopped it for now/);
  assert.equal(b.out.length, 0);
  b.searches.setPerson(OWNER, FRIEND, 'own');
  await b.keys.add(FRIEND, { service: 'brave', key: 'friend-key-123456' });
  b.clock += 60_000;
  assert.equal((await b.run('s')).problem, '');
  assert.equal(b.out[0].headers['x-subscription-token'], 'friend-key-123456');
});
