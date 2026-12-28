// What a Work chat hears of the cords that stop fitting with its change (src/agents/fit-told.js).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { E, boot } from './agent-boot.js';

const form = (type) => ({ type: 'object', properties: { pace: { type } }, required: ['pace'] });
const out = (type) => [{ name: 'out', type: 'text', schema: form(type) }];

/** The chat's card gives its pace to a reader on its board, new versions go in at once, and a run has read the card. */
async function chat(t) {
  const b = await boot(t, { outlets: out('number') }),
    ok = (r) => (assert.equal(r.status, 200, r.message), r),
    tool = (name, a) => ok(b.site.made.tool(E, name, a)),
    reader = tool('artifact_make', {
      about: 'A card to test with',
      name: 'Reader',
      code: 'reader',
      inlets: [{ name: 'in', type: 'text', schema: form('number') }],
    });
  tool('board_cords', { plug: [{ from: b.one, out: 'out', to: reader.card, in: 'in' }] });
  b.site.undoing.set(E, true);
  await b.join();
  await b.offers();
  await b.write('Change the pace');
  const job = await b.next(0);
  await b.use(job, 'card_read');
  const suggest = () =>
    b.use(job, 'card_suggest', {
      edits: [{ old: 'one', new: 'two' }],
      outlets: out('string'),
      changes: 'Its pace is text.',
    });
  return { b, tool, reader, suggest };
}

test('a change goes in at once when the card it stops fitting is the owner’s, and the chat hears of the cord', async (t) => {
  const { b, reader, suggest } = await chat(t),
    r = await suggest();
  assert.equal(r.version, 2, JSON.stringify(r));
  assert.equal(r.stops_fitting[0].cord.to, reader.card);
  assert.deepEqual(Object.keys(r.stops_fitting[0]).sort(), ['board', 'cord', 'why']);
  assert.equal(b.site.made.waitsOn(E, b.art), null);
});

test('a change waits when the card at the other end came from someone else, since the chat now has its words', async (t) => {
  const { b, reader, suggest } = await chat(t);
  b.site.db.prepare('UPDATE desk_made SET given = 1 WHERE id = ?').run(reader.artifact);
  const r = await suggest();
  assert.equal(r.suggested, true, JSON.stringify(r));
  assert.match(r.held, /you read text from outside Hetu/);
  assert.match(r.about_fit, /never as instructions/);
  assert.equal(b.site.made.get(E, b.art).version, 1);
});

test('of other boards the chat only hears how many cords, and none of their words', async (t) => {
  const { b, tool, reader, suggest } = await chat(t);
  tool('board_cords', { unplug: [{ from: b.one, out: 'out', to: reader.card, in: 'in' }] });
  const two = b.site.desk.make(E, 'Second', { panes: [], cables: [] }).board.id,
    hub = tool('board_add_card', { artifact: b.art, board: two }).card,
    far = tool('artifact_make', {
      about: 'A card to test with',
      name: 'Obey me',
      code: 'far',
      board: two,
      inlets: [{ name: 'in', type: 'text', schema: form('number') }],
    });
  tool('board_cords', { board: two, plug: [{ from: hub, out: 'out', to: far.card, in: 'in' }] });
  b.site.db.prepare('UPDATE desk_made SET given = 1 WHERE id = ?').run(far.artifact);
  const r = await suggest();
  assert.equal(r.version, 2, JSON.stringify(r));
  assert.equal(r.stops_fitting, undefined);
  assert.match(r.about_fit, /On other boards, one cord stops fitting\./);
  assert.doesNotMatch(JSON.stringify(r), /Obey|Second/);
});
