import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { makeDesk } from '../../src/boards/desk.js';
import { makeMade } from '../../src/custom/made.js';

const E = 'fran@example.com';
const of = (props) => ({
  type: 'object',
  properties: Object.fromEntries(Object.entries(props).map(([k, type]) => [k, { type }])),
  required: Object.keys(props),
});
const text = (name, more = {}) => ({ name, type: 'text', label: name, ...more });

/** A hub whose state goes to a reader that needs `pace`, a number. */
function boot() {
  const db = new DatabaseSync(':memory:'),
    desk = makeDesk({ db }),
    made = makeMade({ db, desk }),
    tool = (name, a) => made.tool(E, name, a),
    ok = (r) => (assert.equal(r.status, 200, r.message), r),
    STATE = text('state', { kind: 'bar status', schema: of({ pace: 'number', width: 'number' }) }),
    hub = ok(tool('artifact_make', { name: 'Hub', code: '<p>1</p>', outlets: [STATE, text('words')] })),
    reader = ok(
      tool('artifact_make', {
        name: 'Waves',
        code: '<p>2</p>',
        inlets: [text('state', { kind: 'bar status', schema: of({ pace: 'number' }) }), text('any')],
      }),
    ),
    plug = (out, into, how = 'plug') =>
      ok(tool('board_cords', { [how]: [{ from: hub.card, out, to: reader.card, in: into }] }));
  plug('state', 'state');
  const version = (id = hub.artifact) => made.get(E, id).version,
    update = (a, id = hub.artifact) => tool('artifact_update', { artifact: id, from_version: version(id), ...a });
  return { db, desk, made, tool, ok, hub, reader, plug, version, update, STATE };
}
const renamed = [text('state', { kind: 'bar status', schema: of({ speed: 'number', width: 'number' }) })];

test('a new version that makes a cord stop fitting is refused, and names the cord', () => {
  const b = boot(),
    no = b.update({ outlets: renamed });
  assert.equal(no.status, 400);
  assert.match(no.message, /^Nothing was saved: with this version, a cord stops fitting\./);
  assert.ok(no.message.includes(`${b.hub.card} state → ${b.reader.card} state`), no.message);
  assert.match(no.message, /the form Waves takes there: .*“pace”/);
  assert.match(no.message, /anyway: true/);
  assert.equal(b.version(), 1);
});

test('with anyway it goes in, and the answer lists the cord, which stays plugged in', () => {
  const b = boot(),
    r = b.ok(b.update({ outlets: renamed, anyway: true }));
  assert.equal(b.version(), 2);
  assert.equal(r.stops_fitting.length, 1);
  assert.deepEqual(r.stops_fitting[0].cord, { from: b.hub.card, out: 'state', to: b.reader.card, in: 'state' });
  assert.match(r.about_fit, /stay plugged in/);
  assert.equal(r.unplugged, undefined);
  // It doesn't fit now either, so the next version changes nothing about it.
  const next = b.ok(b.update({ code: '<p>3</p>' }));
  assert.equal(next.stops_fitting, undefined);
});

test('what still fits, and a change of the code alone, go in with no word of it', () => {
  const b = boot();
  assert.equal(b.ok(b.update({ code: '<p>3</p>' })).stops_fitting, undefined);
  const more = text('state', { kind: 'bar status', schema: of({ pace: 'number', extra: 'string' }) });
  assert.equal(b.ok(b.update({ outlets: [more] })).stops_fitting, undefined, 'a name the reader never stated');
  assert.equal(b.ok(b.update({ name: 'Other' })).stops_fitting, undefined);
});

test('an outlet that no longer states its form is named when the next card needs one', () => {
  const b = boot();
  b.plug('words', 'any');
  const no = b.update({ outlets: [text('state', { kind: 'bar status' }), text('words')] });
  assert.equal(no.status, 400);
  assert.match(no.message, /a cord stops fitting.*no longer states its form in schema, and Waves needs/);
});

test('another kind of text is named too', () => {
  const b = boot(),
    no = b.update({ outlets: [{ ...b.STATE, kind: 'light layout' }] });
  assert.match(no.message, /brings “light layout”, and Waves takes “bar status” there/);
});

test('the card that takes something in is held to it as well', () => {
  const b = boot(),
    inlets = [text('state', { kind: 'bar status', schema: of({ rings: 'array' }) })],
    no = b.update({ inlets }, b.reader.artifact);
  assert.equal(no.status, 400);
  assert.match(no.message, /“rings”/);
  assert.equal(b.version(b.reader.artifact), 1);
});

test('every board with the card counts, and a card marked as private is left out', () => {
  const b = boot();
  b.plug('state', 'state', 'unplug');
  const two = b.desk.make(E, 'Second', { panes: [], cables: [] }).board.id,
    hub = b.ok(b.tool('board_add_card', { artifact: b.hub.artifact, board: two })).card,
    other = b.ok(
      b.tool('artifact_make', {
        name: 'Secret reader',
        code: '<p>4</p>',
        board: two,
        inlets: [text('in', { schema: of({ width: 'string' }) })],
      }),
    ).card;
  b.ok(b.update({ outlets: [text('state', { schema: of({ width: 'string' }) })] }));
  b.ok(b.tool('board_cords', { board: two, plug: [{ from: hub, out: 'state', to: other, in: 'in' }] }));
  const outlets = [text('state', { schema: of({ width: 'number' }) })],
    no = b.update({ outlets });
  assert.match(no.message, /On “Second”, .*Secret reader/);
  b.desk.locks.set(E, [other], 'private');
  const r = b.update({ outlets });
  assert.doesNotMatch(JSON.stringify(r), /Secret|“width”/, 'an agent hears nothing of it');
});

test('going back to an older version isn’t refused, and says it', () => {
  const b = boot();
  b.plug('state', 'state', 'unplug');
  b.ok(b.update({ outlets: renamed }));
  b.ok(b.update({ outlets: [b.STATE] }));
  b.plug('state', 'state');
  const r = b.ok(b.update({ restore_version: 2 }));
  assert.equal(r.stops_fitting.length, 1);
});

test('a change that waits for a press isn’t refused, and says it', async () => {
  const b = boot(),
    r = b.ok(b.update({ outlets: renamed, only_suggest: true }));
  assert.equal(r.suggested, true);
  assert.equal(r.stops_fitting.length, 1);
  assert.equal(b.version(), 1);
});
