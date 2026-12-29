// The outputs a Semantic card always gives (desk/agents/given-outputs.js): asked for in the AI's strict format or in words, checked, asked for once more, and passed on by their own outlets.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { makeDesk } from '../../src/boards/desk.js';
import { makeAi } from '../../src/agents/ai.js';
import { makeMade } from '../../src/custom/made.js';
import { outputFrom, withOutput } from '../../desk/agents/output-change.js';
import { makeFitting } from '../../src/agents/ai-outputs.js';
import { goesBy, missingIn, missingSaid, outOf } from '../../desk/agents/going-out.js';
import {
  askFilling,
  askGiving,
  numberIn,
  readFilled,
  schemaOf,
  unfit,
  unfitSaid,
  valueOf,
} from '../../desk/agents/given-outputs.js';
import { inShape, listening } from '../../desk/agents/strict.js';
import { FORMATS } from '../../desk/agents/minds.js';
import { keepBlocks, portFor, safeBlocks } from '../../desk/cords/block-ports.js';
import { portsOf, refusal } from '../../desk/cords/patch.js';
import { LAYOUT_VERSION, migrate } from '../../desk/boards/layout.js';

const E = 'fran@example.com';
const output = (name, is, more = {}) => ({ port: portFor(name), name, kind: 'output', is, ...more });
const SCORE = output('Score', 'number', { from: 0, to: 10 }),
  PASS = output('Pass', 'yesno'),
  FAULTS = output('Faults', 'list'),
  MOOD = output('Mood', 'choice', { of: ['Calm', 'Loud'] }),
  NOTE = output('Note', 'text'),
  GRID = output('Grid', 'table');
const ALL = [SCORE, PASS, FAULTS, MOOD, NOTE, GRID];
const FILLED = {
  answer: 'It is close.\n\n## Score\n\nI thought of 3 first.',
  out_1: 7.5,
  out_2: true,
  out_3: ['Six fingers', 'Two\nmoons'],
  out_4: 'calm',
  out_5: '# Big\n\nwords\n\n## Pass\n\n```js\n# code',
  out_6: { columns: ['a', 'b|c'], rows: [['1', '2'], ['3']] },
};
const pane = (id, app, more = {}) => ({ id, app, x: 0, y: 0, w: 360, h: 360, ...more });
const cord = (from, out, to, into = 'text') => ({ from, out, to, in: into });

test('what an AI fills in reads back as it was, whatever its texts hold', () => {
  const md = readFilled(JSON.stringify(FILLED), ALL),
    of = (o) => valueOf(md, o).text;
  assert.deepEqual(unfit(md, ALL), []);
  assert.equal(of(SCORE), '7.5');
  assert.equal(of(PASS), 'Yes');
  assert.equal(of(FAULTS), '- Six fingers\n- Two moons');
  assert.equal(of(MOOD), 'Calm');
  assert.equal(of(NOTE), '### Big\n\nwords\n\n### Pass\n\n```js\n# code\n```');
  assert.equal(of(GRID), '| a | b\\|c |\n| --- | --- |\n| 1 | 2 |\n| 3 |  |');
  assert.equal(readFilled('Just words', ALL), null);
  assert.equal(valueOf(readFilled('{"answer":"","out_1":[]}', [FAULTS]), FAULTS).text, 'None');
});
test('an answer in words is read as small models write it', () => {
  const says = (text, o) => valueOf(text, o).text ?? valueOf(text, o).why;
  for (const [text, want] of [
    ['## Score\n8', '8'],
    ['### SCORE:\n\n**8/10**\n\nBecause.', '8'],
    ['**Score**\n\n8.5.', '8.5'],
    ['Fine.\n\n**Score:** 9', '9'],
    ['- Score: 4', '4'],
    ['## Score\neight', 'isn’t a number'],
    ['## Score\n12', 'isn’t from 0 to 10'],
    ['## Score\n\n## Next\n3', 'is missing'],
    ['```\n## Score\n3\n```', 'is missing'],
    ['No heading at all.', 'is missing'],
  ])
    assert.equal(says(text, SCORE), want, text);
  assert.equal(says('## Pass\nno, it has faults', PASS), 'No');
  assert.equal(says('## Pass\nNone', PASS), 'isn’t yes or no');
  assert.equal(says('## Mood\n"loud".', MOOD), 'Loud');
  assert.equal(says('## Mood\nBoth', MOOD), 'isn’t one of its choices');
  assert.equal(
    says('## Faults\nThree of them:\n\n- a\n  - deep\n\n- b\n\nThat is all.', FAULTS),
    '- a\n  - deep\n\n- b',
  );
  assert.equal(says('## Faults\nNone.', FAULTS), 'None');
  assert.equal(says('## Faults\nIt is good.', FAULTS), 'isn’t a list');
  assert.deepEqual(['1,200', '0,5', '−3', '80%', '', '.', '-', '1.2.3', 'v2'].map(numberIn), [
    1200,
    0.5,
    -3,
    80,
    null,
    null,
    null,
    null,
    null,
  ]);
  assert.equal(unfitSaid(unfit('## Score\nx', [SCORE, PASS])), '“Score” isn’t a number and “Pass” is missing');
});
test('the shape is one that every maker takes', () => {
  const s = schemaOf(ALL);
  assert.deepEqual(Object.keys(s.properties), ['answer', 'out_1', 'out_2', 'out_3', 'out_4', 'out_5', 'out_6']);
  assert.doesNotMatch(JSON.stringify(s), /minimum|maximum|minItems|oneOf/);
  const walk = (x) => {
    if (x.type === 'object') {
      assert.equal(x.additionalProperties, false);
      assert.deepEqual(x.required, Object.keys(x.properties));
      Object.values(x.properties).forEach(walk);
    } else if (x.items) walk(x.items);
  };
  walk(s);
  assert.match(askFilling([SCORE]), /out_1 is "Score": one number from 0 to 10/);
  assert.match(askGiving([MOOD]), /"## Mood": exactly one of "Calm", "Loud"/);
});
test('the free text shows while its fields come in, however they’re cut up', () => {
  const text = 'He said "hi" \\ \n\n🌙 done',
    raw = JSON.stringify({ answer: text, out_1: 'later "answer":"no"' }).replace('🌙', '\\ud83c\\udf19');
  for (const n of [1, 2, 7, 500]) {
    const hear = listening();
    let got = '';
    for (let i = 0; i < raw.length; i += n) {
      const more = hear(raw.slice(i, i + n));
      assert.doesNotMatch(more, /[\ud800-\udbff]$/);
      got += more;
    }
    assert.equal(got, text);
  }
});
test('each maker gets the shape in its own field, and one that turns it down is asked in words from then on', async () => {
  const bodies = {};
  for (const format of Object.keys(FORMATS)) {
    const mind = { format, base: 'https://x', model: `m-${format}` };
    await inShape(mind, [SCORE], async (how) => {
      bodies[format] = how.request(
        format,
        FORMATS[format].ask({ ...mind, key: 'k', system: 's', prompt: how.prompt('p'), effort: 'low', most: 9 }),
      ).body;
    });
  }
  const shape = schemaOf([SCORE]);
  assert.deepEqual(bodies.anthropic.output_config, { effort: 'low', format: { type: 'json_schema', schema: shape } });
  assert.deepEqual(bodies.openai.text.format.schema, shape);
  assert.deepEqual(bodies.gemini.generationConfig.responseFormat.text, { mimeType: 'APPLICATION_JSON', schema: shape });
  assert.equal(bodies.gemini.generationConfig.maxOutputTokens, 9);
  assert.deepEqual(bodies.chat.response_format.json_schema.schema, shape);

  const mind = { format: 'chat', base: 'https://x', model: 'old' },
    asked = [];
  const ask = async (how) => {
    asked.push(how.strict);
    if (how.strict) throw Object.assign(new Error('no'), { status: 400 });
    return 'ok';
  };
  assert.equal((await inShape(mind, [SCORE], ask)).how.strict, false);
  await inShape(mind, [SCORE], ask);
  assert.deepEqual(asked, [true, false, false]);
  await assert.rejects(
    inShape({ ...mind, model: 'busy' }, [SCORE], async () => {
      throw Object.assign(new Error('busy'), { status: 429 });
    }),
    /busy/,
  );
});
test('an output is kept safe, and is a socket of its kind before any answer', () => {
  assert.deepEqual(safeBlocks(ALL), ALL);
  const bad = [
    output('A', 'film'),
    output('B', 'choice', { of: ['one', 'ONE'] }),
    { ...output('C', 'text'), port: portFor('D') },
    output('E"', 'text'),
  ];
  assert.deepEqual(safeBlocks(bad), []);
  assert.deepEqual(safeBlocks([output('N', 'number', { from: 5, to: 1, of: ['x'] })]), [output('N', 'number')]);
  const l = migrate({
    v: LAYOUT_VERSION,
    panes: [pane('a', 'ai', { blocks: [SCORE, FAULTS] }), pane('b', 'ai'), pane('s', 'scope')],
    cables: [cord('a', FAULTS.port, 'b')],
  });
  const port = portsOf(l.panes[0]).out.find((p) => p.name === SCORE.port);
  assert.deepEqual([port.type, port.from, port.to, port.side], ['number', 0, 10, true]);
  assert.equal(l.cables.length, 1);
  assert.match(refusal(l, cord('a', SCORE.port, 'b')), /takes text, not number/);
  // A page from before outputs sends the blocks it knows; the outputs stay.
  const sent = { v: 86, panes: [{ ...l.panes[0], blocks: undefined }, l.panes[1]] };
  assert.deepEqual(keepBlocks(sent, l).panes[0].blocks, [SCORE, FAULTS]);
  assert.equal(keepBlocks({ ...sent, v: 87 }, l).panes[0].blocks, undefined, 'taken away on a page that knows them');
});
test('a block becomes an output with its cord, and a cord that can’t take it comes out', () => {
  const list = { port: portFor('Faults, list'), name: 'Faults, list', kind: 'list' },
    l = migrate({
      v: LAYOUT_VERSION,
      panes: [pane('a', 'ai', { blocks: [list] }), pane('b', 'ai')],
      cables: [cord('a', list.port, 'b'), cord('a', 'text', 'b')],
    });
  const r = withOutput(l, 'a', list.port, FAULTS);
  assert.deepEqual(r.panes[0].blocks, [FAULTS]);
  assert.deepEqual([r.lost, r.cables[0].out, r.cables.length], [0, FAULTS.port, 2]);
  const now = { ...l, ...r },
    asNumber = withOutput(now, 'a', FAULTS.port, output('Faults', 'number'));
  assert.deepEqual([asNumber.lost, asNumber.cables.map((c) => c.out)], [1, ['text']]);
  const gone = withOutput(now, 'a', FAULTS.port, null);
  assert.deepEqual([gone.lost, gone.panes[0].blocks], [1, undefined]);
  const two = { ...now, ...withOutput(now, 'a', '', SCORE) };
  assert.match(withOutput(two, 'a', '', output('SCORE', 'text')).error, /already/);
  assert.equal(withOutput(two, 'a', SCORE.port, output('score', 'text')).error, undefined, 'only its kind changes');
  assert.match(outputFrom({ name: 'x', is: 'number', from: 3 }).error, /both/);
  assert.match(outputFrom({ name: 'x', is: 'choice', of: ['a'] }).error, /two/);
  assert.match(outputFrom({ name: ' ', is: 'text' }).error, /name/);
});
test('only what fits goes out', () => {
  const p = pane('a', 'ai', { blocks: [SCORE, PASS] }),
    md = 'Well.\n\n## Score\n8\n\n## Pass\nmaybe';
  assert.deepEqual(goesBy(p, md), ['text', SCORE.port]);
  assert.equal(outOf(md, SCORE.port, p), '8');
  assert.equal(outOf(md, PASS.port, p), '');
  assert.match(missingSaid(missingIn(p.blocks, md), md), /“Pass” isn’t yes or no in this answer/);
});

const sse = (text) =>
  [
    { type: 'message_start', message: { usage: { input_tokens: 9 } } },
    { type: 'content_block_delta', delta: { type: 'text_delta', text } },
    { type: 'message_delta', delta: { stop_reason: 'end_turn' }, usage: { output_tokens: 3 } },
  ]
    .map((e) => `event: ${e.type}\ndata: ${JSON.stringify(e)}\n\n`)
    .join('');
/** 'a' gives a score and faults, and 'b' takes the faults. says: what the AI answers to a, one after the other; a number is a status. */
function boot(says) {
  const db = new DatabaseSync(':memory:'),
    desk = makeDesk({ db }),
    asked = [];
  desk.list(E);
  const b = desk.list(E)[0];
  const r = desk.put(E, 'desk', {
    ...{ name: 'Desk', version: b.version },
    layout: {
      v: LAYOUT_VERSION,
      panes: [pane('a', 'ai', { blocks: [SCORE, FAULTS] }), pane('b', 'ai', { x: 400 })],
      cables: [cord('a', FAULTS.port, 'b')],
    },
  });
  assert.equal(r.status, 200);
  const ai = makeAi({
    ...{ db, desk, keyFor: () => 'k', pause: async () => {}, readNote: async () => null },
    fetchImpl: async (_, o) => {
      const body = JSON.parse(o.body),
        mine = body.messages[0].content.includes('Look at it');
      asked.push({ card: mine ? 'a' : 'b', body, prompt: body.messages[0].content });
      const said = mine ? says.shift() : 'done';
      return typeof said === 'number'
        ? new Response(JSON.stringify({ error: { message: 'no such field' } }), { status: said })
        : new Response(sse(typeof said === 'string' ? said : JSON.stringify(said)));
    },
  });
  ai.save(E, 'a', { ask: 'Look at it' });
  ai.save(E, 'b', { ask: 'Mend it' });
  const go = async () => {
    asked.length = 0;
    assert.equal(ai.run(E, 'desk', 'a').status, 200);
    for (let i = 0; i < 300; i++) {
      await new Promise((x) => setTimeout(x, 2));
      const { cards } = ai.state(E, 'desk');
      if (cards.every((c) => c.state === 'idle')) return cards.find((c) => c.card === 'a');
    }
    throw new Error('never settled');
  };
  return { ai, asked, go, made: makeMade({ db, desk, chains: () => ai }), layout: () => desk.list(E)[0].layout };
}
const past = (w) => w.ai.history(E, 'a')[0];
const GOOD = { answer: 'Nearly.', out_1: 7, out_2: ['Six fingers'] };
test('an output goes on alone, asked for in the strict format', async () => {
  const w = boot([GOOD]),
    a = await w.go();
  assert.equal(a.answer, 'Nearly.\n\n## Score\n\n7\n\n## Faults\n\n- Six fingers');
  assert.ok(w.asked[0].body.output_config.format.schema.properties.out_2);
  assert.equal(w.asked.length, 2);
  assert.match(w.asked[1].prompt, /- Six fingers/);
  assert.doesNotMatch(w.asked[1].prompt, /Nearly/);
  assert.equal(w.asked[1].body.output_config.format, undefined);
});
test('what doesn’t fit is asked for once more, as a second run', async () => {
  const w = boot([{ ...GOOD, out_1: 70 }, GOOD]),
    a = await w.go();
  assert.match(a.answer, /Score\n\n7\n/);
  assert.deepEqual(
    w.asked.map((x) => x.card),
    ['a', 'a', 'b'],
  );
  assert.match(w.asked[1].prompt, /“Score” isn’t from 0 to 10/);
  assert.equal(past(w).tokens, 24, 'both are counted');
});
test('if it still doesn’t fit nothing goes on, and the last good answer stays', async () => {
  const w = boot([GOOD, 'Nothing here.', '## Score\n3']);
  await w.go();
  const a = await w.go();
  assert.deepEqual(
    w.asked.map((x) => x.card),
    ['a', 'a'],
  );
  assert.match(a.problem, /“Faults” is missing\. Nothing went on\. It was asked twice\./);
  assert.match(a.answer, /Six fingers/);
  assert.equal(past(w).answer, '## Score\n3', 'what it wrote is in its past runs');
});
test('without a run left it isn’t asked again, and one that was cut off isn’t either', async () => {
  class Trouble extends Error {}
  const run = async (cut, afford) => {
    let asks = 0;
    const fitting = makeFitting({
      Trouble,
      afford,
      patiently: async () => {
        asks++;
        return { answer: '## Score\n5' };
      },
    });
    const said = await fitting({
      ...{ mind: { name: 'Claude' }, what: { prompt: 'p' }, how: {}, outputs: [SCORE], run: {} },
      got: { answer: 'x', cut },
      wrote: () => {},
      again: () => {},
    }).then(
      (r) => r.answer,
      (err) => err.message,
    );
    return [asks, said];
  };
  assert.deepEqual(await run(false, () => {}), [1, '## Score\n5']);
  assert.deepEqual(
    await run(false, () => {
      throw new Trouble('All used.');
    }),
    [0, '“Score” is missing. Nothing went on. All used.'],
  );
  assert.deepEqual(await run(true, () => {}), [
    0,
    'Claude reached the length limit, and “Score” is missing. Nothing went on.',
  ]);
});
test('an agent sets the outputs of a card and sees them', async () => {
  const w = boot([GOOD]),
    set = (outputs) => w.made.tool(E, 'board_set_card', { board: 'desk', card: 'a', outputs });
  const outputs = [
    { name: 'Faults', kind: 'list' },
    { name: 'Mood', kind: 'choice', choices: ['Calm', 'Loud'] },
  ];
  assert.equal(set(outputs).status, 200, set(outputs).message);
  assert.deepEqual(w.layout().panes[0].blocks, [FAULTS, MOOD]);
  assert.equal(w.layout().cables.length, 1);
  const said = JSON.stringify(w.made.tool(E, 'board_get', { board: 'desk', card: 'a' }));
  assert.match(said, /choices/);
  assert.ok(said.includes(MOOD.port));
  assert.match(set([]).message, /Unplug the cords/);
  assert.match(
    set([
      { name: 'Faults', kind: 'list' },
      { name: 'faults', kind: 'text' },
    ]).message,
    /twice/,
  );
  assert.match(set([{ name: 'Faults', kind: 'film' }]).message, /Kinds: text, number/);
  assert.equal(
    w.made.tool(E, 'board_add_card', {
      board: 'desk',
      kind: 'semantic',
      prompt: 'Rate it',
      outputs: [{ name: 'Score', kind: 'number', from: 0, to: 10 }],
    }).status,
    200,
  );
  assert.deepEqual(w.layout().panes.at(-1).blocks, [SCORE]);
});

test('the outputs of a very long answer are read in no time, whatever is in it', () => {
  const long = (piece) => piece.repeat(Math.ceil(400_000 / piece.length));
  for (const text of [
    ...['# a\n', '\n**a**\n', 'a: b\n', '\n', '*_', '# a ', ':', '\t \n'].map(long),
    ...['- a\n', '| a | b |\n', '111,', ' '].map((x) =>
      ALL.map((o) => `## ${o.name}\n${long(x).slice(0, 60_000)}x`).join('\n'),
    ),
  ]) {
    const since = performance.now();
    unfit(text, ALL);
    const took = performance.now() - since;
    assert.ok(took < 1000, `${Math.round(took)} ms for ${JSON.stringify(text.slice(0, 20))}`);
  }
});
