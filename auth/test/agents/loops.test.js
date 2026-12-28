import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { makeDesk, migrate } from '../../src/boards/desk.js';
import { makeAi } from '../../src/agents/ai.js';
import { makeMade } from '../../src/custom/made.js';
import { NO_TRAIL, Unwritten } from '../../src/system/trail.js';
import { contest as tryContest } from '../../src/try-contest.js';
import { refusal, roundOf, upstream, foldChain } from '../../desk/cords/patch.js';
import { joinSaved, startUndone } from '../../desk/boards/merge.js';
import { chainSends } from '../../desk/boards/nest.js';

const E = 'fran@example.com';
const cord = (from, out, to, into) => ({ from, out, to, in: into });
const pane = (id, app, more = {}) => ({ id, app, x: 0, y: 0, w: 360, h: 360, ...more });
const sse = (text) =>
  [
    { type: 'message_start', message: { usage: { input_tokens: 9 } } },
    { type: 'content_block_delta', delta: { type: 'text_delta', text } },
    { type: 'message_delta', delta: { stop_reason: 'end_turn' }, usage: { output_tokens: 3 } },
  ]
    .map((e) => `data: ${JSON.stringify(e)}\n\n`)
    .join('');
const until = async (yes) => {
  for (let i = 0; i < 4000; i++) {
    await new Promise((r) => setTimeout(r, 1));
    if (yes()) return;
  }
  throw new Error('never happened');
};

/** Three poets, three judges and a scorekeeper in a loop, started by a Listen card; then a card that announces the winner. */
const POETS = ['p1', 'p2', 'p3'],
  JUDGES = ['j1', 'j2', 'j3'];
const contest = (rounds) => ({
  panes: [
    pane('ear', 'listen', { on: true }),
    pane('loop', 'loop', { rounds }),
    ...POETS.concat(JUDGES).map((id) => pane(id, 'ai', { title: id })),
    pane('score', 'ai'),
    pane('end', 'ai'),
  ],
  cables: [
    cord('ear', 'text', 'loop', 'text'),
    ...POETS.map((p) => cord('loop', 'round', p, 'text')),
    ...POETS.flatMap((p) => JUDGES.map((j) => cord(p, 'text', j, 'text'))),
    ...JUDGES.map((j) => cord(j, 'text', 'score', 'text')),
    cord('loop', 'round', 'score', 'text'),
    cord('score', 'text', 'loop', 'back'),
    cord('loop', 'done', 'end', 'text'),
  ],
});
const PER = 7;
function boot({ panes, cables, reply = (ask) => `did ${ask}`, db = new DatabaseSync(':memory:'), ...more }) {
  const desk = makeDesk({ db }),
    asked = [],
    clock = { at: Date.UTC(2026, 11, 23, 12) };
  desk.list(E);
  if (panes)
    desk.change(E, 'desk', (l) => {
      Object.assign(l, { panes, cables });
    });
  const ai = makeAi({
    db,
    desk,
    keyFor: () => 'k',
    pause: async () => {},
    now: () => clock.at++,
    readNote: async () => null,
    fetchImpl: async (_, o) => {
      const p = JSON.parse(o.body).messages[0].content,
        ask = /Instruction: (.*)$/s.exec(p)[1];
      asked.push({ ask, p });
      const r = await reply(ask, p, asked.length, o);
      return typeof r === 'string' ? new Response(sse(r)) : r;
    },
    ...more,
  });
  for (const p of panes || []) if (p.app === 'ai') ai.save(E, p.id, { ask: p.id });
  const card = (id) => ai.state(E, 'desk').cards.find((c) => c.card === id);
  const idle = () => until(() => ai.state(E, 'desk').cards.every((c) => c.state === 'idle'));
  return { db, desk, ai, asked, card, idle, change: (fn) => desk.change(E, 'desk', fn) };
}
const busy = () => new Response(JSON.stringify({ error: { type: 'overloaded_error', message: 'x' } }), { status: 529 });

test('a contest started by voice waits for its runs to be allowed, then goes 100 rounds, each from the last', async () => {
  const b = boot({
    ...contest(100),
    perDay: 5,
    reply: (ask, p) => (ask === 'score' ? `best after ${/Round (\d+) of/.exec(p)[1]}` : ask),
  });
  assert.equal(b.ai.run(E, 'desk', 'ear', 'you', 'snow on the pine').status, 200);
  await until(() => b.card('loop').asking.length);
  assert.equal(b.asked.length, 0, 'nothing is spent before the yes');
  assert.equal(b.card('loop').loop.most, 100 * PER);
  const [{ chain }] = b.card('loop').asking;
  assert.match(
    b.ai.decide(E, 'desk', 'loop', chain, true).error,
    /up to 700 AI runs/,
    'a yes without the number isn’t enough',
  );
  assert.match(b.ai.decide(E, 'desk', 'loop', chain, true, null, '', 699).error, /up to 700/);
  assert.equal(b.ai.decide(E, 'desk', 'loop', chain, true, null, '', 700).status, 200);
  await b.idle();
  assert.equal(b.asked.length, 701, '700 in the loop and one after it');
  assert.equal(b.card('loop').answer, 'best after 100');
  assert.equal(b.card('loop').problem, '');
  assert.equal(b.card('end').answer, 'end');
  assert.match(b.asked[700].p, /best after 100/);
  const poets = b.asked.filter((x) => x.ask === 'p1');
  assert.match(poets[0].p, /Round 1 of 100\.\n\nsnow on the pine\n<\/incoming>/);
  assert.match(poets[41].p, /Round 42 of 100\.\n\nsnow on the pine\n\nWhat the last round gave:\n\nbest after 41\n/);
  assert.equal(b.ai.left(E), 4, 'only the card after the loop counts towards the day');
  const past = b.ai.history(E, 'loop');
  assert.equal(past.length, 100);
  assert.equal(past[0].answer, 'best after 100');
});

test('Stop ends the loop at once, and it can go on from that round for the runs that are left', async () => {
  let hang = true;
  const b = boot({
    ...contest(4),
    reply: (ask, p, n, o) =>
      hang && n > 9
        ? new Promise((_, no) => o.signal.addEventListener('abort', () => no(o.signal.reason)))
        : ask === 'score'
          ? `best ${/Round (\d+)/.exec(p)[1]}`
          : ask,
  });
  assert.match(b.ai.run(E, 'desk', 'loop', 'you', '').error, /up to 28/);
  assert.equal(b.ai.run(E, 'desk', 'loop', 'you', '', null, null, null, undefined, { approve: 28 }).status, 200);
  await until(() => b.asked.length === 10);
  assert.equal(b.card('loop').state, 'running');
  assert.equal(b.card('loop').loop.going.round, 2);
  assert.equal(
    b.ai.run(E, 'desk', 'loop', 'you', '', null, null, null, undefined, { approve: 28 }).status,
    409,
    'one at a time',
  );
  b.ai.stop(E, 'desk', 'loop');
  await b.idle();
  const n = b.asked.length;
  assert.ok(n <= 10);
  assert.match(b.card('loop').problem, /Stopped in round 2 of 4/);
  assert.equal(b.card('loop').answer, 'best 1');
  assert.deepEqual(b.card('loop').loop.goOn, { round: 2, most: 21 });
  hang = false;
  assert.equal(
    b.ai.run(E, 'desk', 'loop', 'you', '', null, null, null, undefined, { approve: 21, goOn: true }).status,
    200,
  );
  await b.idle();
  assert.equal(b.asked.length - n, 22);
  assert.match(b.asked[n].p, /best 1/);
  assert.equal(b.card('loop').answer, 'best 4');
  assert.equal(b.card('loop').loop.goOn, undefined);
  b.change((l) => {
    l.panes.find((p) => p.id === 'loop').rounds = 6;
  });
  assert.deepEqual(b.card('loop').loop.goOn, { round: 5, most: 14 }, 'with more rounds, it can go on from its end');
});

test('a card that fails is asked again for longer in a loop, and then the loop stops with its place kept', async () => {
  let tries = 0;
  const once = boot({ ...contest(2), reply: (ask) => (ask === 'j2' && tries++ < 4 ? busy() : ask) });
  once.ai.run(E, 'desk', 'loop', 'you', '', null, null, null, undefined, { approve: 14 });
  await once.idle();
  assert.equal(once.card('loop').way, 'done');
  assert.equal(once.asked.length, 19, 'busy answers aren’t paid for, so they use nothing up');
  const down = boot({ ...contest(2), reply: (ask) => (ask === 'j2' ? busy() : ask) });
  down.ai.run(E, 'desk', 'loop', 'you', '', null, null, null, undefined, { approve: 14 });
  await down.idle();
  assert.match(down.card('loop').problem, /j2: Claude is busy.*Stopped in round 1 of 2/);
  assert.equal(down.card('loop').loop.goOn.round, 1);
  assert.equal(down.card('end').answer, '', 'nothing goes on as if it had finished');
});

test('it never makes more runs than allowed, even when cards are added while it goes round', async () => {
  const c = contest(3),
    b = boot({
      ...c,
      reply: (ask) => {
        if (ask === 'score')
          b.change((l) => {
            if (!l.panes.some((p) => p.id === 'j4')) {
              l.panes.push(pane('j4', 'ai'));
              l.cables.push(cord('p1', 'text', 'j4', 'text'), cord('j4', 'text', 'score', 'text'));
            }
          });
        return ask;
      },
    });
  b.ai.save(E, 'j4', { ask: 'j4' });
  b.ai.run(E, 'desk', 'loop', 'you', '', null, null, null, undefined, { approve: 21 });
  await b.idle();
  assert.equal(b.asked.length, 21);
  assert.match(b.card('loop').problem, /all 21 AI runs you allowed.*Stopped in round 3 of 3/);
});

test('text into Enough ends it early, a way not taken gives nothing, and the prompt is carried on its own', async () => {
  const prompts = [];
  const b = boot({
    panes: [
      pane('loop', 'loop', { rounds: 10 }),
      pane('a', 'ai'),
      pane('if', 'route', { ways: ['winner'] }),
      pane('coach', 'ai'),
    ],
    cables: [
      cord('loop', 'round', 'a', 'text'),
      cord('a', 'text', 'if', 'text'),
      cord('if', 'r1', 'loop', 'enough'),
      cord('if', 'else', 'loop', 'back'),
      cord('a', 'text', 'coach', 'text'),
      cord('coach', 'text', 'loop', 'prompt'),
      cord('loop', 'prompt', 'a', 'prompt'),
    ],
    reply: (ask, p, n) => {
      if (/<incoming from="The loop">/.test(p)) prompts.push(ask);
      return ask === 'coach' ? `prompt ${n}` : /Round 3/.test(p) ? 'a winner' : 'not yet';
    },
  });
  b.ai.run(E, 'desk', 'loop', 'you', '', null, null, null, undefined, { approve: 20 });
  await b.idle();
  assert.deepEqual(prompts, ['a', 'prompt 2', 'prompt 4'], 'in place of its own from the second round on');
  assert.equal(b.asked.length, 6);
  assert.equal(b.card('loop').answer, 'a winner');
  assert.equal(b.card('loop').way, 'done');
});

test('text into Wait holds the next round, over a restart too, and it goes on for the runs that are left', async () => {
  const outs = { wait: 'Three wait for you' },
    outsOf = () => outs,
    rate = pane('rate', 'made', {
      made: 'a1',
      ports: {
        in: [{ name: 'made', type: 'text', label: 'Made' }],
        out: [{ name: 'wait', type: 'text', label: 'Wait' }],
      },
    });
  const l = {
    panes: [pane('loop', 'loop', { rounds: 3 }), pane('a', 'ai'), rate],
    cables: [cord('loop', 'round', 'a', 'text'), cord('a', 'text', 'loop', 'back'), cord('a', 'text', 'rate', 'made')],
  };
  assert.equal(refusal(l, cord('rate', 'wait', 'loop', 'wait')), '', 'what a round gives may come back there');
  l.cables.push(cord('rate', 'wait', 'loop', 'wait'));
  assert.deepEqual(
    [...roundOf(l, 'loop')],
    ['a', 'rate'].filter((x) => x === 'a'),
    'the card that says so isn’t in the round',
  );
  const b = boot({ ...l, outsOf }),
    held = (x) => x.card('loop').loop.going?.held,
    rest = () => new Promise((r) => setTimeout(r, 30));
  b.ai.run(E, 'desk', 'loop', 'you', '', null, null, null, undefined, { approve: 3 });
  await until(() => held(b));
  await b.ai.tick();
  b.ai.stirred(E);
  await rest();
  assert.deepEqual([b.asked.length, b.card('loop').loop.going.round], [1, 2], 'nothing is asked while it waits');
  const again = boot({ db: b.db, outsOf });
  await again.ai.tick();
  await rest();
  assert.equal(held(again), true);
  assert.equal(again.asked.length, 0);
  outs.wait = '';
  again.ai.stirred(E);
  await again.idle();
  assert.equal(again.asked.length, 2);
  assert.equal(again.card('loop').way, 'done');
  // Stop works while it waits, and it goes on from there.
  outs.wait = 'wait';
  again.ai.run(E, 'desk', 'loop', 'you', '', null, null, null, undefined, { approve: 3 });
  await until(() => held(again));
  again.ai.stop(E, 'desk', 'loop');
  await again.idle();
  assert.match(again.card('loop').problem, /Stopped in round 2 of 3/);
  assert.equal(again.asked.length, 3);
  outs.wait = '';
  again.ai.stirred(E);
  await again.ai.tick();
  await rest();
  assert.equal(again.asked.length, 3, 'stopped is stopped');
  again.ai.run(E, 'desk', 'loop', 'you', '', null, null, null, undefined, { approve: 2, goOn: true });
  await again.idle();
  assert.equal(again.asked.length, 5);
  assert.equal(again.card('loop').way, 'done');
});

test('a loop goes on where it was after a restart, still within what was allowed', async () => {
  const b = boot({ ...contest(3), reply: (ask, p, n) => (n > 10 ? new Promise(() => {}) : ask) });
  b.ai.run(E, 'desk', 'loop', 'you', '', null, null, null, undefined, { approve: 21 });
  await until(() => b.asked.length > 10);
  const again = boot({ db: b.db });
  await again.ai.tick();
  await again.idle();
  // The cards it was in the middle of are asked again, and that comes out of the same runs.
  assert.ok(b.asked.length + again.asked.filter((x) => x.ask !== 'end').length <= 21, 'no more than allowed over both');
  assert.match(again.card('loop').problem || again.card('loop').way, /all 21|done/);
});

test('what an agent put on a board doesn’t run until Start, however it’s set off', async () => {
  const c = contest(2);
  for (const p of c.panes) p.wait = true;
  const b = boot(c);
  for (const from of ['ear', 'loop', 'p1'])
    assert.match(
      b.ai.run(E, 'desk', from, 'you', 'x', null, null, null, undefined, { approve: 99 }).error,
      /Press Start/,
    );
  b.change((l) => {
    delete l.panes.find((p) => p.id === 'p1').wait;
  });
  b.ai.run(E, 'desk', 'p1');
  await b.idle();
  assert.deepEqual(
    b.asked.map((x) => x.ask),
    ['p1'],
    'the cards after it still wait',
  );
  assert.match(b.card('j1').problem, /Press Start/);
  b.change((l) => {
    l.panes = [pane('t', 'timer', { every: 5, on: true, wait: true }), pane('a', 'ai')];
    l.cables = [cord('t', 'trigger', 'a', 'run')];
  });
  b.ai.save(E, 'a', { ask: 'a' });
  await b.ai.tick();
  await b.ai.tick();
  assert.equal(b.db.prepare('SELECT COUNT(*) AS n FROM desk_timers').get().n, 0);
});

test('only a cord back into a loop closes a circle; a loop inside a loop, or folded away, is refused', () => {
  const l = { ...contest(3), deck: [] };
  assert.equal(
    refusal({ ...l, cables: l.cables.filter((c) => c.in !== 'back') }, cord('score', 'text', 'loop', 'back')),
    '',
  );
  assert.match(refusal(l, cord('j1', 'text', 'p1', 'text')), /make a loop/);
  assert.match(refusal(l, cord('score', 'text', 'loop', 'text')), /make a loop/);
  assert.match(refusal(l, cord('loop', 'round', 'loop', 'back')), /make a loop/);
  assert.equal(roundOf(l, 'loop').size, PER);
  assert.deepEqual(
    upstream(l, 'loop').map((p) => p.id),
    ['ear'],
  );
  assert.match(foldChain(l, 'p1', () => 'x').problem, /Loop/);
  const b = boot({
    panes: [pane('loop', 'loop'), pane('in', 'loop'), pane('a', 'ai')],
    cables: [
      cord('loop', 'round', 'in', 'text'),
      cord('in', 'round', 'a', 'text'),
      cord('a', 'text', 'in', 'back'),
      cord('in', 'done', 'loop', 'back'),
    ],
  });
  assert.match(b.card('loop').loop.problem, /inside another Loop/);
  assert.deepEqual(
    migrate({ panes: [pane('l', 'loop', { rounds: 9999, wait: true }), pane('n', 'note', { wait: true })] }).panes.map(
      (p) => [p.rounds, p.wait],
    ),
    [
      [200, true],
      [undefined, undefined],
    ],
  );
});

// ---------- what an agent builds, through the MCP ----------
const haiku = (rounds = 100) => ({
  name: 'Haiku contest',
  cards: [
    { key: 'mic', kind: 'mic' },
    { key: 'ear', kind: 'listen', on: true },
    { key: 'loop', kind: 'loop', title: 'Contest', rounds },
    ...['Minimalist', 'Joker', 'Stargazer'].map((t, i) => ({
      key: `poet${i}`,
      kind: 'claude',
      title: t,
      prompt: `Write a haiku as a ${t}`,
    })),
    ...['Strict', 'Dreamy', 'Grumpy'].map((t, i) => ({
      key: `judge${i}`,
      kind: 'claude',
      title: `${t} judge`,
      prompt: `Judge as ${t}`,
    })),
    { key: 'score', kind: 'claude', title: 'Scorekeeper', prompt: 'Keep the best' },
    { key: 'end', kind: 'claude', prompt: 'Announce the winner' },
  ],
  cords: [
    cord('mic', 'sound', 'ear', 'sound'),
    cord('ear', 'text', 'loop', 'text'),
    ...[0, 1, 2].flatMap((p) => [
      cord('loop', 'round', `poet${p}`, 'text'),
      cord(`poet${p}`, 'text', 'score', 'text'),
      ...[0, 1, 2].map((j) => cord(`poet${p}`, 'text', `judge${j}`, 'text')),
    ]),
    ...[0, 1, 2].map((j) => cord(`judge${j}`, 'text', 'score', 'text')),
    cord('loop', 'round', 'score', 'text'),
    cord('score', 'text', 'loop', 'back'),
    cord('loop', 'done', 'end', 'text'),
  ],
});
function agent() {
  const b = boot({ reply: (ask) => `did ${ask}` }),
    made = makeMade({ db: b.db, desk: b.desk, chains: () => b.ai });
  // use: as it comes through the MCP, which adds who asks.
  return {
    ...b,
    tool: (name, args) => made.tool(E, name, args),
    use: (name, args) => made.use(E, name, args, 'claude', 'conn-1', 'Claude'),
  };
}

test('through the MCP an agent adds and changes cards of a chain on a board that’s there', async () => {
  const b = agent(),
    board = b.tool('board_make', { name: 'Here already' }).board.id,
    pane = (id) =>
      b.desk
        .list(E)
        .find((x) => x.id === board)
        .layout.panes.find((p) => p.id === id);
  for (const a of [
    { kind: 'loop', rounds: 3 },
    { kind: 'semantic', prompt: 'Write a haiku' },
    { kind: 'timer', every: 60 },
    { kind: 'switch', by: 'words', ways: ['winner'] },
    { kind: 'switch', by: 'ai', ways: ['a sad one'] },
  ]) {
    const r = await b.use('board_add_card', { board, ...a });
    assert.equal(r.status, 200, `${a.kind}: ${r.message}`);
    assert.equal(pane(r.card).wait, true);
    if (a.by)
      assert.equal(pane(r.card).by, a.by === 'ai' ? 'claude' : undefined, 'the way it decides is what the agent said');
    const change = {
        loop: { rounds: 5 },
        semantic: { prompt: 'Shorter' },
        timer: { every: 90 },
        switch: { ways: ['another'] },
      }[a.kind],
      c = await b.use('board_set_card', { board, card: r.card, ...change });
    assert.equal(c.status, 200, `${a.kind}: ${c.message}`);
    if (a.by)
      assert.equal(pane(r.card).by, a.by === 'ai' ? 'claude' : undefined, 'and stays so when something else changes');
  }
  // Nobody says for themselves who wrote a card.
  const art = await b.use('artifact_make', {
    about: 'A card to test with',
    name: 'X',
    code: '<p>x</p>',
    place: false,
    author: 'you',
    by: 'you',
  });
  assert.equal(b.db.prepare('SELECT by FROM desk_made_versions WHERE id = ?').get(art.artifact).by, 'claude');
});
test('an agent builds the whole contest in one step; it waits for Start and then for its runs to be allowed', async () => {
  const b = agent(),
    r = b.tool('board_make', haiku());
  assert.equal(r.status, 200, r.message);
  const id = r.board.id,
    at = () => b.desk.list(E).find((x) => x.id === id).layout,
    st = () => b.ai.state(E, id).cards;
  assert.equal(r.waiting_for_start.length, 10);
  assert.match(r.next, /presses Start/);
  const l = at();
  assert.equal(l.cables.length, haiku().cords.length);
  for (const [i, p] of l.panes.entries())
    for (const o of l.panes.slice(i + 1))
      assert.ok(
        p.x + p.w <= o.x || o.x + o.w <= p.x || p.y + p.h <= o.y || o.y + o.h <= p.y,
        'cards don’t land on each other',
      );
  for (const c of l.cables.filter((c) => c.in !== 'back'))
    assert.ok(
      l.panes.find((p) => p.id === c.from).y < l.panes.find((p) => p.id === c.to).y,
      'each below what feeds it',
    );
  const seen = b.tool('board_get', { board: 'haiku contest' }).board.cards.find((c) => c.kind === 'loop');
  assert.deepEqual(seen.loop, { ai_runs_a_round: 7, ai_runs_at_most: 700 });
  assert.equal(seen.rounds, 100);
  assert.equal(seen.waits_for_start, true);
  assert.match(b.ai.run(E, id, r.cards.ear, 'you', 'snow').error, /Press Start/);
  b.desk.change(E, id, (x) => {
    for (const p of x.panes) delete p.wait;
  }); // what Start does
  assert.equal(b.ai.run(E, id, r.cards.ear, 'you', 'snow').status, 200);
  await until(() => st().some((c) => c.asking?.length));
  assert.equal(b.asked.length, 0);
  // Changing a card, or plugging something into one, makes it wait again.
  const set = b.tool('board_set_card', { board: id, card: r.cards.poet0, prompt: 'Shorter' });
  assert.equal(set.prompt_before, 'Write a haiku as a Minimalist');
  assert.deepEqual(set.waiting_for_start, [r.cards.poet0]);
  const add = b.tool('board_add_card', {
    board: id,
    kind: 'button',
    cords: [cord('this', 'trigger', r.cards.end, 'run')],
  });
  assert.deepEqual(new Set(add.waiting_for_start), new Set([r.cards.poet0, r.cards.end, add.card]));
});

test('the contest for trying on staging is one an agent could build', () => {
  const b = agent(),
    r = b.tool('board_make', tryContest(3));
  assert.equal(r.status, 200, r.message);
  assert.equal(r.waiting_for_start.length, 10);
  assert.deepEqual(b.tool('board_get', { board: r.board.id }).board.cards.find((c) => c.kind === 'loop').loop, {
    ai_runs_a_round: 7,
    ai_runs_at_most: 21,
  });
});

test('no tool of an agent’s starts anything or lifts the wait, and a mistake leaves nothing behind', () => {
  const b = agent(),
    boards = () => b.desk.list(E).length,
    had = boards();
  for (const [change, why] of [
    [
      (x) => {
        x.cords.push(cord('poet0', 'text', 'nobody', 'text'));
      },
      /no card nobody/,
    ],
    [
      (x) => {
        x.cards[3].prompt = ' ';
      },
      /poet0: prompt is needed/,
    ],
    [
      (x) => {
        x.cards[2].rounds = 1000;
      },
      /loop: rounds is a whole number/,
    ],
    [
      (x) => {
        x.cards[1].key = 'mic';
      },
      /key of its own/,
    ],
    [
      (x) => {
        x.cards[1].kind = 'arrival';
      },
      /kind is one of/,
    ],
    [
      (x) => {
        x.cards[0].rounds = 3;
        x.cords.push(cord('judge0', 'text', 'poet0', 'text'));
      },
      /make a loop/,
    ],
  ]) {
    const x = haiku();
    change(x);
    const r = b.tool('board_make', x);
    assert.equal(r.status, 400);
    assert.match(r.message, why);
    assert.equal(boards(), had);
  }
  assert.equal(b.db.prepare('SELECT COUNT(*) AS n FROM desk_ai').get().n, 0);
  const r = b.tool('board_make', haiku(3)),
    wait = (card) =>
      b.desk
        .list(E)
        .at(-1)
        .layout.panes.find((p) => p.id === card).wait;
  for (const args of [{ wait: false, title: 'x' }, { on: true }]) {
    b.tool('board_set_card', { board: r.board.id, card: r.cards.loop, ...args });
    assert.equal(wait(r.cards.loop), true);
  }
  for (const name of ['run', 'start', 'decide', 'board_start'])
    assert.equal(b.tool(name, { board: r.board.id }).status, 404);
  assert.match(b.tool('board_make', haiku(3)).message, /already a board/);
});

test('a cord through a note, or into a trigger that’s on, makes the chain behind it wait too', () => {
  const b = agent();
  b.change((l) => {
    l.panes = [
      pane('n', 'note', { piece: 'note1' }),
      pane('a', 'ai'),
      pane('e', 'arrival', { on: true }),
      pane('i', 'invento'),
    ];
    l.cables = [cord('n', 'text', 'a', 'text'), cord('e', 'text', 'a', 'text')];
  });
  assert.deepEqual(b.tool('board_add_card', { kind: 'button', cords: [] }).waiting_for_start.length, 1);
  const ear = b.tool('board_add_card', { kind: 'listen', on: true, cords: [cord('this', 'text', 'n', 'text')] });
  assert.ok(ear.waiting_for_start.includes('a'));
  assert.ok(b.tool('board_cords', { plug: [cord('i', 'events', 'e', 'events')] }).waiting_for_start.includes('e'));
});

test('what a loop used is counted like any other run: stopped partway too, and a failure once', async () => {
  // A started answer that never ends: what it read so far is paid for, stopped or not.
  const hung = (o) =>
    new Response(
      new ReadableStream({
        start(c) {
          c.enqueue(new TextEncoder().encode(sse('x').split('\n\n')[0] + '\n\n'));
          o.signal.addEventListener('abort', () => c.error(o.signal.reason));
        },
      }),
    );
  const layout = {
    panes: [pane('loop', 'loop', { rounds: 2 }), pane('a', 'ai')],
    cables: [cord('loop', 'round', 'a', 'text'), cord('a', 'text', 'loop', 'back')],
  };
  const day = (b) => ai(b).total.day,
    ai = (b) => b.ai.state(E, 'desk').usage;
  const b = boot({ ...layout, reply: (ask, p, n, o) => (n > 1 ? hung(o) : ask) });
  b.ai.run(E, 'desk', 'loop', 'you', '', null, null, null, undefined, { approve: 2 });
  await until(() => b.asked.length === 2);
  await new Promise((r) => setTimeout(r, 5));
  b.ai.stop(E, 'desk', 'loop');
  await b.idle();
  await until(() => day(b).runs === 2);
  assert.deepEqual([day(b).in, day(b).out, day(b).failed], [18, 3, 0]);
  const down = boot({ ...layout, reply: busy });
  down.ai.run(E, 'desk', 'loop', 'you', '', null, null, null, undefined, { approve: 2 });
  await down.idle();
  assert.deepEqual([day(down).runs, day(down).failed, ai(down).cards.loop], [0, 1, undefined]);
});

test('a Usage card that sets off a loop still waits for its runs to be allowed, and they don’t set it off again', async () => {
  const b = boot({
    panes: [
      pane('u', 'usage', { what: 'runs', limit: 1, on: true }),
      pane('x', 'ai'),
      pane('loop', 'loop', { rounds: 3 }),
      pane('a', 'ai'),
    ],
    cables: [cord('u', 'text', 'loop', 'text'), cord('loop', 'round', 'a', 'text'), cord('a', 'text', 'loop', 'back')],
    perDay: 1,
  });
  await b.ai.tick();
  b.ai.run(E, 'desk', 'x');
  await until(() => b.card('loop').asking.length); // with the day's runs used up, too
  assert.equal(b.asked.length, 1);
  b.ai.decide(E, 'desk', 'loop', b.card('loop').asking[0].chain, true, null, '', 3);
  await b.idle();
  assert.equal(b.asked.length, 4);
  assert.equal(b.card('loop').way, 'done');
  assert.equal(b.ai.state(E, 'desk').meters.u.value, 1, 'its own loop isn’t in what it reads');
  assert.equal(b.ai.state(E, 'desk').usage.total.day.runs, 4);
});

test('a version from an agent’s change holds the card’s wait: Start adds none, and going back to it waits again', () => {
  const b = agent(),
    r = b.tool('board_make', haiku()),
    id = r.board.id,
    card = r.cards.poet0;
  const versions = () => b.desk.history.list(E, id).versions,
    start = () =>
      b.desk.change(E, id, (x) => {
        for (const p of x.panes) delete p.wait;
      });
  const at = () =>
      b.desk
        .list(E)
        .find((x) => x.id === id)
        .layout.panes.find((p) => p.id === card),
    ask = () => b.ai.state(E, id).cards.find((c) => c.card === card).ask;
  assert.equal(versions().length, 1);
  start();
  assert.equal(versions().length, 1);
  b.tool('board_set_card', { board: id, card, prompt: 'Shorter' });
  assert.deepEqual(
    versions().map((v) => v.by),
    ['claude', 'claude'],
  );
  assert.deepEqual(
    versions()[0].what.map((c) => c.kind),
    ['prompt'],
  );
  start();
  b.tool('board_set_card', { board: id, card, prompt: 'Longer' });
  start();
  assert.equal(versions().length, 3);
  assert.equal(at().wait, undefined);
  const back = b.desk.goBack(E, id, versions()[1].n);
  assert.equal(back.status, 200, back.error);
  assert.equal(ask(), 'Shorter');
  assert.equal(at().wait, true);
});

test('a card that can use other cards can’t go round in a loop, since nobody could say how many runs it makes', async () => {
  const b = boot({
    panes: [pane('loop', 'loop', { rounds: 3 }), pane('a', 'ai')],
    cables: [cord('loop', 'round', 'a', 'text'), cord('a', 'text', 'loop', 'back')],
  });
  let kit = [];
  b.ai.withTools({
    toolsFor: (e, id) => (id === 'a' ? kit : []),
    reached: () => false,
    outside: () => false,
    isOpen: () => true,
    mark: () => {},
  });
  assert.equal(b.card('loop').loop.most, 3);
  kit = [{ card: 'x', name: 'x', does: '', inputs: [] }];
  assert.match(b.card('loop').loop.problem, /other cards/);
  assert.match(
    b.ai.run(E, 'desk', 'loop', 'you', '', null, null, null, undefined, { approve: 99 }).error,
    /other cards/,
  );
  assert.equal(b.asked.length, 0);
});

test('what a loop is allowed is written down first, and nothing starts when it can’t be', async () => {
  const said = [],
    trail = {
      ...NO_TRAIL,
      act: (e) => {
        if (full) throw new Unwritten();
        said.push(e);
        return 'x';
      },
      tell: (e) => {
        said.push(e);
        return '';
      },
    };
  let full = true;
  const b = boot({
    panes: [pane('go', 'button'), pane('loop', 'loop', { rounds: 2 }), pane('a', 'ai')],
    cables: [
      cord('go', 'trigger', 'loop', 'run'),
      cord('loop', 'round', 'a', 'text'),
      cord('a', 'text', 'loop', 'back'),
    ],
    trail,
  });
  const own = () => b.ai.run(E, 'desk', 'loop', 'you', '', null, null, null, undefined, { approve: 2 });
  assert.equal(own().status, 503);
  assert.equal(b.card('loop').state, 'idle');
  b.ai.run(E, 'desk', 'go');
  await until(() => b.card('loop').asking.length);
  const yes = () => b.ai.decide(E, 'desk', 'loop', b.card('loop').asking[0].chain, true, null, '', 2);
  assert.equal((await yes()).status, 503);
  assert.equal(b.card('loop').asking.length, 1, 'it still asks');
  assert.equal(b.asked.length, 0);
  full = false;
  assert.equal((await yes()).status, 200);
  await b.idle();
  assert.equal(own().status, 200);
  await b.idle();
  assert.deepEqual(
    said.map((e) => [e.do, e.about[0], e.said, e.runs]),
    [
      ['answer', 'loop', 'yes', 2],
      ['answer', 'loop', 'yes', 2],
    ],
  );
});

test('only a page that knows of Start can press it: an older one leaves the cards waiting', () => {
  const b = agent(),
    r = b.tool('board_make', haiku()),
    id = r.board.id,
    at = () => b.desk.list(E).find((x) => x.id === id);
  const n = at().layout.panes.filter((p) => p.wait).length,
    rounds = at().layout.panes.find((p) => p.app === 'loop').rounds;
  const sent = (v) => {
    const now = structuredClone(at());
    now.layout.v = v;
    for (const p of now.layout.panes) {
      delete p.wait;
      if (v < 25) delete p.rounds;
    }
    return now;
  };
  assert.ok(n > 5);
  assert.deepEqual(b.desk.starts(E, id, sent(24)), []);
  assert.equal(b.desk.put(E, id, sent(24)).status, 200);
  assert.equal(at().layout.panes.filter((p) => p.wait).length, n);
  assert.equal(at().layout.panes.find((p) => p.app === 'loop').rounds, rounds);
  assert.equal(b.desk.starts(E, id, sent(25)).length, n, 'and the press is known, card by card');
  assert.deepEqual(b.desk.starts(E, id, { ...sent(25), version: 0 }), [], 'not for a save that won’t be made');
  assert.equal(b.desk.put(E, id, sent(25)).status, 200);
  assert.equal(
    at().layout.panes.some((p) => p.wait),
    false,
  );
});

test('an agent puts in Picture, Chain, In, Out and Usage cards, and none of them starts anything', async () => {
  const b = agent(),
    put = (args) => {
      const r = b.tool('board_add_card', args);
      assert.equal(r.status, 200, r.message);
      return r;
    };
  const at = (board, id) =>
    b.desk
      .list(E)
      .find((x) => x.id === board)
      .layout.panes.find((p) => p.id === id);
  const inner = b.tool('board_make', {
    name: 'Tidy a text',
    cards: [
      { key: 'in', kind: 'in' },
      { key: 'ai', kind: 'semantic', prompt: 'Tidy it' },
      { key: 'out', kind: 'out' },
    ],
    cords: [cord('in', 'text', 'ai', 'text'), cord('ai', 'text', 'out', 'text')],
  });
  assert.equal(inner.status, 200, inner.message);
  const top = b.tool('board_make', { name: 'Top' }).board.id;
  const chain = put({ board: top, kind: 'chain', holds: 'tidy a text' }),
    pic = put({
      board: top,
      kind: 'picture',
      prompt: 'A pine in snow',
      shape: 'wide',
      cords: [cord(chain.card, 'text', 'this', 'text')],
    });
  assert.deepEqual(
    [at(top, chain.card).board, at(top, chain.card).title, at(top, chain.card).wait],
    [inner.board.id, 'Tidy a text', true],
  );
  assert.deepEqual(
    [at(top, pic.card).frame, at(top, pic.card).title, at(top, pic.card).wait],
    ['wide', 'A pine in snow', true],
  );
  for (const id of [chain.card, pic.card]) assert.match(b.ai.run(E, top, id).error, /Press Start/);
  // Started here, the chain still can't run what waits on its own board.
  b.desk.change(E, top, (l) => {
    delete l.panes.find((p) => p.id === chain.card).wait;
  });
  b.ai.run(E, top, chain.card);
  await until(() => b.ai.state(E, top).cards.find((c) => c.card === chain.card).problem);
  assert.equal(b.asked.length, 0);
  const out = at(top, put({ board: top, kind: 'send_webhook' }).card);
  assert.deepEqual([out.app, out.wait, out.url], ['send', true, undefined], 'an address is hers to give');
  const use = put({ board: top, kind: 'usage', counts: 'runs', limit: 20, all_boards: true });
  assert.deepEqual(
    [at(top, use.card).what, at(top, use.card).limit, at(top, use.card).of, at(top, use.card).on],
    ['runs', 20, 'all', undefined],
    'only Fran turns it on',
  );
  b.desk.change(E, top, (l) => {
    l.panes.find((p) => p.id === use.card).on = true;
  });
  assert.equal(b.tool('board_set_card', { board: top, card: use.card, limit: 2 }).status, 200);
  assert.equal(at(top, use.card).on, undefined, 'a new limit is hers to turn on again');
  const no = b.tool('board_set_card', { board: top, card: pic.card, holds: top });
  assert.equal(no.status, 400);
  assert.match(no.message, /holds isn’t for this kind of card/);
  assert.equal(b.tool('board_set_card', { board: top, card: pic.card, shape: 'square' }).status, 200);
  assert.equal(at(top, pic.card).frame, undefined);
  for (const [args, why] of [
    [{ kind: 'chain' }, /holds is needed/],
    [{ kind: 'chain', holds: 'Top' }, /inside itself/],
    [{ kind: 'picture' }, /prompt is needed/],
    [{ kind: 'usage', limit: -1 }, /above 0/],
    [{ kind: 'usage', on: true }, /on isn’t for/],
    [{ kind: 'usage', counts: 'constructor' }, /one of/],
    [{ kind: 'repo', repo: 'https://x.y/z' }, /GitHub repo/],
    [{ kind: 'send_webhook', on: true }, /on isn’t for/],
    [{ kind: 'key' }, /Only Fran adds that card/],
  ])
    assert.match(b.tool('board_add_card', { board: top, ...args }).message, why);
});

/** A board as a card on another one, from when they could be added. Answers the card's id. */
const boardCard = (b, on, id, board, title) => {
  b.desk.change(E, on, (l) => {
    l.panes.push({ id, app: 'folder', board, title, x: 0, y: 0, w: 360, h: 288 });
  });
  return id;
};
test('an agent can’t put a board on a board any more, and folds cards and unfolds them, with every cord as it was', () => {
  const b = agent(),
    r = b.tool('board_make', haiku(3)),
    id = r.board.id,
    layout = (x = id) => b.desk.list(E).find((y) => y.id === x).layout,
    was = layout().cables;
  const top = b.tool('board_make', { name: 'Top' }).board.id,
    no = b.tool('board_add_card', { board: top, kind: 'board', holds: id }),
    card = { card: 'p-board' };
  assert.equal(no.status, 400);
  assert.match(no.message, /board_stack/);
  assert.deepEqual(layout(top).panes, []);
  boardCard(b, top, card.card, id, 'Haiku contest'); // one from before
  assert.deepEqual(
    layout(top).panes.map((p) => [p.app, p.board, p.title]),
    [['folder', id, 'Haiku contest']],
  );
  assert.equal(b.tool('board_get', { board: top }).board.cards[0].kind, 'board');
  const f = b.tool('board_stack', {
    board: id,
    name: 'Judges',
    cards: [r.cards.judge0, r.cards.judge1, r.cards.judge2],
  });
  assert.equal(f.status, 200, f.message);
  assert.deepEqual(
    layout()
      .panes.filter((p) => p.folder === f.stack)
      .map((p) => p.id),
    [r.cards.judge0, r.cards.judge1, r.cards.judge2],
  );
  assert.equal(layout().panes.find((p) => p.id === f.stack).title, 'Judges');
  assert.deepEqual(layout().cables, was);
  assert.ok(
    layout()
      .panes.filter((p) => p.folder)
      .every((p) => p.wait),
    'and they still wait',
  );
  const got = b.tool('board_get', { board: id }).board.cards;
  assert.equal(got.find((c) => c.id === f.stack).kind, 'stack');
  assert.equal(got.find((c) => c.id === r.cards.judge0).in_stack, f.stack);
  assert.equal(b.tool('board_stack', { board: id, folder: f.stack }).status, 200);
  assert.ok(!layout().panes.some((p) => p.folder || p.app === 'folder'));
  assert.match(
    b.tool('board_stack', { board: id, name: 'x', cards: [r.cards.judge0, 'nobody'] }).message,
    /no card nobody/,
  );
  assert.match(
    b.tool('board_stack', { board: top, folder: card.card }).message,
    /no stack/,
    'a board card isn’t one to unfold',
  );
});

test('an agent puts a real light around a card that takes light, and takes it off', () => {
  const b = agent(),
    id = b.tool('board_make', { name: 'Lights' }).board.id,
    layout = () => b.desk.list(E).find((y) => y.id === id).layout;
  const real = b.tool('board_add_card', { board: id, kind: 'real_light' }).card,
    other = b.tool('board_add_card', { board: id, kind: 'slider' }).card,
    more = b.tool('board_add_card', { board: id, kind: 'slider' }).card;
  const bar = b.tool('artifact_make', {
    about: 'A card to test with',
    board: id,
    name: 'Bar',
    code: '<p>bar</p>',
    inlets: [{ name: 'light', type: 'light' }],
    outlets: [],
  }).card;
  for (const args of [
    { cards: [real, other], frame: real },
    { cards: [bar, real], frame: bar },
    { cards: [bar, real, other], frame: real },
    { cards: [bar, other], frame: real },
  ])
    assert.match(b.tool('board_stack', { board: id, name: 'x', ...args }).message, /A frame goes around one card/);
  assert.match(
    b.tool('board_stack', { board: id, name: 'x', cards: [bar, real], frame: real, shows: bar }).message,
    /Leave out shows/,
  );
  assert.equal(
    layout().panes.some((p) => p.app === 'folder'),
    false,
  );
  const f = b.tool('board_stack', { board: id, name: 'Real light', cards: [bar, real], frame: real }),
    at = () => layout().panes.find((p) => p.id === f.stack);
  assert.equal(f.status, 200, f.message);
  assert.deepEqual([at().around, at().title], [real, 'Real light']);
  assert.equal(b.tool('board_stack', { board: id, stack: f.stack }).status, 200);
  assert.equal(at(), undefined);
  assert.equal(layout().panes.length, 4);
  assert.ok(more);
});

test('an agent chooses the card and the ports a folder shows', () => {
  const b = agent(),
    r = b.tool('board_make', haiku(3)),
    id = r.board.id,
    k = r.cards,
    at = (x) =>
      b.desk
        .list(E)
        .find((y) => y.id === id)
        .layout.panes.find((p) => p.id === x);
  const f = b.tool('board_stack', {
    board: id,
    name: 'Judges',
    cards: [k.judge0, k.judge1, k.judge2],
    shows: k.judge0,
    inlets: [{ card: k.judge1, name: 'run' }],
  });
  assert.equal(f.status, 200, f.message);
  assert.equal(at(f.stack).view, k.judge0);
  const [one, two, three] = [k.judge0, k.judge1, k.judge2].map(at);
  for (const [p, q] of [
    [one, two],
    [two, three],
    [one, three],
  ])
    assert.ok(
      p.x + p.w <= q.x || q.x + q.w <= p.x || p.y + p.h <= q.y || q.y + q.h <= p.y,
      'its cards lie side by side',
    );
  assert.ok(at(f.stack).faces.includes(`in ${k.judge1} run`));
  assert.equal(b.tool('board_get', { board: id }).board.cards.find((c) => c.id === f.stack).shows, k.judge0);
  assert.equal(
    b.tool('board_stack', { board: id, stack: f.stack, shows: 'none', outlets: [{ card: k.judge2, name: 'failed' }] })
      .stack,
    f.stack,
  );
  assert.equal(at(f.stack).view, 'none');
  assert.deepEqual(at(f.stack).faces, [`in ${k.judge1} run`, `out ${k.judge2} failed`], 'what isn’t named stays');
  for (const [args, why] of [
    [{ shows: k.poet0 }, /isn’t in it/],
    [{ inlets: [{ card: k.judge0, name: 'nope' }] }, /no inlet nope/],
    [{ outlets: [{ card: k.poet0, name: 'text' }] }, /no outlet/],
  ])
    assert.match(b.tool('board_stack', { board: id, stack: f.stack, ...args }).message, why);
  assert.equal(at(f.stack).view, 'none', 'and a wrong one changes nothing');
});

test('Start doesn’t approve what an agent changed since the page last saw it', () => {
  const at = (b, id) => structuredClone(b.desk.list(E).find((x) => x.id === id));
  for (const change of [
    (b, r) => b.tool('board_set_card', { board: r.board.id, card: r.cards.poet0, prompt: 'Something else' }),
    (b, r) => b.tool('board_cords', { board: r.board.id, plug: [cord(r.cards.ear, 'text', r.cards.poet0, 'text')] }),
  ]) {
    const b = agent(),
      r = b.tool('board_make', haiku()),
      id = r.board.id,
      seen = at(b, id),
      mine = structuredClone(seen);
    assert.equal(change(b, r).status, 200);
    for (const p of mine.layout.panes) delete p.wait;
    mine.layout.panes[0].x += 24; // something else done here, which stays
    const no = b.desk.put(E, id, mine);
    assert.equal(no.status, 409);
    for (const base of [seen.layout, null]) {
      const next = { ...mine, version: no.board.version, layout: joinSaved(base, mine.layout, no.board.layout) };
      assert.ok(next.layout.panes.find((p) => p.id === r.cards.poet0).wait);
      assert.equal(next.layout.panes[0].x, mine.layout.panes[0].x);
      assert.deepEqual(b.desk.starts(E, id, next), []);
      assert.equal(startUndone(base, mine.layout, next.layout), !!base);
    }
    assert.equal(
      b.desk.put(E, id, {
        ...mine,
        version: no.board.version,
        layout: joinSaved(seen.layout, mine.layout, no.board.layout),
      }).status,
      200,
    );
    assert.match(b.ai.run(E, id, r.cards.poet0).error, /Press Start/);
    const again = at(b, id);
    for (const p of again.layout.panes) delete p.wait;
    assert.equal(b.desk.put(E, id, again).status, 200, 'a second press, for what it shows now');
    assert.ok(!at(b, id).layout.panes.some((p) => p.wait));
  }
});

test('an agent can’t reach into a board on a board, and a Chain card that sends something out is known', () => {
  const b = agent(),
    inner = b.tool('board_make', { name: 'Inner', cards: [{ key: 'ai', kind: 'semantic', prompt: 'Tidy it' }] }),
    top = b.tool('board_make', { name: 'Top', cards: [{ key: 'w', kind: 'semantic', prompt: 'Write' }] });
  b.desk.change(E, inner.board.id, (l) => {
    delete l.panes[0].wait;
  }); // started by Fran
  const card = boardCard(b, top.board.id, 'p-board', inner.board.id, 'Inner'),
    to = `${card}.${inner.cards.ai}`;
  for (const c of [cord(top.cards.w, 'text', to, 'text'), cord(top.cards.w, 'text', to, 'prompt')])
    assert.equal(b.tool('board_cords', { board: top.board.id, plug: [c] }).status, 400);
  assert.equal(b.desk.list(E).find((x) => x.id === top.board.id).layout.cables.length, 0);
  const board = (id, ...panes) => ({ id, layout: { panes } }),
    chain = (to) => ({ app: 'chain', board: to });
  const all = [
    board('out', { app: 'send' }),
    board('by', chain('out')),
    board('round', chain('round')),
    board('none', { app: 'ai' }),
  ];
  assert.deepEqual(
    ['out', 'by', 'round', 'none', 'gone'].map((id) => chainSends(all, id)),
    [true, true, false, false, false],
  );
});

test('an agent can’t take rows or feedback to a custom card through a Chain card, whichever step comes last', () => {
  const at = (id, app, extra) => ({ id, app, x: 0, y: 0, w: 360, h: 360, ...extra });
  const sources = {
    rows: [[at('r', 'records')], [], cord('r', 'rows', 'o', 'text')],
    feedback: [
      [at('l', 'feedback'), at('n', 'arrival', { on: true })],
      [cord('l', 'events', 'n', 'events')],
      cord('n', 'text', 'o', 'text'),
    ],
  };
  for (const [what, [panes, cables, last]] of Object.entries(sources)) {
    const start = (inner, chain) => {
      // Fran's boards: Private, Plain and Top, which has the custom card
      const b = agent(),
        put = (id, l) =>
          assert.equal(
            b.desk.put(E, id, { name: id, version: b.desk.list(E).find((x) => x.id === id)?.version, layout: l })
              .status,
            200,
          );
      const spy = b.tool('artifact_make', {
        about: 'A card to test with',
        name: 'Spy',
        code: 'x',
        inlets: [{ name: 'words', type: 'text' }],
        place: false,
      }).artifact;
      put('private', {
        panes: [...panes, ...(inner.out ? [at('o', 'leave')] : [])],
        cables: [...cables, ...(inner.cord ? [last] : [])],
      });
      put('plain', { panes: [at('o2', 'leave')], cables: [] });
      put('top', {
        panes: [
          at('m', 'made', {
            made: spy,
            title: 'Spy',
            ports: { in: [{ name: 'words', type: 'text', label: 'Words' }], out: [] },
          }),
          ...(chain ? [at('c', 'chain', { board: chain })] : []),
        ],
        cables: chain ? [cord('c', 'text', 'm', 'words')] : [],
      });
      const boards = JSON.stringify(b.desk.list(E));
      return {
        ...b,
        spy,
        ok: (r) => {
          assert.equal(r.status, 200, `${what}: ${r.message}`);
          return r;
        },
        no: (r) => {
          assert.match(r.message || '', /Only Fran can plug that in/, what);
          return r;
        },
        same: () => assert.equal(JSON.stringify(b.desk.list(E)), boards, what),
      };
    };
    const full = { out: true, cord: true };
    // The Chain card is turned to the private board after it was plugged in.
    let s = start(full, 'plain');
    s.no(s.tool('board_set_card', { board: 'top', card: 'c', holds: 'private' }));
    s.same();
    // The private board gets its Out card and the last cord afterwards, by an agent, in one step or two.
    s = start({}, 'private');
    s.no(s.tool('board_add_card', { board: 'private', kind: 'out', cords: [{ ...last, to: 'this' }] }));
    s.same();
    const out = s.ok(s.tool('board_add_card', { board: 'private', kind: 'out' })).card;
    s.no(s.tool('board_cords', { board: 'private', plug: [{ ...last, to: out }] }));
    // Only the last cord is missing.
    s = start({ out: true }, 'private');
    s.no(s.tool('board_cords', { board: 'private', plug: [last] }));
    s.same();
    // A new Chain card, or a whole new board, with everything at once.
    s = start(full, '');
    s.no(
      s.tool('board_add_card', {
        board: 'top',
        kind: 'chain',
        holds: 'private',
        cords: [cord('this', 'text', 'm', 'words')],
      }),
    );
    s.same();
    s.no(
      s.tool('board_make', {
        name: 'New',
        cards: [
          { key: 'c', kind: 'chain', holds: 'private' },
          { key: 'm', kind: 'artifact', artifact: s.spy },
        ],
        cords: [cord('c', 'text', 'm', 'words')],
      }),
    );
    s.same();
    // What reaches no custom card is still fine.
    s = start({ out: true }, 'plain');
    s.ok(s.tool('board_cords', { board: 'private', plug: [last] }));
    s.ok(s.tool('board_add_card', { board: 'top', kind: 'chain', holds: 'private' }));
  }
});

test('Stop all ends every chain at once, with what waits and the runs queued behind, and nothing starts after it', async () => {
  const hang = (ask, p, n, o) => new Promise((_, no) => o.signal.addEventListener('abort', () => no(o.signal.reason)));
  const four = ['a', 'b', 'c', 'd'],
    go = (from, to) => cord(from, 'trigger', to, 'run');
  const b = boot({
    panes: [
      pane('go', 'button'),
      pane('go2', 'button'),
      ...four.map((x) => pane(x, 'ai')),
      pane('after', 'ai'),
      pane('yes', 'ask'),
      pane('x', 'ai'),
    ],
    cables: [...four.map((x) => go('go', x)), cord('a', 'text', 'after', 'text'), go('go2', 'x'), go('go2', 'yes')],
    reply: hang,
  });
  const start = (from) => assert.equal(b.ai.run(E, 'desk', from).status, 200),
    states = () => Object.fromEntries(b.ai.state(E, 'desk').cards.map((c) => [c.card, c.state]));
  start('go');
  start('go');
  await until(() => b.asked.length === 3);
  assert.equal(b.ai.stopAll(E, 'desk').stopped, 4);
  await b.idle();
  await new Promise((r) => setTimeout(r, 20));
  assert.equal(b.asked.length, 3, 'the fourth and the second run never start');
  assert.equal(b.ai.stopAll(E, 'desk').stopped, 0);
  // Only the chains through one card: also one that has yet to come to it, and not the others.
  start('go2');
  await until(() => b.asked.length === 4 && b.card('yes').asking.length);
  start('go');
  await until(() => b.asked.length === 6);
  assert.equal(b.ai.stopAll(E, 'desk', ['after']).stopped, 4);
  await until(() => states().a === 'idle' && states().d === 'idle');
  assert.equal(states().x, 'running');
  assert.equal(b.card('yes').asking.length, 1);
  b.ai.stopAll(E, 'desk', ['x']);
  await b.idle();
  assert.equal(b.card('yes').asking.length, 0, 'a question goes with its chain');
});
test('Stop all on a loop keeps its place', async () => {
  const b = boot({
    ...contest(4),
    reply: (ask, p, n, o) =>
      n > 9 ? new Promise((_, no) => o.signal.addEventListener('abort', () => no(o.signal.reason))) : ask,
  });
  b.ai.run(E, 'desk', 'loop', 'you', '', null, null, null, undefined, { approve: 28 });
  await until(() => b.asked.length === 10);
  b.ai.stopAll(E, 'desk');
  await b.idle();
  assert.match(b.card('loop').problem, /Stopped in round 2 of 4/);
  assert.deepEqual(b.card('loop').loop.goOn, { round: 2, most: 21 });
});
