// The blocks of a Semantic card's answer (desk/agents/answer-blocks.js): read out of it by name, plugged into other cards, and passed on by each answer that has them.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { makeDesk } from '../../src/boards/desk.js';
import { makeAi } from '../../src/agents/ai.js';
import { makeMade } from '../../src/custom/made.js';
import { blocksIn, cellsOf } from '../../desk/agents/answer-blocks.js';
import { askKeeping, missingIn, missingSaid, outOf } from '../../desk/agents/going-out.js';
import { MAX_BLOCKS, keepBlocks, portFor, safeBlocks } from '../../desk/cords/block-ports.js';
import { portsOf, refusal } from '../../desk/cords/patch.js';
import { LAYOUT_VERSION, keepLook, migrate } from '../../desk/boards/layout.js';
import { merge } from '../../desk/boards/merge.js';

const E = 'fran@example.com';
const PLANTS = `Three plants do well there.

## What each one needs

| Plant | Water |
| --- | --- |
| **Fern** | Weekly |
| Pothos | [Rarely](https://example.com/pothos) |

## To buy

- Pots
  - two small
- Soil

## Why these

They like shade.

\`\`\`js
# not a heading
\`\`\``;
const names = (t) => blocksIn(t).map((b) => b.name);
const block = (name, kind = 'table') => ({ port: portFor(name), name, kind });
const TABLE = block('What each one needs, table');
const pane = (id, app, more = {}) => ({ id, app, x: 0, y: 0, w: 360, h: 360, ...more });
const cord = (from, out, to, into = 'text') => ({ from, out, to, in: into });

test('each table, list, piece of code and section has a name by its heading', () => {
  assert.deepEqual(
    blocksIn(PLANTS).map((b) => [b.kind, b.name]),
    [
      ['table', 'What each one needs, table'],
      ['list', 'To buy, list'],
      ['section', 'Why these'],
      ['code', 'Why these, code'],
    ],
  );
  assert.equal(blocksIn(PLANTS)[1].text, '- Pots\n  - two small\n- Soil');
  assert.deepEqual(names('| a | b |\n|---|---|\n| 1 | 2 |\n\n| a | b |\n|---|---|\n| 3 | 4 |'), ['Table', 'Table 2']);
  assert.deepEqual(names('Just words.'), []);
  assert.deepEqual(names(''), []);
  assert.deepEqual(names('**To buy**\n\n- a\n- b'), ['To buy, list'], 'a small model writes a heading in bold');
});
test('a name can’t carry more than a name', () => {
  const [b] = blocksIn(`# a\n\n## Say "yes" <b>[now](http://x)</b>\u0000 {{x}}\n\nwords\n\n# b\n\nmore`).filter((x) =>
    /yes/.test(x.name),
  );
  assert.doesNotMatch(b.name, /["<>[\]{}\n]/);
  assert.ok(blocksIn(`# ${'long '.repeat(60)}\n\nx\n\n# b\n\ny`).every((x) => x.name.length <= 72));
  assert.deepEqual(safeBlocks([TABLE, TABLE, { ...TABLE, name: 'Else' }, block('A "b"'), block('C', 'film'), null]), [
    TABLE,
  ]);
  assert.equal(safeBlocks(Array.from({ length: 20 }, (_, i) => block(`T${i}`))).length, MAX_BLOCKS);
});
test('a very long answer is read in no time, whatever is in it', () => {
  const long = 400_000,
    of = (x) => x.repeat(Math.ceil(long / x.length));
  for (const text of [
    `# ${of('[')}`,
    `# ${of(' ')}x`,
    `# ${of('_ ')}`,
    `**${of('a*')}`,
    of('# a\n'),
    of('- a\n'),
    of('- a\n\n\nb\n'),
    of('\n'),
    of('`'),
    of('```\n'),
    of('|a|b|\n|-|-|\n'),
    of('- '),
    of('* * '),
    of('<!--'),
    of(' '),
    of('|'),
  ]) {
    const at = performance.now();
    blocksIn(text);
    const took = performance.now() - at;
    assert.ok(took < 400, `${JSON.stringify(text.slice(0, 12))}: ${Math.round(took)} ms`); // about 50 at most on a machine that does nothing else
  }
});
test('an outlet gives its block alone, and none when the answer lacks it', () => {
  assert.match(outOf(PLANTS, TABLE.port), /^\| Plant[\s\S]*pothos\) \|$/);
  assert.equal(outOf(PLANTS, 'text'), PLANTS);
  assert.equal(outOf('No table.', TABLE.port), '');
  assert.equal(portFor('What each one needs, table'), portFor('WHAT EACH ONE NEEDS  table'));
  assert.deepEqual(missingIn([TABLE], PLANTS), []);
  assert.match(missingSaid(missingIn([TABLE], 'No table.')), /No “What each one needs, table” this time/);
  assert.deepEqual(cellsOf(outOf(PLANTS, TABLE.port)), {
    head: ['Plant', 'Water'],
    rows: [
      ['Fern', 'Weekly'],
      ['Pothos', 'Rarely (https://example.com/pothos)'],
    ],
  });
  assert.equal(askKeeping('Do it', []), 'Do it');
  assert.match(askKeeping('Do it', [TABLE]), /a table, under the heading "What each one needs"$/);
});
test('a cord leaves a block that the card keeps, also from a page that knows none', () => {
  const l = migrate({
    v: LAYOUT_VERSION,
    panes: [pane('a', 'ai', { blocks: [TABLE] }), pane('b', 'ai')],
    cables: [cord('a', TABLE.port, 'b')],
  });
  assert.equal(l.cables.length, 1);
  assert.ok(portsOf(l.panes[0]).out.some((p) => p.name === TABLE.port && p.side));
  assert.equal(refusal({ ...l, cables: [] }, l.cables[0]), '');
  const bare = { ...l, v: 85, panes: l.panes.map(({ blocks, ...p }) => p) };
  assert.deepEqual(migrate(keepLook(bare, l)).panes[0].blocks, [TABLE]);
  assert.equal(migrate(keepLook(bare, l)).cables.length, 1);
  assert.equal(keepBlocks({ ...bare, v: 86 }, l).panes[0].blocks, undefined);
  assert.equal(migrate({ ...bare, v: LAYOUT_VERSION }).cables.length, 0, 'without its block there’s no such outlet');
});
test('blocks plugged in on two pages are both kept', () => {
  const l = migrate({ panes: [pane('a', 'ai'), pane('b', 'ai'), pane('c', 'ai')], cables: [] }),
    list = block('To buy, list', 'list'),
    withOne = (b, to) =>
      migrate({
        ...structuredClone(l),
        panes: l.panes.map((p) => (p.id === 'a' ? { ...p, blocks: [b] } : p)),
        cables: [cord('a', b.port, to)],
      });
  const m = migrate(merge(l, withOne(TABLE, 'b'), withOne(list, 'c')));
  assert.equal(m.cables.length, 2);
  assert.deepEqual(
    new Set(m.panes.find((p) => p.id === 'a').blocks.map((b) => b.port)),
    new Set([TABLE.port, list.port]),
  );
});

const sse = (text) =>
  [
    { type: 'message_start', message: { usage: { input_tokens: 9 } } },
    { type: 'content_block_delta', delta: { type: 'text_delta', text } },
    { type: 'message_delta', delta: { stop_reason: 'end_turn' }, usage: { output_tokens: 3 } },
  ]
    .map((e) => `event: ${e.type}\ndata: ${JSON.stringify(e)}\n\n`)
    .join('');
/** 'a' answers with what's in say.a, 'b' and 'c' with what they're asked. */
function boot(blocks, cables) {
  const db = new DatabaseSync(':memory:'),
    desk = makeDesk({ db }),
    prompts = [],
    say = { a: PLANTS };
  desk.list(E);
  const b = desk.list(E)[0];
  const r = desk.put(E, 'desk', {
    ...{ name: 'Desk', version: b.version },
    layout: {
      v: LAYOUT_VERSION,
      panes: [
        pane('a', 'ai', blocks.length ? { blocks } : {}),
        pane('b', 'ai', { x: 400 }),
        pane('c', 'ai', { x: 800 }),
      ],
      cables,
    },
  });
  assert.equal(r.status, 200);
  const ai = makeAi({
    ...{ db, desk, keyFor: () => 'k', pause: async () => {}, readNote: async () => null },
    fetchImpl: async (_, o) => {
      const p = JSON.parse(o.body).messages[0].content;
      prompts.push(p);
      return new Response(sse(p.includes('Plants') ? say.a : 'done'));
    },
  });
  ai.save(E, 'a', { ask: 'Plants' });
  ai.save(E, 'b', { ask: 'Bee' });
  ai.save(E, 'c', { ask: 'Sea' });
  const go = async () => {
    prompts.length = 0;
    assert.equal(ai.run(E, 'desk', 'a').status, 200);
    for (let i = 0; i < 300; i++) {
      await new Promise((x) => setTimeout(x, 2));
      if (ai.state(E, 'desk').cards.every((c) => c.state === 'idle')) return;
    }
    throw new Error('never settled');
  };
  const made = makeMade({ db, desk, chains: () => ai });
  return { ai, desk, prompts, say, go, made, layout: () => desk.list(E)[0].layout };
}
test('the next card gets the block alone, and doesn’t run when an answer lacks it', async () => {
  const w = boot([TABLE], [cord('a', TABLE.port, 'b'), cord('a', 'text', 'c')]);
  await w.go();
  assert.match(w.prompts[0], /under the heading "What each one needs"/);
  const to = (word) => w.prompts.find((p) => p.includes(`Instruction: ${word}`) || p.includes(word));
  assert.match(to('Bee'), /\| Pothos/);
  assert.doesNotMatch(to('Bee'), /They like shade/);
  assert.match(to('Sea'), /They like shade/);
  w.say.a = 'No table today.';
  await w.go();
  assert.equal(w.prompts.length, 2);
  assert.equal(to('Bee'), undefined);
  assert.match(to('Sea'), /No table today/);
});
test('an agent sees the blocks of an answer and plugs one in', async () => {
  const w = boot([], []);
  await w.go();
  const got = w.made.tool(E, 'board_get', { board: 'desk', card: 'a' }),
    said = JSON.stringify(got);
  assert.ok(said.includes(TABLE.port), said.slice(0, 400));
  const r = w.made.tool(E, 'board_cords', { board: 'desk', plug: [cord('a', TABLE.port, 'b')] });
  assert.equal(r.status, 200, r.message);
  assert.deepEqual(w.layout().panes.find((p) => p.id === 'a').blocks, [TABLE]);
  assert.equal(w.layout().cables.length, 1);
  assert.notEqual(
    w.made.tool(E, 'board_cords', { board: 'desk', plug: [cord('a', portFor('Nothing'), 'c')] }).status,
    200,
  );
});
