// Writing a card's prompt together in its Work chat: passages of it, the last picture, what Fran changed meanwhile, and Apply and make (src/agents/prompt-chat.js).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeAi } from '../../src/agents/ai.js';
import { chatOf } from '../../src/agents/board-chat.js';
import { E, boot } from './agent-boot.js';

const WAS = 'A tall flower at dusk. Soft light. Red petals.';
const chained = (x) =>
  makeAi({
    ...x,
    keyFor: () => 'k',
    readNote: async () => null,
    fetchImpl: async () => new Response('{}', { status: 500 }),
  });
const DOT = 'data:image/png;base64,iVBORw0KGgo=';

/** A desk with a Picture card that has a prompt and has been started, and a Semantic card plugged into it. */
async function ready(t, how = {}) {
  const asked = [],
    d = await boot(t, {
      chained,
      pictures: {
        tool: async (email, args) => {
          asked.push(args);
          return how.shut
            ? { status: 400, message: 'What’s on this card stays on the desk.' }
            : { status: 200, ...args, picture: { width: 8, height: 8 }, pictures: [DOT] };
        },
      },
    });
  await d.join();
  await d.offers();
  const { desk, made } = d.site,
    board = () => desk.list(E).find((b) => b.layout.panes.some((p) => p.id === d.one)),
    add = (args) => {
      const r = made.tool(E, 'board_add_card', { board: board().id, ...args });
      assert.equal(r.status, 200, JSON.stringify(r));
      return r.card;
    },
    paint = add({ kind: 'picture', prompt: WAS }),
    words = add({ kind: 'semantic', prompt: 'Say it in one line. Keep it short.' });
  desk.change(E, board().id, (l) => {
    for (const p of l.panes) delete p.wait;
    l.cables.push({ from: words, out: 'text', to: paint, in: 'text' });
  });
  let n = 0;
  const chat = async (text, card = paint) => {
    await d.write(text, card);
    const job = await d.next(n++);
    await d.say(job, { took: true });
    return job;
  };
  return {
    ...d,
    asked,
    paint,
    words,
    board,
    chat,
    pane: (id = paint) => board().layout.panes.find((p) => p.id === id),
    prompt: (id = paint) => d.box.ai.asks(E).get(id),
    type: (text, id = paint) => d.box.ai.save(E, id, { ask: text }),
    ends: async (job, text = 'Done.') => {
      await d.say(job, { text, done: true });
      await new Promise((r) => setTimeout(r, 60));
    },
    waits: async () => (await d.api('/desk/api/talks')).boards.find((x) => !x.done),
    press: async (x) => {
      const r = await d.site.call('/desk/api/agent', { method: 'POST', body: x, headers: { origin: d.site.base } });
      return { status: r.status, ...(await r.json()) };
    },
  };
}
const dataOf = (job) =>
  JSON.parse(job.request.words.slice(job.request.words.indexOf('Data (JSON')).replace(/^.*\n/, ''));
const DUSK = { edits: [{ old: 'at dusk', new: 'at dawn' }] };

test('it gets the prompt, suggests passages of it, and what Fran writes elsewhere meanwhile stays', async (t) => {
  const d = await ready(t),
    job = await d.chat('Make it morning');
  assert.equal(dataOf(job).prompt, WAS);
  const got = await d.use(job, 'card_suggest', { edit_prompt: DUSK, why: 'You asked for morning.' });
  assert.equal(got.suggested, true, JSON.stringify(got));
  assert.equal(d.prompt(), WAS, 'nothing changes before the press');
  const x = await d.waits(),
    set = x.lines.find((l) => l.do === 'set');
  assert.deepEqual([set.card, set.before], [d.paint, WAS]);
  assert.deepEqual(set.said, [{ name: 'prompt', text: WAS.replace('dusk', 'dawn') }]);
  d.type(`${WAS} No text.`);
  assert.equal((await d.press({ do: 'apply', id: x.id, stamp: x.stamp })).status, 409, 'it reads otherwise now');
  const y = await d.waits();
  assert.equal(y.lines[0].said[0].text, `${WAS.replace('dusk', 'dawn')} No text.`);
  assert.equal((await d.press({ do: 'apply', id: y.id, stamp: y.stamp })).status, 200);
  assert.equal(d.prompt(), `${WAS.replace('dusk', 'dawn')} No text.`);
  assert.equal(d.pane().wait, true, 'a plain Apply waits for Start, as ever');
});

test('passages are refused when they aren’t there once, and for other kinds of card', async (t) => {
  const d = await ready(t),
    job = await d.chat('Change it'),
    no = async (edit_prompt, says) => {
      const r = await d.use(job, 'card_suggest', { edit_prompt, why: 'x' });
      assert.ok(r.wrong, JSON.stringify(r));
      assert.match(r.problem, says);
    };
  await no({ edits: [{ old: 'at noon', new: 'x' }] }, /isn’t in the prompt/);
  await no({ edits: [{ old: 'e', new: 'x' }] }, /more than once/);
  await no({ edits: [{ old: 'at dusk', new: 'at dusk' }] }, /says that already/);
  await no({ edits: [{ old: WAS, new: '' }] }, /leave no prompt/);
  await no({ card: d.words, edits: [], whole: 'x' }, /takes edits, or whole/);
  await no({ card: d.one, edits: DUSK.edits }, /isn’t connected|has a prompt/);
  const near = await d.use(job, 'card_suggest', {
    edit_prompt: { card: d.words, edits: [{ old: 'one line', new: 'two lines' }] },
    why: 'x',
  });
  assert.equal(near.suggested, true, JSON.stringify(near));
});

test('on a card that’s closed to agents nothing tells which passages are there', async (t) => {
  const d = await ready(t);
  d.site.desk.locks.set(E, [d.paint], true);
  for (const old of ['at dusk', 'at noon']) {
    const r = d.site.made.tool(E, 'board_set_card', {
      board: d.board().id,
      card: d.paint,
      prompt_edits: [{ old, new: 'x' }],
    });
    assert.notEqual(r.status, 200);
    assert.doesNotMatch(r.message, /isn’t in the prompt/);
  }
});

test('Apply and make lets the card run, and plain Apply before it doesn’t take that away', async (t) => {
  const d = await ready(t),
    job = await d.chat('Morning');
  const suggest = async (edits) => {
    const r = await d.use(job, 'card_suggest', { edit_prompt: { edits }, why: 'x' });
    assert.equal(r.suggested, true, JSON.stringify(r));
    return d.waits();
  };
  let x = await suggest(DUSK.edits);
  assert.equal(x.go, 'make');
  assert.equal((await d.press({ do: 'apply', id: x.id, stamp: x.stamp, go: true })).status, 200);
  assert.ok(!d.pane().wait);
  assert.match(d.prompt(), /dawn/);
  const done = (await d.api('/desk/api/talks')).boards.find((b) => b.done);
  assert.deepEqual(
    [done.lines.map((l) => l.do), done.undo],
    [['set'], true],
    'nothing says that it waits, and it can be undone',
  );
  x = await suggest([{ old: 'Soft light', new: 'Hard light' }]);
  assert.equal((await d.press({ do: 'apply', id: x.id, stamp: x.stamp })).status, 200);
  assert.equal(d.pane().wait, true);
  x = await suggest([{ old: 'Red', new: 'Blue' }]);
  assert.equal(x.go, 'make', 'it waits only for the prompt that was applied');
  // Something else of the card was changed by an agent: that needs Start on the board.
  assert.equal(
    d.site.made.tool(E, 'board_set_card', { board: d.board().id, card: d.paint, shape: 'wide' }).status,
    200,
  );
  x = await d.waits();
  assert.equal(x.go, undefined);
  assert.equal((await d.press({ do: 'apply', id: x.id, stamp: x.stamp, go: true })).status, 409);
  assert.match(d.prompt(), /Red/);
});

test('a cord from an agent further up the chain needs Start on the board, though the card waits already', async (t) => {
  const d = await ready(t),
    cable = (c) => d.site.desk.change(E, d.board().id, (l) => void l.cables.push(c)),
    job = await d.chat('Morning');
  cable({ from: d.one, out: 'go', to: d.paint, in: 'run' });
  let r = await d.use(job, 'card_suggest', { edit_prompt: DUSK, why: 'x' });
  assert.equal(r.suggested, true, JSON.stringify(r));
  let x = await d.waits();
  assert.equal((await d.press({ do: 'apply', id: x.id, stamp: x.stamp })).status, 200);
  r = await d.use(job, 'card_suggest', { edit_prompt: { edits: [{ old: 'Red', new: 'Blue' }] }, why: 'x' });
  x = await d.waits();
  assert.equal(x.go, 'make');
  const added = d.site.made.tool(E, 'board_add_card', { board: d.board().id, kind: 'button' });
  assert.equal(added.status, 200, JSON.stringify(added));
  assert.equal((await d.waits()).go, 'make', 'a card that leads nowhere changes nothing');
  cable({ from: added.card, out: 'press', to: d.one, in: 'run' });
  x = await d.waits();
  assert.equal(x.go, undefined);
  await d.press({ do: 'apply', id: x.id, stamp: x.stamp, go: true });
  assert.equal(d.pane().wait, true);
});

test('what was kept of a prompt goes once its card is deleted for good', async (t) => {
  const d = await ready(t),
    kept = () =>
      ['desk_prompt_seen', 'desk_prompt_changed'].map(
        (x) => d.box.db.prepare(`SELECT COUNT(*) AS n FROM ${x}`).get().n,
      );
  const first = await d.chat('Morning');
  await d.ends(first);
  d.type('Something else.');
  await d.ends(await d.chat('And now?'));
  const board = await d.chat('What does the picture ask?', chatOf(d.board().id));
  await d.use(board, 'card_read', { card: d.paint });
  await d.ends(board);
  assert.deepEqual(kept(), [2, 1]);
  d.box.prompts.tidy();
  assert.deepEqual(kept(), [2, 1], 'the card is there');
  const near = d.site.desk.near;
  d.site.desk.near = (e) => near(e).difference(new Set([d.paint])); // as a day after it was taken off
  d.box.prompts.tidy();
  assert.deepEqual(kept(), [0, 0]);
});

test('a suggestion with more in it than a prompt has no Apply and make', async (t) => {
  const d = await ready(t),
    job = await d.chat('Wide and morning');
  await d.use(job, 'card_read', { board: true });
  const r = await d.use(job, 'card_suggest', {
    board: [{ tool: 'board_set_card', args: { card: d.paint, prompt: 'Dawn', shape: 'wide' } }],
    why: 'x',
  });
  assert.equal(r.suggested, true, JSON.stringify(r));
  const x = await d.waits();
  assert.ok(x.stamp);
  assert.equal(x.go, undefined);
});

test('with the next message it hears what changed in the prompt, and Fran sees that it did', async (t) => {
  const d = await ready(t),
    first = await d.chat('Morning');
  await d.use(first, 'card_suggest', { edit_prompt: DUSK, why: 'x' });
  await d.ends(first);
  let x = await d.waits();
  await d.press({ do: 'apply', id: x.id, stamp: x.stamp });
  const second = await d.chat('And now?');
  assert.equal(dataOf(second).prompt_before, undefined, 'its own change is no news');
  await d.ends(second);
  const mine = d.prompt();
  d.type(`${mine} No people.`);
  const third = await d.chat('Go on'),
    data = dataOf(third);
  assert.deepEqual([data.prompt, data.prompt_before], [`${mine} No people.`, mine]);
  const { prompts, talks } = await d.api('/desk/api/talks'),
    wish = talks.find((c) => c.card === d.paint).said.findLast((m) => m.wish).wish;
  assert.deepEqual(prompts, { [wish]: { was: mine, now: `${mine} No people.` } });
  await d.ends(third);
  const fourth = await d.chat('More');
  assert.equal(dataOf(fourth).prompt_before, undefined, 'said once');
});

test('of another card it hears only that its prompt changed', async (t) => {
  const d = await ready(t),
    chat = chatOf(d.board().id),
    first = await d.chat('What does the picture ask?', chat);
  await d.use(first, 'card_read', { card: d.paint });
  await d.ends(first);
  d.type('Something else.');
  const next = await d.chat('And now?', chat);
  assert.deepEqual(dataOf(next).prompts_changed_on, [d.paint]);
  assert.doesNotMatch(next.request.words, /Something else/);
});

test('it can look at the last picture, not at one that stays on the desk, and not without end', async (t) => {
  const d = await ready(t),
    job = await d.chat('Why is it dark?'),
    look = (args = {}) => d.use(job, 'card_read', { picture: true, ...args });
  assert.deepEqual((await look()).picture, { width: 8, height: 8 });
  assert.deepEqual(d.asked, [{ card: d.paint }]);
  assert.match((await look({ card: d.words })).problem, /Only a Picture card/);
  for (let i = 0; i < 3; i++) await look();
  assert.match((await look()).problem, /as many pictures/);
  const shut = await ready(t, { shut: true }),
    other = await shut.chat('Why?');
  assert.match((await shut.use(other, 'card_read', { picture: true })).problem, /stays on the desk/);
});
