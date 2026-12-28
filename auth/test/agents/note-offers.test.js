// Changes to a note's text that Claude Code suggests in a Work chat (src/agents/note-offers.js), with the notes' own store behind them.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { boot, E } from './agent-boot.js';
import { chatOf } from '../../src/agents/board-chat.js';
import { splitNote, joinNote } from '../../../pieces/src/store.js';
import { makePieces } from '../pieces.js';

const BODY = 'Pick some.\n\n- [ ] Milk\n- [ ] Eggs';
/** A desk with a note card on the board of the other two, joined to neither. */
async function ready(t, how = {}) {
  const pieces = makePieces(),
    { store } = pieces,
    { id: note } = store.createNote(E, { text: joinNote('Shopping', BODY), by: 'Fran' }),
    d = await boot(t, { ...how, editNote: pieces.call });
  await d.join();
  await d.offers();
  const board = () => d.site.desk.list(E).find((b) => b.layout.panes.some((p) => p.id === d.one)),
    added = d.site.made.tool(E, 'board_add_card', { board: board().id, kind: 'note', note });
  assert.equal(added.status, 200, JSON.stringify(added));
  return {
    ...d,
    pieces,
    store,
    note,
    board,
    at: added.card,
    own: chatOf(board().id),
    body: () => splitNote(store.get(E, note).content).body.trimEnd(),
    write_: (body) => store.saveNote(E, note, { text: joinNote('Shopping', body), by: 'Fran' }),
    edits: async () => (await d.api('/desk/api/talks')).edits,
    press: async (what, x) => {
      const r = await d.site.call('/desk/api/agent', {
        method: 'POST',
        body: { do: what, ...x },
        headers: { origin: d.site.base },
      });
      return { status: r.status, ...(await r.json()) };
    },
  };
}
const EGGS = { edits: [{ old: 'Eggs', new: 'Six eggs' }] };
async function asked(d, card = d.at, words = 'Make it six eggs', n = 0) {
  await d.write(words, card);
  const job = await d.next(n);
  await d.say(job, { took: true });
  return job;
}
const dataOf = (job) =>
  JSON.parse(job.request.words.slice(job.request.words.indexOf('Data (JSON')).replace(/^.*\n/, ''));

test('in a note’s own chat a change waits for Apply, is saved as Claude’s, and Undo takes it back', async (t) => {
  const d = await ready(t),
    job = await asked(d);
  const got = await d.use(job, 'card_suggest', { edit_note: EGGS, why: 'You asked for six.' });
  assert.deepEqual([got.suggested, got.changes], [true, 1], JSON.stringify(got));
  assert.equal(d.body(), BODY, 'nothing changes before the press');
  const [x] = await d.edits();
  assert.deepEqual(
    [x.card, x.at, x.note, x.name, x.why, x.parts],
    [
      d.at,
      d.at,
      d.note,
      'Shopping',
      'You asked for six.',
      [{ do: 'change', was: '- [ ] Eggs', now: '- [ ] Six eggs' }],
    ],
  );
  d.write_(`${BODY}\n\nAsk Mum.`); // Fran goes on writing elsewhere in it
  assert.equal((await d.press('apply', { id: x.id, stamp: 'another' })).status, 409);
  assert.equal((await d.press('apply', { id: x.id, stamp: x.stamp })).status, 200);
  assert.equal(d.body(), `${BODY.replace('Eggs', 'Six eggs')}\n\nAsk Mum.`);
  assert.equal(d.store.history(E, d.note).versions[0].by, 'Claude');
  assert.deepEqual(d.wrote, [d.note]);
  const [done] = await d.edits();
  assert.deepEqual([done.done, done.undo, done.stamp], [true, true, undefined]);
  assert.equal((await d.press('apply', { id: x.id, stamp: x.stamp })).status, 409, 'a press counts once');
  assert.equal((await d.press('undo', { id: x.id })).status, 200);
  assert.equal(d.body(), `${BODY}\n\nAsk Mum.`);
  assert.deepEqual(await d.edits(), []);
  for (const does of ['note-suggested', 'note-applied', 'note-undone'])
    assert.ok(
      d.trail.some((e) => e.do === does),
      does,
    );
  assert.ok(!JSON.stringify(d.trail).includes('eggs'), 'the trail has no words of it');
});

test('one that was applied can be put away, and is over then', async (t) => {
  const d = await ready(t),
    job = await asked(d);
  await d.use(job, 'card_suggest', { edit_note: EGGS });
  const [x] = await d.edits();
  assert.equal((await d.press('away', { id: x.id })).status, 409, 'not while it waits');
  await d.press('apply', { id: x.id, stamp: x.stamp });
  assert.equal((await d.press('away', { id: x.id })).status, 200);
  assert.deepEqual(await d.edits(), []);
  assert.equal((await d.press('undo', { id: x.id })).status, 409);
  assert.match(d.body(), /Six eggs/);
});

test('what can’t be seen is spelled out before the yes, and saved as it was asked for', async (t) => {
  const d = await ready(t),
    job = await asked(d),
    text = 'Pay\u202e Bob\u200b \u{e0041}👩‍🍳 ❤️\n\tnow';
  await d.use(job, 'card_suggest', { edit_note: { edits: [{ add: text, at: 'end' }] } });
  const [x] = await d.edits();
  assert.equal(x.parts[0].now, 'Pay[U+202E] Bob[U+200B] [U+E0041]👩‍🍳 ❤️\n\tnow');
  assert.equal((await d.press('apply', { id: x.id, stamp: x.stamp })).status, 200);
  assert.ok(d.body().endsWith(text));
});
test('what would come out different by now is read anew, or can’t be made any more', async (t) => {
  const d = await ready(t),
    job = await asked(d);
  await d.use(job, 'card_suggest', { edit_note: EGGS });
  const [x] = await d.edits();
  d.write_(BODY.replace('Eggs', 'Eggs from the farm'));
  const no = await d.press('apply', { id: x.id, stamp: x.stamp });
  assert.deepEqual([no.status, /changed since/.test(no.error)], [409, true]);
  const [y] = await d.edits();
  assert.equal(y.parts[0].now, '- [ ] Six eggs from the farm');
  assert.notEqual(y.stamp, x.stamp);
  d.write_('Nothing.');
  const broke = await d.press('apply', { id: y.id, stamp: y.stamp });
  assert.deepEqual([broke.status, broke.broken], [200, true], 'it isn’t made, and its box says why');
  const [z] = await d.edits();
  assert.equal(z.stamp, undefined);
  assert.equal(d.body(), 'Nothing.');
  assert.equal((await d.press('cancel', { id: z.id })).status, 200);
  assert.deepEqual(await d.edits(), []);
});

test('Undo isn’t for a note that changed since', async (t) => {
  const d = await ready(t),
    job = await asked(d);
  await d.use(job, 'card_suggest', { edit_note: EGGS });
  const [x] = await d.edits();
  await d.press('apply', { id: x.id, stamp: x.stamp });
  d.write_('Mine.');
  assert.equal((await d.press('undo', { id: x.id })).status, 409);
  assert.equal(d.body(), 'Mine.');
  assert.equal((await d.edits())[0].undo, false);
});

test('in the board’s chat it changes any note there, and not from a card that isn’t joined to it', async (t) => {
  const d = await ready(t);
  d.box.agent.offers.allow(E, true); // changes to the board are let through, and this one waits all the same
  const job = await asked(d, d.own);
  const got = await d.use(job, 'card_suggest', { edit_note: { card: d.at, title: 'Food', ...EGGS } });
  assert.ok(got.suggested, JSON.stringify(got));
  const [x] = await d.edits();
  assert.deepEqual([x.card, x.at, x.parts.length, x.stamp.length], [d.own, d.at, 2, 16]);
  assert.equal(d.body(), BODY);
  assert.match((await d.use(job, 'card_suggest', { edit_note: { card: d.one, ...EGGS } })).problem, /holds no note/);
  await d.say(job, { text: 'There.', new: true }, { done: true, tokens: { in: 1, out: 1 } });
  const two = await asked(d, d.one, 'And the note?', 1);
  assert.match((await d.use(two, 'card_suggest', { edit_note: { card: d.at, ...EGGS } })).problem, /isn’t connected/);
});

test('the next run hears what came of it', async (t) => {
  const d = await ready(t),
    job = await asked(d);
  await d.use(job, 'card_suggest', { edit_note: EGGS });
  const [x] = await d.edits();
  await d.press('cancel', { id: x.id });
  await d.say(job, { text: 'There.', new: true }, { done: true, tokens: { in: 1, out: 1 } });
  const [was] = dataOf(await asked(d, d.at, 'Hm', 1)).suggested_for_notes;
  assert.equal(was.card, d.at);
  assert.match(was.now, /cancelled/);
});

test('edits that don’t fit are refused in words, and so are other things beside them', async (t) => {
  const d = await ready(t),
    job = await asked(d),
    no = async (a) => (await d.use(job, 'card_suggest', a)).problem;
  assert.match(await no({ edit_note: { edits: [{ old: 'Tea', new: 'x' }] } }), /isn’t in the note/);
  assert.match(await no({ edit_note: { edits: [{ tick: 'Eggs', on: false }] } }), /says that already/);
  assert.match(await no({ edit_note: {} }), /Say what to change/);
  assert.match(await no({ edit_note: EGGS, code: 'x' }), /pass only edit_note/);
  d.pieces.away = true;
  assert.match(await no({ edit_note: EGGS }), /can’t be reached/);
  assert.deepEqual(await d.edits(), []);
});

test('a locked note is read and not changed, and one that waits goes when the note is locked or closed', async (t) => {
  for (const kind of ['locked', 'private']) {
    const d = await ready(t),
      job = await asked(d, d.own);
    assert.ok((await d.use(job, 'card_suggest', { edit_note: { card: d.at, ...EGGS } })).suggested);
    const [x] = await d.edits();
    d.site.desk.locks.set(E, [d.at], kind);
    assert.equal((await d.press('apply', { id: x.id, stamp: x.stamp })).status, 409);
    assert.deepEqual(await d.edits(), []);
    assert.equal(d.body(), BODY);
    const again = await d.use(job, 'card_suggest', { edit_note: { card: d.at, ...EGGS } });
    if (kind === 'locked') assert.match(again.problem, /locked/);
    else assert.ok(!again?.suggested, 'its run is over');
    assert.deepEqual(await d.edits(), []);
  }
});

test('Stop everything and a computer that’s taken off let it go', async (t) => {
  const d = await ready(t),
    job = await asked(d);
  await d.use(job, 'card_suggest', { edit_note: EGGS });
  d.box.agent.offers.drop(E);
  assert.deepEqual(await d.edits(), []);
  await d.use(job, 'card_suggest', { edit_note: EGGS });
  assert.equal((await d.edits()).length, 1);
  d.box.c.remove(E, d.computer);
  assert.deepEqual(await d.edits(), []);
});

test('where a board lets no agent write in its notes, none is suggested and none goes on waiting, and Undo stays', async (t) => {
  const d = await ready(t),
    is = { notes: 'yes' },
    job = await asked(d),
    suggest = () => d.use(job, 'card_suggest', { edit_note: EGGS, why: '' });
  d.rule(is);
  assert.equal((await suggest()).suggested, true);
  const [x] = await d.edits();
  is.notes = 'no';
  assert.deepEqual(await d.edits(), []);
  assert.notEqual((await d.press('apply', { id: x.id, stamp: x.stamp })).status, 200);
  assert.match((await suggest()).problem, /doesn’t let agents write in the notes/);
  assert.equal(d.body(), BODY);
  is.notes = 'yes';
  await suggest();
  const [y] = await d.edits();
  assert.equal((await d.press('apply', { id: y.id, stamp: y.stamp })).status, 200);
  is.notes = 'no';
  assert.equal((await d.edits())[0].undo, true);
  assert.equal((await d.press('undo', { id: y.id })).status, 200);
  assert.equal(d.body(), BODY);
});
