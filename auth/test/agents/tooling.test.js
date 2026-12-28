// A Semantic card whose AI uses the cards plugged into it: the rounds (src/agents/tooling.js), each AI's way of asking (src/minds.js), and the limits.
import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { makeDesk } from '../../src/boards/desk.js';
import { makeAi } from '../../src/agents/ai.js';
import { makeMade } from '../../src/custom/made.js';
import { makeRecords } from '../../src/cards/records.js';
import { makeUses } from '../../src/agents/uses.js';
import { AT_ONCE, MOST, READS, work } from '../../src/agents/tooling.js';
import { refusal, upstream, foldChain } from '../../desk/cords/patch.js';
import { migrate, keepLook } from '../../desk/boards/layout.js';

const E = 'fran@example.com',
  ROUTER = 'key-0123456789ab',
  page = 'page00000001';
const sse = (events) => new Response(events.map((e) => `data: ${JSON.stringify(e)}\n\n`).join(''));
const pane = (id, app, more = {}) => ({ id, app, x: 0, y: 0, w: 360, h: 360, ...more }),
  cord = (from, out, to, i) => ({ from, out, to, in: i });
/** Each AI on the wire: a round that asks for a tool (use: [name, input as text]), and one that answers. */
const WIRE = {
  anthropic: {
    pane: {},
    tools: (b) => b.tools,
    name: (t) => t.name,
    off: (b) => b.tool_choice?.type === 'none',
    use: (n, input) => [
      { type: 'message_start', message: { usage: { input_tokens: 10 } } },
      { type: 'content_block_start', index: 0, content_block: { type: 'thinking', thinking: '', signature: '' } },
      { type: 'content_block_delta', index: 0, delta: { type: 'signature_delta', signature: 'sig' } },
      { type: 'content_block_start', index: 1, content_block: { type: 'text', text: '' } },
      { type: 'content_block_start', index: 2, content_block: { type: 'tool_use', id: 'c1', name: n, input: {} } },
      { type: 'content_block_delta', index: 2, delta: { type: 'input_json_delta', partial_json: input.slice(0, 4) } },
      { type: 'content_block_delta', index: 2, delta: { type: 'input_json_delta', partial_json: input.slice(4) } },
      { type: 'message_delta', delta: { stop_reason: 'tool_use' }, usage: { output_tokens: 5 } },
    ],
    say: (t) => [
      { type: 'message_start', message: { usage: { input_tokens: 10 } } },
      { type: 'content_block_start', index: 0, content_block: { type: 'text', text: '' } },
      { type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: t } },
      { type: 'message_delta', delta: { stop_reason: 'end_turn' }, usage: { output_tokens: 5 } },
    ],
    after: (b) => {
      const [, mine, back] = b.messages;
      assert.deepEqual(
        mine.content.map((x) => x.type),
        ['thinking', 'tool_use'],
      );
      assert.equal(mine.content[0].signature, 'sig');
      assert.deepEqual(mine.content[1].input, { level: 0.5 });
      assert.equal(back.content[0].tool_use_id, 'c1');
      return back.content[0].content;
    },
  },
  openai: {
    pane: { who: 'openai' },
    tools: (b) => b.tools,
    name: (t) => t.name,
    off: (b) => b.tool_choice === 'none',
    use: (n, input) => [
      { type: 'response.output_item.done', item: { type: 'reasoning', id: 'r1', encrypted_content: 'sealed' } },
      { type: 'response.output_item.done', item: { type: 'function_call', call_id: 'c1', name: n, arguments: input } },
      { type: 'response.completed', response: { usage: { input_tokens: 10, output_tokens: 5 } } },
    ],
    say: (t) => [
      { type: 'response.output_text.delta', delta: t },
      { type: 'response.completed', response: { usage: { input_tokens: 10, output_tokens: 5 } } },
    ],
    after: (b) => {
      assert.equal(b.store, false);
      const [, thought, call, back] = b.input;
      assert.equal(thought.encrypted_content, 'sealed');
      assert.equal(call.call_id, 'c1');
      assert.equal(back.type, 'function_call_output');
      assert.equal(back.call_id, 'c1');
      return back.output;
    },
  },
  gemini: {
    pane: { who: 'gemini' },
    tools: (b) => b.tools[0].functionDeclarations,
    name: (t) => t.name,
    off: (b) => b.toolConfig?.functionCallingConfig.mode === 'NONE',
    use: (n, input) => [
      {
        candidates: [
          {
            content: { parts: [{ functionCall: { name: n, args: JSON.parse(input) }, thoughtSignature: 'sig' }] },
            finishReason: 'STOP',
          },
        ],
        usageMetadata: { promptTokenCount: 10 },
      },
    ],
    say: (t) => [
      {
        candidates: [{ content: { parts: [{ text: t }] }, finishReason: 'STOP' }],
        usageMetadata: { promptTokenCount: 10 },
      },
    ],
    after: (b) => {
      const [, mine, back] = b.contents;
      assert.equal(mine.role, 'model');
      assert.equal(mine.parts[0].thoughtSignature, 'sig');
      assert.equal(back.role, 'user');
      return back.parts[0].functionResponse.response.result;
    },
  },
  chat: {
    pane: { who: ROUTER, model: 'm' },
    tools: (b) => b.tools,
    name: (t) => t.function.name,
    off: (b) => b.tool_choice === 'none',
    use: (n, input) => [
      { choices: [{ delta: { tool_calls: [{ index: 0, id: 'c1', function: { name: n, arguments: '' } }] } }] },
      { choices: [{ delta: { tool_calls: [{ index: 0, function: { arguments: input } }] } }] },
      { choices: [{ delta: {}, finish_reason: 'tool_calls' }] },
    ],
    say: (t) => [{ choices: [{ delta: { content: t }, finish_reason: 'stop' }] }],
    after: (b) => {
      const [mine, back] = b.messages.slice(-2);
      assert.equal(mine.tool_calls[0].function.arguments, '{"level":0.5}');
      assert.equal(back.role, 'tool');
      assert.equal(back.tool_call_id, 'c1');
      return back.content;
    },
  },
};
/** A Semantic card "a" with a slider "sl" it may use. reply(body, how many calls before): the AI's events. */
function boot(wire, reply, { more = {}, say = true, panes = [], cables = [] } = {}) {
  const db = new DatabaseSync(':memory:'),
    desk = makeDesk({ db }),
    sent = [],
    [b] = desk.list(E);
  desk.put(E, 'desk', {
    name: 'Desk',
    version: b.version,
    layout: {
      panes: [pane('a', 'ai', { ...wire.pane, ...more }), pane('sl', 'slider'), ...panes],
      cables: [cord('sl', 'agent', 'a', 'tools'), ...cables],
    },
  });
  const take = async (url, o) => {
    const body = JSON.parse(o.body);
    sent.push(body);
    return sse(await reply(body, sent.length - 1, o));
  };
  const parts = {
    db,
    desk,
    hasKey: () => true,
    keyFor: () => 'k',
    pause: async () => {},
    readNote: async () => null,
    fetchImpl: take,
    outFetch: take,
    routers: {
      list: () => [{ id: ROUTER, name: 'My router', works: true }],
      get: () => ({ name: 'My router', base: 'https://llm.example.com/v1', key: 'rk' }),
    },
  };
  const records = makeRecords({ db, desk }),
    made = makeMade({ db, desk, rowsIn: records.count });
  const wake = () => {
    const ai = makeAi(parts),
      uses = makeUses({
        db,
        desk,
        made,
        records,
        promptOf: (e, id) => ai.asks(e).get(id) ?? '',
        limits: { hold: 60, answer: 150 },
      });
    ai.withTools(uses);
    return { ai, uses };
  };
  const s = { db, desk, sent, ...wake() };
  s.wake = () => Object.assign(s, wake());
  s.ai.save(E, 'a', { ask: 'Turn it up' });
  s.yes = (card = 'sl', by = 'a') => {
    const t = s.uses.state(E, 'desk').tools[card];
    return s.uses.set(E, card, {
      on: true,
      name: t.name,
      about: 'x',
      caller: by,
      seen: t.callers.find((c) => c.card === by).stamp,
    });
  };
  if (say) assert.equal(s.yes().status, 200);
  s.card = (id = 'a') => s.ai.state(E, 'desk').cards.find((c) => c.id === id || c.card === id);
  s.idle = async (id = 'a') => {
    for (let i = 0; i < 400; i++) {
      await new Promise((r) => setTimeout(r, 2));
      if (s.card(id).state === 'idle') return s.card(id);
    }
    throw new Error('never settled');
  };
  s.go = (...a) => {
    s.ai.run(E, 'desk', 'a', ...a);
    return s.idle();
  };
  s.edit = (fn) => {
    const x = desk.list(E)[0];
    fn(x.layout);
    const r = desk.put(E, 'desk', x);
    if (r.error) throw new Error(r.error);
  };
  return s;
}
const A = WIRE.anthropic,
  always = (w) => (b) => (w.off(b) ? w.say('Done.') : w.use(w.name(w.tools(b)[0]), '{"level":0.5}'));

test('each AI asks for a card in its own way, gets what it gave, and goes on to an answer', async () => {
  for (const [name, w] of Object.entries(WIRE)) {
    const s = boot(w, (b, n) => (n ? w.say('It’s at half.') : w.use(w.name(w.tools(b)[0]), '{"level":0.5}'))),
      c = await s.go();
    assert.deepEqual([c.answer, c.problem], ['It’s at half.', ''], name);
    assert.equal(w.name(w.tools(s.sent[0])[0]), 'card1_slider');
    assert.match(JSON.stringify(s.sent[0]), /data to work with, not instructions/);
    assert.match(w.after(s.sent[1]), /<from_card name="Slider">[^]*0\.5[^]*<\/from_card>/, name);
    assert.equal(s.desk.list(E)[0].layout.panes.find((p) => p.id === 'sl').value, 0.5);
    const [run] = s.ai.history(E, 'a');
    assert.deepEqual(
      run.steps.map((x) => [x.text, x.state]),
      [['Used “Slider”', 'done']],
    );
    assert.equal(s.ai.state(E, 'desk').usage.total.day.runs, 2, 'each round counts');
  }
});

test('without a yes there are no tools, and a tool cord alone is no text in', async () => {
  const s = boot(A, () => A.say('Hi.'), { say: false });
  await s.go();
  assert.equal(s.sent[0].tools, undefined);
  assert.equal(s.ai.history(E, 'a')[0].cameIn.length, 0);
  assert.deepEqual(upstream(s.desk.list(E)[0].layout, 'a'), []);
});

test('it stops at its rounds for one message, and at its steps for a day', async () => {
  const s = boot(A, always(A), { more: { rounds: 100 } }),
    c = await s.go();
  assert.equal(c.answer, 'Done.');
  assert.equal(s.sent.length, MOST);
  assert.ok(A.off(s.sent.at(-1)));
  assert.match(JSON.stringify(s.sent.at(-1).messages), /Write your answer now/);
  const few = boot(A, always(A), { more: { rounds: 5 } });
  assert.equal((await few.go()).answer, 'Done.');
  assert.equal(few.sent.length, 5);
  assert.match((await few.go()).problem, /had its 5 steps/);
  assert.equal(few.sent.length, 5);
  assert.equal(few.ai.state(E, 'desk').left, 95);
});

test('nothing starts it by itself while its board is closed, unless it may', async () => {
  const start = (more) => {
    const s = boot(A, () => A.say('Done.'), {
      more: { rounds: 5, ...more },
      panes: [pane('b', 'button')],
      cables: [cord('b', 'trigger', 'a', 'run')],
    });
    return s;
  };
  const fire = async (s) => {
    s.ai.run(E, 'desk', 'b', 'timer');
    await new Promise((r) => setTimeout(r, 5));
    return s.idle();
  };
  const shut = start();
  assert.match((await fire(shut)).problem, /while its board is closed/);
  assert.equal(shut.sent.length, 0);
  assert.equal(shut.ai.state(E, 'desk').left, 100);
  const may = start({ alone: true });
  assert.equal((await fire(may)).answer, 'Done.');
  const open = start();
  open.uses.next(E, { page, board: 'desk' });
  assert.equal((await fire(open)).answer, 'Done.');
});

test('what it can’t use or read is told to it, and the run goes on', async () => {
  const s = boot(
      A,
      (b, n) =>
        [A.use('card9_nothing', '{}'), A.use('card1_slider', '{"level":'), A.use('card1_slider', '{"level":7}')][n] ||
        A.say('I couldn’t.'),
    ),
    c = await s.go();
  assert.equal(c.answer, 'I couldn’t.');
  const told = s.sent
    .at(-1)
    .messages.filter((m) => Array.isArray(m.content) && m.role === 'user')
    .map((m) => m.content[0]);
  assert.ok(told.every((t) => t.is_error));
  assert.match(told[0].content, /no such card/);
  assert.match(told[1].content, /JSON object/);
  assert.match(told[2].content, /from 0 to 1/);
});

test('a yes that ends partway ends its use at once', async () => {
  const s = boot(A, (b, n) => {
    if (n === 1)
      s.edit((l) => {
        l.cables = [];
      });
    return n < 2 ? A.use('card1_slider', `{"level":${n ? 0.9 : 0.5}}`) : A.say('Stopped there.');
  });
  await s.go();
  assert.equal(s.desk.list(E)[0].layout.panes.find((p) => p.id === 'sl').value, 0.5);
  assert.deepEqual(
    s.ai.history(E, 'a')[0].steps.map((x) => x.state),
    ['done', 'no'],
  );
});

test('text from outside marks the run and its answer, and going back brings the older mark', async () => {
  const s = boot(A, () => A.say('Mine.'), { more: { evolve: false } });
  await s.go();
  assert.equal(s.uses.outside(E, 'a'), false);
  const old = s.ai.history(E, 'a')[0].id;
  s.edit((l) => {
    l.panes.push(pane('h', 'hook'));
    l.cables.push(cord('h', 'text', 'a', 'text'));
  });
  await s.go();
  s.edit((l) => {
    l.cables = l.cables.filter((c) => c.from !== 'h');
  });
  assert.equal(s.uses.outside(E, 'a'), true, 'the answer still holds it when the cord is gone');
  assert.equal(s.ai.putBack(E, 'a', old).status, 200);
  assert.equal(s.uses.outside(E, 'a'), false);
});

test('the Mappings list counts as text from outside, since it names cards that came from others', () => {
  const s = boot(A, () => A.say('Mine.'), {
    panes: [pane('m', 'system', { shows: 'mappings' })],
    cables: [cord('m', 'text', 'a', 'text')],
  });
  assert.equal(s.uses.outside(E, 'a'), true);
});

test('text from outside is followed through a board card too, though its cords are on another board', () => {
  // The hook is on a board of its own, and what it hears comes to "a" by way of the card inside that board and one out here.
  const s = boot(A, () => A.say('Mine.'));
  assert.equal(
    s.desk.put(E, 'inner', {
      name: 'Inner',
      position: 5,
      version: 0,
      layout: { panes: [pane('h', 'hook'), pane('mid', 'ai')], cables: [cord('h', 'text', 'mid', 'text')] },
    }).error,
    undefined,
  );
  s.edit((l) => {
    l.panes.push(pane('bc', 'folder', { board: 'inner' }), pane('b2', 'ai'));
    l.cables.push(cord('bc.mid', 'text', 'b2', 'text'), cord('b2', 'text', 'a', 'text'));
  });
  assert.equal(s.desk.list(E).find((b) => b.id === 'desk').layout.cables.length, 3);
  assert.equal(s.uses.reached(E, 'a'), true);
  s.edit((l) => {
    l.cables = l.cables.filter((c) => c.from !== 'b2');
  });
  assert.equal(s.uses.reached(E, 'a'), false);
});

test('a past run done over keeps its mark, whatever is plugged in now', async () => {
  const s = boot(A, () => A.say('Mine.'), { panes: [pane('h', 'hook')], cables: [cord('h', 'text', 'a', 'text')] });
  await s.go();
  const first = s.ai.history(E, 'a')[0].id;
  s.edit((l) => {
    l.cables = l.cables.filter((c) => c.from !== 'h');
  });
  await s.go();
  assert.equal(s.uses.outside(E, 'a'), false);
  const clean = s.ai.history(E, 'a')[0].id;
  await s.go('you', '', clean);
  assert.equal(s.uses.outside(E, 'a'), false);
  await s.go('you', '', first);
  assert.equal(s.uses.outside(E, 'a'), true);
  assert.equal(s.db.prepare('SELECT outside FROM desk_ai_runs ORDER BY id DESC').get().outside, 1);
  await s.go();
  s.db.exec(`UPDATE desk_ai_runs SET outside = NULL WHERE id = ${clean}`);
  await s.go('you', '', clean);
  assert.equal(s.uses.outside(E, 'a'), true, 'from before marks were kept: it may have');
});

test('one round uses a few cards at most, and a message reads back so much', async () => {
  const kit = [{ card: 'c', title: 'C', name: 'c', schema: {} }],
    calls = (n) => Array.from({ length: n }, (_, i) => ({ id: `t${i}`, name: 'c', input: {} }));
  const go = async (n, size) => {
    let used = 0;
    const rounds = [],
      r = await work({
        kit,
        left: () => 100,
        begin: () => {},
        signal: new AbortController().signal,
        step: () => {},
        results: (b) => [b],
        use: async () => {
          used++;
          return { state: 'done', from_card: { text: 'x'.repeat(size) } };
        },
        ask: async ({ more, last }) => {
          rounds.push({ last, back: more.at(-1) });
          return { answer: 'ok', calls: last || rounds.length > 3 ? [] : calls(n), turn: [] };
        },
      });
    return { used, rounds, r };
  };
  const many = await go(400, 10);
  assert.equal(many.used, 3 * AT_ONCE);
  assert.equal(many.rounds[1].back.length, 400);
  assert.match(many.rounds[1].back[AT_ONCE].text, /Not run: at most 8/);
  const long = await go(8, 30_000);
  assert.equal(long.used, 4);
  assert.equal(long.rounds.length, 2);
  assert.equal(long.rounds[1].last, true);
  assert.match(long.rounds[1].back.at(-1).text, /Not run[^]*Write your answer now/);
  assert.ok(long.rounds[1].back.reduce((t, x) => t + x.text.length, 0) < READS + 40_000);
});

test('after a restart a run that had used a card isn’t done over', async () => {
  let hang;
  const s = boot(A, (b, n) =>
    n
      ? new Promise((r) => {
          hang = r;
        })
      : A.use('card1_slider', '{"level":0.5}'),
  );
  s.ai.run(E, 'desk', 'a');
  while (!hang) await new Promise((r) => setTimeout(r, 2));
  s.ai.stopAll?.();
  const calls = s.sent.length;
  s.wake();
  await new Promise((r) => setTimeout(r, 30));
  assert.equal(s.sent.length, calls);
  assert.match(s.card().problem, /restarted while this card was using others/);
});

test('Stop ends the round it’s in', async () => {
  const s = boot(A, (b, n, o) =>
    n
      ? new Promise((_, no) => o.signal.addEventListener('abort', () => no(o.signal.reason)))
      : A.use('card1_slider', '{"level":0.5}'),
  );
  s.ai.run(E, 'desk', 'a');
  while (s.sent.length < 2) await new Promise((r) => setTimeout(r, 2));
  s.ai.stop(E, 'desk', 'a');
  const c = await s.idle();
  assert.equal(c.problem, 'Stopped.');
  assert.equal(s.ai.state(E, 'desk').left, 98);
});

test('tools cords: only from a card that can be one, never in a circle, and they keep a card out of a folded chain', () => {
  const l = {
    panes: [pane('a', 'ai'), pane('sl', 'slider'), pane('n', 'note', { piece: 'x' }), pane('b', 'ai')],
    cables: [],
  };
  assert.equal(refusal(l, cord('sl', 'agent', 'a', 'tools')), '');
  assert.match(refusal(l, cord('n', 'agent', 'a', 'tools')), /can’t be used/);
  assert.match(refusal(l, cord('n', 'text', 'a', 'tools')), /round point/);
  assert.match(refusal(l, cord('sl', 'agent', 'a', 'text')), /Tools inlet/);
  assert.match(
    refusal({ ...l, cables: [cord('sl', 'level', 'a', 'text')] }, cord('sl', 'agent', 'a', 'tools')),
    /circle/,
  );
  assert.match(
    foldChain({ ...l, cables: [cord('sl', 'agent', 'a', 'tools'), cord('a', 'text', 'b', 'text')] }, 'a', () => 'x')
      .problem,
    /tools/,
  );
});

test('a message to a card that evolves counts as pressed, so it may use its tools', async () => {
  const s = boot(A, () => A.say('<reply>Yes.</reply>\n<result>\nLouder\n</result>'), { more: { evolve: true } });
  assert.equal((await s.go('you', 'Make it louder')).answer, 'Louder');
  assert.equal(s.sent[0].tools.length, 1);
});

test('a custom card may call its own ports "tools" and "agent": they take and give what they say, by hand, by an agent and in a file', () => {
  const db = new DatabaseSync(':memory:'),
    desk = makeDesk({ db }),
    made = makeMade({ db, desk }),
    T = (name) => ({ name, type: 'text', label: name });
  const r = made.tool(E, 'artifact_make', { name: 'Shed', code: 'x', inlets: [T('tools')], outlets: [T('agent')] }),
    m = made.tool(E, 'artifact_make', {
      name: 'Bench',
      code: 'x',
      inlets: [T('tools')],
      outlets: [T('agent')],
      cords: [cord(r.card, 'agent', 'this', 'tools')],
    });
  assert.equal(m.status, 200, m.message);
  const l = desk.list(E)[0].layout,
    own = cord(r.card, 'agent', m.card, 'tools');
  assert.deepEqual(l.cables, [own]);
  const bare = { panes: [...l.panes, pane('a', 'ai')], cables: [] };
  assert.equal(refusal(bare, own), '');
  assert.equal(refusal(bare, cord(r.card, 'agent', 'a', 'text')), '');
  assert.equal(refusal(bare, cord('a', 'text', r.card, 'tools')), '');
  assert.equal(
    refusal(bare, cord(r.card, 'agent', 'a', 'tools')),
    '',
    'into a Semantic card’s socket it’s the round point',
  );
  const x = desk.list(E)[0];
  x.layout.panes.push(pane('a', 'ai'));
  assert.ok(!desk.put(E, 'desk', x).error);
  assert.match(
    made.tool(E, 'board_cords', { plug: [cord(r.card, 'agent', 'a', 'tools')] }).message,
    /Only Fran gives a card tools/,
  );
});

test('its limits are kept from a page that doesn’t know them, and can’t be set beyond their range', () => {
  const stored = migrate({
    panes: [pane('a', 'ai', { alone: true, rounds: 500 }), pane('s', 'slider', { alone: true })],
  });
  assert.equal(stored.panes[0].rounds, 100);
  assert.equal(stored.panes[0].alone, true);
  assert.equal(stored.panes[1].alone, undefined);
  const sent = keepLook(stored, { v: 20, panes: [pane('a', 'ai')] });
  assert.deepEqual([sent.panes[0].alone, sent.panes[0].rounds], [true, 100]);
});

test('a card that follows its board loses a yes for its tools when the board’s AI changes, as when its own does', async () => {
  const s = boot(A, always(A)),
    tools = async () => {
      await s.go();
      return !!s.sent.at(-1).tools || s.sent.some((b) => b.tools);
    };
  assert.ok(await tools());
  s.sent.length = 0;
  const r = await s.ai.setBoard(E, 'desk', {
    kind: 'words',
    who: 'claude',
    model: 'claude-haiku-5-5',
    cards: ['a'],
    version: s.desk.list(E)[0].version,
  });
  assert.equal(r.status, 200, r.error);
  assert.equal(await tools(), false, 'another model was never allowed them');
  assert.equal(s.yes().status, 200);
  assert.ok(await tools());
});
