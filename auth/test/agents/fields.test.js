// The fields of a prompt and how its card is arranged (desk/agents/field-rules.js): what a board keeps, what a run is asked, and what an agent may give.
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  filledWith,
  lacking,
  newField,
  readField,
  renamed,
  safeArrange,
  safeField,
  safeFields,
  saysOf,
  wordsOf,
  writtenField,
} from '../../desk/agents/field-rules.js';
import { keepLook, migrate } from '../../desk/boards/layout.js';
import { nextInLine, portsOf } from '../../desk/cords/patch.js';
import { makeFillIn } from '../../src/agents/fill-in.js';
import { arrangeFrom, fieldsFrom } from '../../src/custom/field-set.js';

const TONE = { name: 'tone', kind: 'choice', options: ['plain', 'warm', 'dry'] },
  LONG = { name: 'words', kind: 'slider', low: 50, high: 400, step: 10 },
  RHYME = { name: 'rhyme', kind: 'switch', on: 'Make it rhyme.', off: '' },
  FOR = { name: 'for', kind: 'line' };

test('each kind says its value, or what it starts with', () => {
  assert.equal(saysOf(TONE), 'plain');
  assert.equal(saysOf({ ...TONE, value: 'dry' }), 'dry');
  assert.equal(saysOf(LONG), '50');
  assert.equal(saysOf({ ...LONG, value: 120 }), '120');
  assert.equal(saysOf(RHYME), '');
  assert.equal(saysOf({ ...RHYME, value: true }), 'Make it rhyme.');
  assert.equal(saysOf(FOR), undefined);
  assert.equal(saysOf({ ...FOR, value: ' my mother ' }), 'my mother');
});

test('what can’t be a field isn’t kept, and what’s odd in one is put right', () => {
  for (const x of [
    null,
    { name: 'a' },
    { name: '{{a}}', kind: 'line' },
    { name: 'a', kind: 'choice', options: ['', ' '] },
    { name: 'a', kind: 'slider', low: 4, high: 4 },
    { name: 'a', kind: 'slider', low: '0', high: 4 },
    { name: 'a', kind: 'switch', on: '' },
  ])
    assert.equal(safeField(x), null);
  assert.deepEqual(safeField({ ...TONE, options: ['a\nb', 'a b', 'c'], value: 'gone', extra: 1 }), {
    ...TONE,
    options: ['a b', 'c'],
  });
  assert.equal(safeField({ ...LONG, value: 123 }).value, 120);
  assert.equal(safeField({ ...LONG, value: 9000 }).value, 400);
  assert.equal(safeField({ ...LONG, value: NaN }).value, undefined);
  assert.equal(safeField({ name: 'a', kind: 'slider', low: 0, high: 1, value: 0.30000000000000004 }).value, 0.3);
  assert.equal(safeFields([TONE, { ...LONG, name: 'tone' }]).length, 1);
  assert.equal(safeFields(Array.from({ length: 30 }, (_, i) => ({ ...FOR, name: `n${i}` }))).length, 12);
  for (const k of ['choice', 'slider', 'switch', 'line'])
    for (const says of ['', 'warm', '7', '250']) assert.ok(newField('a', k, says), `${k} ${says}`);
  assert.equal(saysOf(newField('a', 'slider', '250')), '250');
});

test('a cord goes before a field, a field before what the prompt says itself, and nothing filled in is read for placeholders', () => {
  const pane = { fields: [{ ...TONE, value: 'warm' }, RHYME, { ...FOR, value: '{{tone}} $&' }] },
    came = (texts) => (name) => texts[name] || '';
  const ask = 'A {{tone: calm}} poem for {{for}}. {{rhyme: No rhymes.}} {{more: End.}}';
  assert.deepEqual(filledWith(ask, pane, came({})), { ask: 'A warm poem for {{tone}} $&.  End.', lacks: null });
  assert.equal(filledWith(ask, pane, came({ tone: 'sad' })).ask.slice(0, 5), 'A sad');
  assert.equal(filledWith('{{x}} {{y}}', pane, came({})).lacks, 'x');
  assert.deepEqual(
    lacking('{{x}} {{tone}} {{y: 1}} {{z}}', pane, (n) => n === 'z'),
    ['x'],
  );
});

test('a run on the server is asked the same, for both kinds of card', async () => {
  class Trouble extends Error {}
  const fillIn = makeFillIn({
      Trouble,
      comingIn: async (chain, layout, id, port) => (port === 'b2' ? [{ title: 'Note', text: 'a cat' }] : []),
    }),
    pane = {
      id: 'p-1',
      blanks: [
        { port: 'b1', name: 'tone' },
        { port: 'b2', name: 'who' },
      ],
      fields: [
        { ...TONE, value: 'dry' },
        { name: 'who', kind: 'line', value: 'a dog' },
      ],
    },
    layout = { cables: [{ from: 'n', out: 'text', to: 'p-1', in: 'b1' }] };
  assert.deepEqual(await fillIn({}, layout, pane, 'A {{tone}} line on {{who}}'), {
    ask: 'A dry line on a cat',
    fills: [{ title: 'Note', text: 'a cat', into: 'who' }],
  });
  await assert.rejects(fillIn({}, layout, { ...pane, fields: [] }, '{{tone}}'), /Nothing has come in for “tone” yet/);
  await assert.rejects(fillIn({}, layout, pane, '{{else}}'), /Plug something into “else”/);
  const over = { over: { card: 'p-1', parts: [{ title: 'Old', text: 'a fox', into: 'who' }] } };
  assert.equal((await fillIn(over, layout, pane, '{{who}}')).ask, 'a fox', 'a run done over has what it had');
});

const board = (more, app = 'ai', v = 91) => ({
  v,
  panes: [{ id: 'p-1', app, x: 0, y: 0, w: 480, h: 480, ...more }],
});
const kept = (...a) => migrate(board(...a)).panes[0];

test('a board keeps them on both cards and on no other, and an older page takes none of it away', () => {
  const more = {
    blanks: [{ port: 'b1', name: 'tone' }],
    fields: [TONE, { name: 'bad', kind: 'nope' }],
    arrange: { ask: 'top', text: 'large', hides: ['pin', 'go'], x: 1 },
  };
  assert.deepEqual(kept(more).fields, [TONE]);
  assert.deepEqual(kept(more).arrange, { ask: 'top', text: 'large', hides: ['pin'] });
  assert.deepEqual(kept(more, 'paint').arrange, { ask: 'top', hides: ['pin'] });
  assert.deepEqual(kept(more, 'paint').blanks, more.blanks);
  for (const k of Object.keys(more)) assert.equal(kept(more, 'note')[k], undefined);
  assert.equal(kept({ arrange: { ask: 'side' }, fields: [] }).arrange, undefined);
  for (const app of ['ai', 'paint']) {
    const old = keepLook(board({}, app, 90), migrate(board(more, app))).panes[0];
    assert.deepEqual([old.fields, old.arrange], [kept(more, app).fields, kept(more, app).arrange]);
    assert.equal(keepLook(board({}, app), migrate(board(more, app))).panes[0].fields, undefined);
  }
  assert.deepEqual(keepLook(board({}, 'paint', 90), migrate(board(more, 'paint'))).panes[0].blanks, more.blanks);
});

test('a Picture card has an inlet for each placeholder, and text there sets it off', () => {
  const p = kept({ blanks: [{ port: 'b1', name: 'place' }] }, 'paint'),
    ports = portsOf(p).in;
  assert.deepEqual(ports.at(-1).name, 'b1');
  assert.ok(ports.some((x) => x.name === 'image'));
  const layout = {
    panes: [{ id: 'a', app: 'ai' }, p],
    cables: [{ from: 'a', out: 'text', to: 'p-1', in: 'b1' }],
  };
  assert.deepEqual(nextInLine(layout, 'a'), ['p-1']);
});

test('a placeholder that gets another name keeps its field', () => {
  const was = [{ port: 'b1', name: 'tone' }];
  assert.deepEqual(renamed([TONE], was, [{ port: 'b1', name: 'mood' }]), [{ ...TONE, name: 'mood' }]);
  assert.equal(renamed([TONE], was, was), null);
  assert.equal(renamed([TONE], was, []), null);
});

test('on a stack’s front a slider is a number and a line is a text', () => {
  assert.deepEqual(readField({ ...LONG, value: 225 }), { value: 0.5, says: '225' });
  assert.equal(writtenField([LONG], LONG, 0.5)[0].value, 230);
  assert.equal(writtenField([FOR], FOR, 'you')[0].value, 'you');
});

test('an agent gives them by name, is told what’s wrong, and changes only what it names', () => {
  const ask = 'A {{tone}} poem of {{words}} words. {{rhyme}}',
    { fields } = fieldsFrom([TONE, LONG, RHYME], {}, ask);
  assert.deepEqual(fields, [TONE, LONG, RHYME]);
  const was = { fields };
  assert.equal(fieldsFrom([{ name: 'tone', value: 'dry' }], was, ask).fields[0].value, 'dry');
  assert.deepEqual(fieldsFrom([{ name: 'tone', kind: 'none' }], was, ask).fields, [LONG, RHYME]);
  assert.equal(fieldsFrom([{ name: 'tone', kind: 'line', value: 'x' }], was, ask).fields[0].options, undefined);
  for (const [given, says] of [
    ['x', /is a list/],
    [[null], /is a list/],
    [[{ name: 'mood', kind: 'line' }], /no {{mood}}/],
    [[{ name: 'tone', value: 'loud' }], /one of its options/],
    [[{ name: 'words', value: 1000 }], /from 50 to 400/],
    [[{ name: 'words', low: 500 }], /needs low and high/],
    [[{ name: 'rhyme', value: 'yes' }], /true or false/],
    [[{ name: 'tone', kind: 'dial' }], /kind of tone/],
  ])
    assert.match(fieldsFrom(given, was, ask).why, says);
  assert.match(fieldsFrom([{ name: 'tone' }], {}, ask).why, /kind of tone/);
  assert.deepEqual(arrangeFrom({ ask: 'top' }, 'ai', { arrange: { text: 'large' } }).arrange, {
    ask: 'top',
    text: 'large',
  });
  assert.equal(arrangeFrom({ ask: 'side' }, 'ai', { arrange: { ask: 'top' } }).arrange, undefined);
  assert.match(arrangeFrom({ hides: ['go'] }, 'ai').why, /hides is a list of/);
  assert.match(arrangeFrom({ text: 'large' }, 'paint').why, /only for a Semantic/);
  assert.equal(safeArrange({ app: 'note', arrange: { ask: 'top' } }), null);
});

test('what’s written in them is listed for whoever looks a file through', () => {
  assert.equal(wordsOf([TONE, LONG, RHYME, { ...FOR, value: 'Mia' }]), 'plain\nwarm\ndry\nMake it rhyme.\nMia');
});
