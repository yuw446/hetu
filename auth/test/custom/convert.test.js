import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { makeDesk } from '../../src/boards/desk.js';
import { makeMade, framePage } from '../../src/custom/made.js';
import { makeConvert } from '../../desk/custom/made-convert.js';

const E = 'fran@example.com';
const saves = (type, more = '', kind = 'plan') =>
  `<p>1</p><script type="hetu/saves">${JSON.stringify({
    kind,
    schema: { type: 'object', properties: { stack: { type } }, required: ['stack'] },
  })}</script><script>${more}</script>`;
const TEXT = saves('string'),
  LIST = saves('array'),
  CONVERTS = saves('array', 'hetu.convert((x) => ({ stack: [x.stack] }))');

function boot() {
  const db = new DatabaseSync(':memory:'),
    desk = makeDesk({ db }),
    made = makeMade({ db, desk }),
    a = made.tool(E, 'artifact_make', { name: 'Pad', code: TEXT, outlets: [{ name: 'words', type: 'text' }] });
  assert.equal(a.status, 200, a.message);
  const version = () => made.get(E, a.artifact).version;
  return {
    made,
    a,
    version,
    save(state, card = a.card, by = 'you') {
      const r = made.keep(E, card, {
        state: JSON.stringify(state),
        by,
        version: version(),
        turn: made.turnOf(E, card),
      });
      assert.equal(r.status, 200, r.error);
    },
    update: (args) => made.tool(E, 'artifact_update', { artifact: a.artifact, from_version: version(), ...args }),
  };
}

test('new code whose schema doesn’t fit what a card saved needs a way to convert it', () => {
  const b = boot();
  assert.equal(b.update({ code: LIST }).status, 200, 'nothing is saved yet');
  assert.equal(b.update({ code: TEXT }).status, 200);
  b.save({ stack: 'mine', secret: 1 });
  const no = b.update({ code: LIST });
  assert.equal(no.status, 400);
  assert.match(no.message, /“stack” is text there, not list/);
  assert.doesNotMatch(no.message, /mine|secret/, 'only names that the new code states');
  assert.equal(b.version(), 3, 'nothing was saved');
  assert.equal(b.update({ code: '<p>no schema</p>' }).status, 200, 'code that states nothing is as before');
  assert.equal(b.update({ code: CONVERTS }).status, 200);
  b.save({ stack: ['mine'] });
  assert.equal(b.update({ restore_version: 1 }).status, 200, 'going back isn’t refused');
  const { fit, stated } = b.made.changedOf(E, b.a.card);
  assert.deepEqual([stated, fit.kinds], [true, [{ name: 'stack', was: ['text'], now: ['list'] }]], 'for its error');
  assert.match(
    b.update({ code: '<script type="hetu/saves">{</script>' }).message,
    /isn’t JSON/,
    'a schema that can’t be read is said at once',
  );
});

test('an older save is compared with what the code states, and says what its own code would do', () => {
  const b = boot(),
    other = b.made.tool(E, 'board_add_card', { artifact: b.a.artifact }).card;
  b.save({ stack: 'old' });
  assert.equal(b.made.kindSaved(E, b.a.card), 'plan');
  assert.equal(b.update({ code: CONVERTS }).status, 200);
  b.save({ stack: ['new'] });
  b.save({ stack: ['newer'] }, other);
  const { saves: all } = b.made.savesOf(E, b.a.card),
    old = b.made.saveOf(E, b.a.card, all.find((s) => s.code === 1).n);
  assert.equal(old.kind, 'plan');
  assert.deepEqual(old.fit.kinds, [{ name: 'stack', was: ['list'], now: ['text'] }]);
  assert.equal(old.fit.converts, true);
  assert.deepEqual(old.with_code, { others: 1, cut: [], strained: [] });
});

test('data of the same shape that was saved as another kind doesn’t fit', () => {
  const b = boot();
  b.save({ stack: 'old' });
  assert.match(b.update({ code: saves('string', '', 'plan cm') }).message, /saved as another kind/);
  assert.equal(b.update({ code: saves('string', 'hetu.convert((x) => x)', 'plan cm') }).status, 200);
  assert.equal(b.made.kindSaved(E, b.a.card), 'plan', 'until the card saves again');
  b.save({ stack: 'new' });
  assert.equal(b.made.kindSaved(E, b.a.card), 'plan cm');
});

test('going back to an older version says which cords come out', () => {
  const b = boot();
  b.save({ stack: 'old' });
  const r = b.update({ code: CONVERTS, inlets: [{ name: 'layers', type: 'text', label: 'Layers' }] });
  assert.equal(r.status, 200, r.message);
  const from = b.made.tool(E, 'artifact_make', {
    name: 'Stroke',
    code: '<p>2</p>',
    outlets: [{ name: 'out', type: 'text' }],
  });
  const c = b.made.tool(E, 'board_cords', {
    plug: [{ from: from.card, out: 'out', to: b.a.card, in: 'layers' }],
  });
  assert.equal(c.status, 200, c.message);
  b.save({ stack: ['new'] });
  const { saves: all } = b.made.savesOf(E, b.a.card);
  assert.deepEqual(b.made.saveOf(E, b.a.card, all.find((s) => s.code === 1).n).with_code.cut, ['Layers']);
});

test('going back to an older version names the cords that stay in but stop fitting', () => {
  const b = boot(),
    of = (type) => ({ type: 'object', properties: { walls: { type } }, required: ['walls'] }),
    inlet = (type) => [{ name: 'plan', type: 'text', label: 'Plan', schema: of(type) }];
  assert.equal(b.update({ code: TEXT, inlets: inlet('string') }).status, 200);
  b.save({ stack: 'old' });
  const r = b.update({ code: CONVERTS, inlets: inlet('array') });
  assert.equal(r.status, 200, r.message);
  const from = b.made.tool(E, 'artifact_make', {
    name: 'Survey',
    code: '<p>2</p>',
    outlets: [
      { name: 'out', type: 'text', schema: of('array') },
      { name: 'plain', type: 'text' },
    ],
  });
  assert.equal(from.status, 200, from.message);
  const old = () => {
    const { saves: all } = b.made.savesOf(E, b.a.card);
    return b.made.saveOf(E, b.a.card, all.find((s) => s.code === 2).n).with_code;
  };
  const plug = (out, how = 'plug') =>
    assert.equal(
      b.made.tool(E, 'board_cords', { [how]: [{ from: from.card, out, to: b.a.card, in: 'plan' }] }).status,
      200,
    );
  b.save({ stack: ['new'] });
  plug('plain');
  assert.deepEqual(old().strained, [], 'an outlet that states nothing can’t be judged');
  plug('plain', 'unplug');
  plug('out');
  assert.deepEqual(old().cut, []);
  assert.equal(old().strained.length, 1);
  assert.equal(old().strained[0].at, 'Plan');
  assert.match(old().strained[0].why, /the form Pad takes there: “walls” is list there, not text\.$/);
});

test('only the page of a card that states what it saves has the converter, and lines keep their numbers', () => {
  const lines = (html) => html.split('<p>1</p>')[0].split('\n').length;
  assert.ok(framePage(LIST).includes('const SAVED = {"code"'));
  assert.ok(framePage('<p>1</p>').includes('const SAVED = null;'));
  assert.equal(lines(framePage(LIST)), lines(framePage('<p>1</p>')));
});

test('older data is converted once, and stays as it is when that goes wrong', async () => {
  globalThis.document ||= { readyState: 'complete' };
  const run = async (fn, was, kind) => {
    const told = [],
      saved = [],
      c = makeConvert({
        says: { kind: 'plan', schema: { type: 'object', properties: { a: { type: 'number' } }, required: ['a'] } },
        save: (x) => saved.push(x),
        say: (e) => told.push(e.message),
        problem: (x) => told.push(x),
      });
    if (fn) c.take(fn);
    return { now: await c.start(was, kind), saved, told };
  };
  const never = () => assert.fail('it fits');
  assert.deepEqual(await run(never, { a: 1 }), { now: { a: 1 }, saved: [], told: [] });
  assert.deepEqual(await run(never, null), { now: null, saved: [], told: [] });
  const good = await run((x) => ({ a: Number(x.a) }), { a: '2' });
  assert.deepEqual(good, { now: { a: 2 }, saved: [{ a: 2 }], told: [] });
  assert.deepEqual((await run((x) => ({ a: x.a * 100 }), { a: 1 }, 'plan m')).saved, [{ a: 100 }]);
  for (const [fn, says] of [
    [null, /has no hetu\.convert/],
    [
      () => {
        throw new Error('oh');
      },
      /^oh$/,
    ],
    [() => null, /gave nothing/],
    [() => ({ a: 'x' }), /doesn’t fit either/],
    [
      (x) => {
        delete x.a;
        return x;
      },
      /doesn’t fit either/,
    ],
  ]) {
    const r = await run(fn, { a: '2' });
    assert.deepEqual([r.now, r.saved], [{ a: '2' }, []]);
    assert.match(r.told[0], says);
  }
});
