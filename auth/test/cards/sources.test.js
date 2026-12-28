import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { makeDesk } from '../../src/boards/desk.js';
import { makeMade } from '../../src/custom/made.js';
import { makeUses } from '../../src/agents/uses.js';
import { makeAi } from '../../src/agents/ai.js';
import { github, makeSources } from '../../src/cards/sources.js';
import { keepLook, migrate, LAYOUT_VERSION } from '../../desk/boards/layout.js';
import { repoOf } from '../../desk/cards/source-rules.js';

const E = 'fran@example.com',
  REPO = 'me/app';
const pane = (id, app, more = {}) => ({ id, app, x: 0, y: 0, w: 408, h: 312, ...more });
const cord = (from, to, out = 'text', into = out === 'trigger' ? 'run' : 'text') => ({ from, out, to, in: into });
const sse = (text) =>
  [
    { type: 'message_start', message: { usage: { input_tokens: 9 } } },
    { type: 'content_block_delta', delta: { type: 'text_delta', text } },
    { type: 'message_delta', delta: { stop_reason: 'end_turn' }, usage: { output_tokens: 3 } },
  ]
    .map((e) => `event: ${e.type}\ndata: ${JSON.stringify(e)}\n\n`)
    .join('');
const pull = (number, title, more = {}) => ({
  number,
  title,
  head: { ref: `b${number}` },
  base: { ref: 'main' },
  draft: false,
  created_at: '2026-12-23T01:00:00Z',
  merged_at: null,
  ...more,
});
const deploy = (id, started, conclusion = 'success') => ({
  id,
  name: 'Deploy',
  path: '.github/workflows/deploy.yml',
  status: conclusion ? 'completed' : 'in_progress',
  conclusion,
  display_title: `Run ${id}`,
  head_sha: 'a'.repeat(40),
  created_at: started,
  updated_at: started,
});

/** A pretend GitHub: hub.open, hub.closed, hub.runs, and hub.refuse(url) to answer something else. */
function hubOf() {
  const hub = {
    open: [pull(1, 'Lamp', { draft: true }), pull(2, 'Door')],
    closed: [],
    runs: [deploy(1, '2026-12-23T00:00:00Z')],
    asked: [],
    refuse: () => null,
    before: async () => {},
  };
  hub.fetch = async (url, o) => {
    hub.asked.push({ url: String(url), ...o });
    await hub.before(url);
    const no = hub.refuse(String(url));
    if (no) return new Response('{}', { status: no });
    const u = new URL(url),
      at = (u.searchParams.get('page') - 1) * 25,
      is = u.pathname.endsWith('/pulls')
        ? hub[u.searchParams.get('state')].slice(at, at + 25)
        : u.pathname.endsWith('/actions/runs')
          ? { workflow_runs: hub.runs }
          : { default_branch: 'main' };
    return new Response(JSON.stringify(is));
  };
  return hub;
}
/** Hetu with one board: a Timer into a GitHub card, whose News goes to a Semantic card. */
function boot({ panes, cables, owner = () => true, token = 'ghp_x', wired = true, perDay } = {}) {
  const db = new DatabaseSync(':memory:'),
    desk = makeDesk({ db }),
    made = makeMade({ db, desk, chains: () => ai }),
    hub = hubOf(),
    prompts = [],
    clock = { at: Date.UTC(2026, 11, 24, 2) },
    now = () => clock.at++;
  desk.list(E);
  const put = (layout) => {
    const b = desk.list(E)[0],
      r = desk.put(E, 'desk', { name: 'Desk', version: b.version, layout: { v: LAYOUT_VERSION, ...layout } }, 'you');
    assert.equal(r.status, 200, r.error);
  };
  put({
    panes: panes || [
      pane('t', 'timer', { every: 5, on: true }),
      pane('g', 'source', { from: 'github', repo: REPO }),
      pane('a', 'ai'),
    ],
    cables: cables || [cord('t', 'g', 'trigger'), cord('g', 'a', 'news')],
  });
  const sources = makeSources({ db, now, kinds: { github: github({ tokenFor: () => token, fetchImpl: hub.fetch }) } });
  const ai = makeAi({
    db,
    desk,
    sources: wired ? sources : null,
    isOwner: () => owner(),
    keyFor: () => 'k',
    pause: async () => {},
    now,
    readNote: async () => null,
    outsOf: made.outsOf,
    ...(perDay === undefined ? {} : { perDay }),
    fetchImpl: async (_, o) => {
      prompts.push(o.body);
      return new Response(sse('hello'));
    },
  });
  ai.withTools(makeUses({ db, desk, made, now }));
  ai.save(E, 'a', { ask: 'Sum it up' });
  const b = { db, desk, made, ai, hub, prompts, clock, put, sources };
  b.card = (id = 'g') => ai.state(E, 'desk').cards.find((c) => c.card === id);
  b.settle = async () => {
    for (let i = 0; i < 400; i++) {
      await new Promise((r) => setTimeout(r, 2));
      if (ai.state(E, 'desk').cards.every((c) => c.state === 'idle')) return;
    }
    throw new Error('never settled');
  };
  b.run = async (from = 'g') => {
    const r = ai.run(E, 'desk', from);
    await b.settle();
    return r;
  };
  return b;
}

test('it reads GitHub, and says what isn’t known', async () => {
  const b = boot();
  b.hub.closed = [
    pull(3, 'Old', { merged_at: '2026-12-22T01:00:00Z' }),
    pull(4, 'New', { merged_at: '2026-12-23T05:00:00Z' }),
    pull(5, 'Side', { merged_at: '2026-12-22T01:00:00Z', base: { ref: 'other' } }),
    pull(6, 'Dropped'),
  ];
  assert.equal((await b.run()).status, 200);
  const is = JSON.parse(b.card().answer);
  assert.deepEqual(
    is.open.map((p) => [p.number, p.draft, p.url]),
    [
      [1, true, 'https://github.com/me/app/pull/1'],
      [2, false, 'https://github.com/me/app/pull/2'],
    ],
  );
  assert.deepEqual(Object.fromEntries(is.merged.map((p) => [p.number, p.live])), { 3: true, 4: false, 5: null });
  assert.equal(is.deploys[0].state, 'done');
  assert.equal(b.card().news, '');
  assert.equal(b.prompts.length, 0, 'the first look has no news');
  assert.ok(
    b.hub.asked.every(
      (a) => new URL(a.url).host === 'api.github.com' && !a.method && a.headers.authorization === 'Bearer ghp_x',
    ),
  );
  assert.ok(!b.card().answer.includes('ghp_x'));
  b.hub.refuse = (u) => (u.includes('/actions/') ? 403 : null);
  await b.run();
  const less = JSON.parse(b.card().answer);
  assert.equal(less.deploys, null);
  assert.ok(less.merged.every((p) => p.live === null));
  assert.equal(b.card().problem, '');
  b.hub.refuse = (u) => (u.includes('/pulls') ? 403 : null);
  await b.run();
  assert.match(b.card().problem, /“Pull requests: Read-only”/);
});

test('a Timer keeps it going with the page closed; what comes after runs only when something changed', async () => {
  const b = boot(),
    tick = async (min) => {
      b.clock.at += min * 60e3;
      await b.ai.tick();
      await b.settle();
    };
  await tick(0);
  await tick(6);
  const first = b.card();
  assert.ok(first.answer);
  assert.equal(b.prompts.length, 0);
  await tick(6);
  assert.equal(b.prompts.length, 0, 'nothing changed');
  assert.ok(b.card().checkedAt > first.checkedAt);
  assert.equal(b.card().answeredAt, first.answeredAt);
  b.hub.open = [pull(1, 'Lamp'), pull(7, 'A [new](http://x.example) *one*\n# Big')];
  b.hub.closed = [pull(2, 'Door', { merged_at: '2026-12-24T01:00:00Z' })];
  await tick(6);
  assert.equal(b.prompts.length, 1);
  assert.deepEqual(b.card().news.split('\n'), [
    '- Ready for review: [#1](https://github.com/me/app/pull/1) Lamp',
    '- New: [#7](https://github.com/me/app/pull/7) A \\[new\\](http://x.example) \\*one\\* \\# Big',
    '- Merged: [#2](https://github.com/me/app/pull/2) Door',
  ]);
  assert.ok(b.prompts[0].includes('Ready for review'));
  b.hub.runs = [deploy(2, '2026-12-24T01:30:00Z'), ...b.hub.runs];
  await tick(6);
  assert.equal(b.card().news, '- Live: [#2](https://github.com/me/app/pull/2) Door');
  assert.equal(b.prompts.length, 2);
  b.hub.open[0].title = 'Lamp, better';
  await tick(6);
  assert.match(b.card().answer, /better/);
  assert.match(b.card().news, /Live/, 'a new title is no news');
  assert.equal(b.prompts.length, 2);
});

test('the same failure goes on once, and says so again only after it worked', async () => {
  const b = boot({ cables: [cord('g', 'a', 'failed')] });
  await b.run();
  b.hub.refuse = () => 500;
  await b.run();
  assert.equal(b.prompts.length, 1);
  assert.match(b.card().problem, /just now/);
  assert.ok(b.card().answer, 'what it had stays');
  await b.run();
  assert.equal(b.prompts.length, 1);
  b.hub.refuse = () => null;
  await b.run();
  assert.equal(b.card().problem, '');
  b.hub.refuse = () => 500;
  await b.run();
  assert.equal(b.prompts.length, 2);
});

test('another repo chosen meanwhile isn’t mixed up with the last', async () => {
  const b = boot();
  await b.run();
  const panes = (repo) => ({ panes: [pane('g', 'source', { from: 'github', repo })], cables: [] });
  b.put(panes('me/other'));
  assert.equal(b.card().answer, '', 'what it read was of the other');
  let once = true;
  b.hub.before = async () => {
    if (once) {
      once = false;
      b.put(panes('me/third'));
    }
  };
  await b.run();
  assert.equal(b.card().answer, '');
  await b.run();
  assert.equal(JSON.parse(b.card().answer).repo, 'me/third');
});

test('called again and again, it looks at most every 30 seconds, and once more after the last call', async () => {
  const b = boot({
      panes: [pane('h', 'hook', { on: true }), pane('g', 'source', { from: 'github', repo: REPO })],
      cables: [cord('h', 'g', 'trigger')],
    }),
    secret = b.ai.hook(E, 'desk', 'h').token,
    looks = () => b.hub.asked.filter((a) => a.url.endsWith(`/repos/${REPO}`)).length;
  const call = async () => {
    assert.equal(b.ai.called(secret, 'x').status, 202);
    await b.settle();
  };
  await call();
  assert.equal(looks(), 1);
  b.hub.open = [pull(9, 'Late')];
  for (let i = 0; i < 5; i++) await call();
  assert.equal(looks(), 1);
  await b.ai.tick();
  await b.settle();
  assert.equal(looks(), 1, 'too early');
  b.clock.at += 31e3;
  await b.ai.tick();
  await b.settle();
  assert.equal(looks(), 2);
  assert.match(b.card().news, /Late/);
  b.clock.at += 31e3;
  await b.ai.tick();
  await b.settle();
  assert.equal(looks(), 2, 'once');
  await b.run();
  await b.run();
  assert.equal(looks(), 4, 'by hand, at once');
});

test('many cards look one after another; a long list in pages, and closed ones are told apart', async () => {
  const ids = Array.from({ length: 6 }, (_, i) => `g${i}`),
    b = boot({
      panes: [
        pane('t', 'timer', { every: 5, on: true }),
        ...ids.map((id) => pane(id, 'source', { from: 'github', repo: REPO })),
      ],
      cables: ids.map((id) => cord('t', id, 'trigger')),
    });
  let going = 0,
    most = 0;
  b.hub.before = async () => {
    most = Math.max(most, ++going);
    await new Promise((r) => setTimeout(r, 1));
    going--;
  };
  b.hub.open = Array.from({ length: 60 }, (_, i) => pull(100 - i, `P${100 - i}`));
  await b.ai.tick();
  b.clock.at += 6 * 60e3;
  await b.ai.tick();
  await b.settle();
  assert.equal(most, 1);
  for (const id of ids) assert.equal(JSON.parse(b.card(id).answer).open.length, 50, id);
  b.hub.closed = [b.hub.open.shift()];
  await b.run('g0');
  assert.match(b.card('g0').news, /Closed: \[#100\]/);
  assert.doesNotMatch(b.card('g0').news, /Closed: \[#(?!100)/);
});

test('only an owner’s, only with the internet, and no AI’s limit in the way', async () => {
  let mine = true;
  const b = boot({ owner: () => mine, perDay: 0 });
  await b.run();
  assert.ok(b.card().answer);
  mine = false;
  await b.run();
  assert.match(b.card().problem, /belongs to/);
  assert.equal(b.card().answer, '');
  const off = boot({ wired: false });
  await off.run();
  assert.match(off.card().problem, /aren’t set up/);
});

test('a Webhook’s trigger makes it look at once, whatever was sent', async () => {
  const b = boot({
    panes: [pane('h', 'hook', { on: true }), pane('g', 'source', { from: 'github', repo: REPO })],
    cables: [cord('h', 'g', 'trigger')],
  });
  const secret = b.ai.hook(E, 'desk', 'h').token;
  assert.equal(b.ai.called(secret, 'x'.repeat(60_000)).status, 202);
  await b.settle();
  assert.ok(b.card().answer);
  b.put({
    panes: [pane('h', 'hook', { on: true }), pane('g', 'source', { from: 'github', repo: REPO }), pane('a', 'ai')],
    cables: [cord('h', 'g', 'trigger'), cord('h', 'a')],
  });
  assert.equal(b.ai.called(secret, 'x'.repeat(60_000)).status, 413);
});

test('an agent may place one, but not read it or lead it into a card of its own', async () => {
  const b = boot({ panes: [], cables: [] }),
    tool = (n, a) => b.made.tool(E, n, a);
  const a = tool('artifact_make', {
    name: 'List',
    code: '<main class="card-root"></main>',
    board: 'desk',
    inlets: [{ name: 'data', type: 'text', label: 'Data' }],
    outlets: [],
  });
  const r = tool('board_add_card', { board: 'desk', kind: 'source', repo: REPO }),
    layout = b.desk.list(E)[0].layout,
    g = layout.panes.find((p) => p.app === 'source');
  assert.ok(g, JSON.stringify(r));
  assert.equal(g.repo, REPO);
  assert.equal(g.wait, true);
  const m = layout.panes.find((p) => p.app === 'made');
  assert.ok(m, JSON.stringify(a));
  assert.match(
    tool('board_cords', { board: 'desk', plug: [{ from: g.id, out: 'text', to: m.id, in: 'data' }] }).message,
    /Only Fran can plug/,
  );
  b.put({ ...layout, panes: layout.panes.map(({ wait, ...p }) => p) });
  await b.run(g.id);
  assert.match(b.card(g.id).answer, /Lamp/);
  const seen = JSON.stringify([tool('board_get', { board: 'desk' }), tool('board_get', { board: 'desk', card: g.id })]);
  assert.ok(!seen.includes('Lamp'), 'not what it holds');
  assert.ok(seen.includes(REPO));
});

test('a board from before Source cards keeps what one is set to', () => {
  const stored = migrate({ v: LAYOUT_VERSION, panes: [pane('g', 'source', { from: 'github', repo: REPO })] }),
    sent = { ...stored, v: 34, panes: stored.panes.map(({ from, repo, ...p }) => p) };
  assert.equal(keepLook(sent, stored).panes[0].repo, REPO);
  assert.equal(
    migrate({ v: LAYOUT_VERSION, panes: [pane('g', 'source', { from: 'constructor', repo: '../..' })] }).panes[0].repo,
    undefined,
  );
});

test('a repo’s name, from what someone types', () => {
  for (const [said, is] of [
    ['me/app', 'me/app'],
    [' https://github.com/me/app.git ', 'me/app'],
    ['github.com/me/app/pulls?q=1', 'me/app'],
    ['me', ''],
    ['me/..', ''],
    ['', ''],
  ])
    assert.equal(repoOf(said), is, said);
});
