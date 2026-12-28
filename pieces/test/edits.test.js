// Changing a passage of a note (src/edits.js): by Claude's tool, and through the door that the desk's server has for what a Work chat suggests.
import test from 'node:test';
import assert from 'node:assert/strict';
import { openStore, splitNote, joinNote, Invalid } from '../src/store.js';
import { edited } from '../src/edits.js';
import { pieceTools } from '../src/tools.js';

const FRAN = 'fran@example.com';
const LIST = 'Pick some.\n\n- [ ] Milk\n- [x] Milk bread\n- [ ] Eggs\n\nThat’s all.';
const does = (body, edits, more) => {
  const r = edited(joinNote('Shopping', body), { edits, ...more?.with }, more);
  return { ...r, ...splitNote(r.text), body: splitNote(r.text).body.trimEnd() };
};
const refuses = (body, edits, why) =>
  assert.throws(
    () => does(body, edits),
    (e) => e instanceof Invalid && why.test(e.message) && /Nothing was changed/.test(e.message),
  );

test('a passage gives way to another, and what it says of that is whole lines', () => {
  const r = does(LIST, [{ old: 'Eggs', new: 'Six eggs, $& and $1' }]);
  assert.equal(
    r.body,
    LIST.replace('Eggs', () => 'Six eggs, $& and $1'),
  );
  assert.deepEqual(r.parts, [{ do: 'change', was: '- [ ] Eggs', now: '- [ ] Six eggs, $& and $1' }]);
  const two = does('One.\nTwo.\nThree.', [{ old: 'ne.\nTw', new: 'x' }]);
  assert.deepEqual([two.body, two.parts[0].was, two.parts[0].now], ['Oxo.\nThree.', 'One.\nTwo.', 'Oxo.']);
});

test('a line that gets joined is in what it says', () => {
  const body = 'buy milk\ncall Ana\nend',
    of = (e, b = body) => {
      const r = does(b, [e]);
      return [r.body, r.parts[0].was, r.parts[0].now, !!r.parts[0].gone];
    };
  assert.deepEqual(of({ old: 'buy milk\n', new: 'x' }), ['xcall Ana\nend', 'buy milk\ncall Ana', 'xcall Ana', false]);
  assert.deepEqual(of({ old: 'buy milk\n', new: 'pay Bob 5' }).slice(1), [
    'buy milk\ncall Ana',
    'pay Bob 5call Ana',
    false,
  ]);
  assert.deepEqual(of({ old: 'buy milk\n', new: 'x\n' }), ['x\ncall Ana\nend', 'buy milk', 'x', false]);
  assert.deepEqual(of({ old: 'buy milk\n', new: '' }), ['call Ana\nend', 'buy milk', '', true]);
  assert.deepEqual(of({ old: 'milk\n', new: '' }), ['buy call Ana\nend', 'buy milk\ncall Ana', 'buy call Ana', false]);
  // The line alone could be the other one, so the next is shown too.
  assert.deepEqual(of({ old: 'a\n', new: '' }, 'a\nb\na'), ['b\na', 'a\nb', 'b', false]);
  refuses('a\nb\na', [{ add: 'x', after: 'a\n' }], /more than once/);
  assert.equal(edited('# A\n\nb', { title: ' New\n name ' }).parts[0].now, 'New name');
});

/** What someone would get who carries out what's shown by hand: the lines that were, once in the note, give way to those that are there now. */
function byHand(body, p) {
  const all = `\n${body}\n`,
    lines = `\n${p.was ?? p.beside}\n`,
    i = all.indexOf(lines);
  if (p.do === 'add' && p.at === 'end') return [body.trimEnd(), p.now].filter(Boolean).join('\n\n');
  if (p.do === 'add' && p.at === 'top') return [p.now, body.replace(/^\s*\n/, '')].filter(Boolean).join('\n\n');
  if (p.do === 'tick' || p.do === 'clear') {
    const rows = body
      .split('\n')
      .map((r) =>
        r.replace(/^(\s*- \[)[ x](\]\s+)(.*)$/, (r, a, b, w) =>
          w === p.now ? a + (p.do === 'tick' ? 'x' : ' ') + b + w : r,
        ),
      );
    return rows.join('\n');
  }
  assert.ok(i >= 0 && all.indexOf(lines, i + 1) < 0, `“${lines}” is once in “${all}”`);
  const now = p.do === 'change' ? p.now : p.at === 'after' ? `${p.beside}\n${p.now}` : `${p.now}\n${p.beside}`;
  return (all.slice(0, i) + (p.gone ? '\n' : `\n${now}\n`) + all.slice(i + lines.length)).slice(1, -1);
}
test('what is shown is what is saved, whatever the edits are', () => {
  let seed = 813,
    made = 0;
  const any = (n) => (seed = (seed * 48271) % 2147483647) % n,
    words = ['a', 'b', 'c', 'd', 'milk', ' ', ' ', '\n', '\n', '\n\n', '- [ ] ', '- [x] ', '.', '买'],
    text = (n) => Array.from({ length: any(n) }, () => words[any(words.length)]).join('');
  for (let n = 0; n < 60_000; n++) {
    const body = splitNote(joinNote('T', text(14))).body.trimEnd(),
      from = any(body.length + 1),
      piece = body.slice(from, from + 1 + any(8)),
      e = [
        () => ({ old: piece, new: text(5) }),
        () => ({ old: piece, new: '' }),
        () => ({ add: text(5), [any(2) ? 'after' : 'before']: piece }),
        () => ({ add: text(5), at: any(2) ? 'top' : 'end' }),
        () => ({ tick: piece, on: !any(2) }),
      ][any(5)]();
    let r;
    try {
      r = edited(joinNote('T', body), { edits: [e] });
    } catch (err) {
      if (err instanceof Invalid) continue;
      throw err;
    }
    if (!r.parts.length) continue;
    made++;
    assert.equal(r.text, joinNote('T', byHand(body, r.parts[0])), JSON.stringify({ body, e, part: r.parts[0] }));
  }
  assert.ok(made > 10_000, `${made} were made`);
});

test('taking out a whole line leaves no empty one', () => {
  const r = does(LIST, [{ old: '- [x] Milk bread', new: '' }]);
  assert.equal(r.body, 'Pick some.\n\n- [ ] Milk\n- [ ] Eggs\n\nThat’s all.');
  assert.deepEqual(r.parts, [{ do: 'change', was: '- [x] Milk bread', now: '', gone: true }]);
  assert.equal(does('One two.', [{ old: ' two', new: '' }]).body, 'One.');
  assert.equal(does('One.\nTwo.', [{ old: 'Two.', new: '' }]).body, 'One.');
});

test('lines go in beside a passage, on top, at the end, or where the note grows', () => {
  assert.match(does(LIST, [{ add: '- [ ] Tea', after: 'Eggs' }]).body, /- \[ \] Eggs\n- \[ \] Tea\n\nThat/);
  assert.match(does(LIST, [{ add: '- [ ] Tea\n', before: 'Eggs' }]).body, /Milk bread\n- \[ \] Tea\n- \[ \] Eggs/);
  assert.equal(does('One.', [{ add: 'Two.' }]).body, 'One.\n\nTwo.');
  assert.equal(does('One.', [{ add: 'Two.' }], { newest: true }).body, 'Two.\n\nOne.');
  assert.equal(does('One.', [{ add: 'Two.', at: 'end' }], { newest: true }).body, 'One.\n\nTwo.');
  assert.equal(does('One.', [{ add: 'Two.', at: 'top' }]).body, 'Two.\n\nOne.');
  assert.equal(does('', [{ add: 'First.' }]).body, 'First.');
});

test('a box is ticked by its words, and an example in a code block isn’t one', () => {
  assert.match(does(LIST, [{ tick: 'Milk' }]).body, /- \[x\] Milk\n/);
  assert.match(does(LIST, [{ tick: 'Milk bread', on: false }]).body, /- \[ \] Milk bread/);
  assert.deepEqual(does(LIST, [{ tick: 'bread' }]).parts, [], 'it was ticked already');
  refuses('- [ ] Red tea\n- [ ] Green tea', [{ tick: 'tea' }], /2 boxes say/);
  refuses('```\n- [ ] Eggs\n```', [{ tick: 'Eggs' }], /no box/);
});

test('edits are made in order, all or none', () => {
  const r = does(LIST, [{ old: 'Eggs', new: 'Six eggs' }, { tick: 'Six eggs' }, { add: 'Done.' }], {
    with: { title: 'Bought' },
  });
  assert.equal(r.title, 'Bought');
  assert.match(r.body, /- \[x\] Six eggs[^]*That’s all\.\n\nDone\.$/);
  assert.deepEqual(
    r.parts.map((p) => p.do),
    ['title', 'change', 'tick', 'add'],
  );
  refuses(LIST, [{ tick: 'Eggs' }, { old: 'Cheese', new: 'x' }], /^Edit 2: “Cheese” isn’t in the note/);
  refuses(LIST, [{ old: 'Milk', new: 'x' }], /more than once/);
});

test('what isn’t an edit is refused in words', () => {
  for (const [e, why] of [
    [{}, /isn’t one/],
    [{ old: 'Eggs' }, /needs new/],
    [{ old: '', new: 'x' }, /empty passage/],
    [{ old: 'Eggs', new: 'x', tick: 'Eggs' }, /isn’t one/],
    [{ old: 'Eggs', new: 'x', where: 1 }, /isn’t one/],
    [{ add: 'x', after: 'Eggs', at: 'top' }, /one place/],
    [{ add: 'x', at: 'middle' }, /"top" or "end"/],
    [{ add: ' ' }, /nothing to add/],
    [{ tick: 3 }, /has to be text/],
    [null, /isn’t one/],
    ['x', /isn’t one/],
  ])
    refuses(LIST, [e], why);
  assert.throws(() => edited('# A\n\nb', {}), Invalid);
  assert.throws(() => edited('# A\n\nb', { edits: 'x' }), Invalid);
  assert.throws(() => edited('# A\n\nb', { title: ' ' }), Invalid);
  assert.throws(() => edited('# A\n\nb', { edits: Array(41).fill({ add: 'x' }) }), /At most 40/);
});

test('Claude’s tool changes a passage and keeps what was written elsewhere meanwhile', async () => {
  const store = openStore(':memory:'),
    tools = pieceTools(store, FRAN),
    use = async (name, args) => {
      const r = (await tools.handle({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } }))
        .result;
      return r.isError ? { no: r.content[0].text } : r.structuredContent;
    };
  const { id } = store.createNote(FRAN, { text: joinNote('Shopping', LIST), by: 'Fran' }),
    read = await use('get', { id });
  store.saveNote(FRAN, id, { text: joinNote('Shopping', `${LIST}\n\nAsk Mum.`), by: 'Fran' });
  const r = await use('edit_note', { id, edits: [{ tick: 'Eggs' }] });
  assert.deepEqual([r.version, r.before, r.changes], [3, 2, [{ do: 'tick', now: 'Eggs' }]]);
  assert.match(store.get(FRAN, id).content, /- \[x\] Eggs[^]*Ask Mum\./);
  assert.equal(store.history(FRAN, id).versions[0].by, 'Claude');
  assert.deepEqual(await use('edit_note', { id, edits: [{ tick: 'Eggs' }] }), {
    id,
    title: 'Shopping',
    version: 3,
    unchanged: true,
  });
  assert.match(
    (await use('write_note', { id, body: 'all new', version: read.version })).no,
    /changed since you read it/,
  );
  assert.equal(store.get(FRAN, id).version, 3);
  assert.equal((await use('write_note', { id, body: 'all new', version: 3 })).version, 4);
  store.hold(FRAN, [], [id]);
  assert.match((await use('edit_note', { id, edits: [{ add: 'x' }] })).no, /locked/);
  store.hold(FRAN, [id]);
  assert.match((await use('edit_note', { id, edits: [{ add: 'x' }] })).no, /private/);
  assert.equal(store.get(FRAN, id).version, 4);
});
