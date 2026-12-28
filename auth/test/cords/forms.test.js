// Sockets that go by what they can do, and the form a cord goes by (desk/cords/forms.js, picking.js).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { FORMS, formIn, formsTrouble, gathered, orOf, portForms, together } from '../../desk/cords/forms.js';
import { between, formOf, picked, waysOf } from '../../desk/cords/picking.js';
import { madePorts, refusal } from '../../desk/cords/patch.js';
import { toldOf } from '../../desk/cords/matching.js';
import { readSchema } from '../../desk/custom/schema.js';
import { keepLook, migrate } from '../../desk/boards/layout.js';

const screen = (...forms) => ({ name: 'screen', type: 'text', label: 'Screen', ...(forms.length ? { forms } : {}) }),
  video = (forms = ['video']) => ({ name: 'video', type: 'video', label: 'Video', ...(forms ? { forms } : {}) }),
  made = (id, ins, outs) => ({
    id,
    app: 'made',
    made: `a${id}`,
    ports: { in: madePorts(ins, 'in').ports, out: madePorts(outs, 'out').ports },
  }),
  words = made('words', [], [screen('letters'), video()]),
  crt = made('crt', [screen('drawing', 'letters', 'loop'), video()], [screen('drawing', 'letters', 'loop'), video()]),
  cord = (from, out, to, inn) => ({ from, out, to, in: inn }),
  on = (panes, ...cables) => ({ panes, cables });
const LETTERS = JSON.stringify({
  kind: 'screen',
  words: 'hi',
  type: { glyphs: [['0110', 2]], rows: [[0, 0]], thin: false, inks: ['#000000'] },
});

test('every form can be stated and checked: a schema Hetu takes, one kind, and a word in the docs', () => {
  const docs = fs.readFileSync(new URL('../../desk/docs/texts.md', import.meta.url), 'utf8');
  for (const [name, f] of Object.entries(FORMS)) {
    assert.ok(docs.includes(`| \`${name}\` |`), `${name} is in docs/texts.md`);
    if (f.type !== 'text') continue;
    assert.ok(readSchema(f.schema).schema, readSchema(f.schema).problem);
    assert.equal(formIn(JSON.stringify({ kind: f.kind, [f.key]: 'x' })), name);
  }
});

test('a port names forms that exist, of its own type; an artifact is told when it doesn’t, and a board goes without', () => {
  assert.deepEqual(portForms(['letters', 'letters', 'video', 'nothing', 'toString', 7], 'text'), ['letters']);
  assert.equal(formsTrouble(undefined, 'number'), '');
  assert.match(formsTrouble(['drawing'], 'number'), /has no forms/);
  for (const bad of [[], ['video'], ['letters', 'letters'], 'letters', ['drawing 9']])
    assert.match(madePorts([{ ...screen(), forms: bad }], 'in', readSchema).problem, /drawing, letters, loop/);
  assert.ok(!('forms' in madePorts([{ ...screen(), forms: ['drawing 9'] }], 'in').ports[0]));
  const p = madePorts([screen('letters', 'drawing')], 'in', readSchema).ports[0];
  assert.deepEqual(
    [p.forms, p.kind],
    [['letters', 'drawing'], 'screen'],
    'its kind follows, for cards that go by that',
  );
});

test('ports that do the same are one socket; others stay as they are', () => {
  const list = [screen('letters'), { name: 'speed', type: 'number' }, video()];
  assert.deepEqual(
    gathered(list).map((p) => [p.name, p.also]),
    [
      ['screen', ['video']],
      ['speed', undefined],
    ],
  );
  assert.deepEqual(
    together(list, 'video').map((p) => p.name),
    ['screen', 'video'],
  );
  const old = [screen(), video(null)];
  assert.deepEqual(gathered(old), old);
});

test('a cord goes by the first form in the outlet’s list that the inlet takes, whichever port it was drawn from', () => {
  const l = on([words, crt]),
    best = cord('words', 'screen', 'crt', 'screen');
  for (const out of ['screen', 'video'])
    for (const inn of ['screen', 'video']) assert.deepEqual(picked(l, cord('words', out, 'crt', inn)), best);
  const loops = made('loops', [screen('loop'), video()], []);
  assert.deepEqual(
    picked(on([words, loops]), cord('words', 'screen', 'loops', 'screen')),
    cord('words', 'video', 'loops', 'video'),
  );
  const first = made('first', [], [video(), screen('letters')]);
  assert.equal(picked(on([first, crt]), cord('first', 'screen', 'crt', 'screen')).out, 'video', 'the card’s own order');
});

test('a card without forms joins the port of its type, and a cord that can’t be says why', () => {
  const camera = { id: 'cam', app: 'camera' },
    old = made('old', [], [{ name: 'font', type: 'text', label: 'Font' }]),
    number = made('n', [], [{ name: 'level', type: 'number', label: 'Level' }]),
    l = on([camera, old, number, crt]);
  assert.equal(picked(l, cord('cam', 'video', 'crt', 'screen')).in, 'video');
  assert.equal(picked(l, cord('old', 'font', 'crt', 'screen')).in, 'screen');
  const no = cord('n', 'level', 'crt', 'screen');
  assert.deepEqual(picked(l, no), no);
  assert.match(refusal(l, no), /takes text, not number/);
});

test('a cord that’s in keeps its form, can go by another that both know, and shows which', () => {
  const now = cord('words', 'video', 'crt', 'video'),
    l = on([words, crt], now);
  assert.deepEqual(between(l, cord('words', 'screen', 'crt', 'screen')), [now]);
  assert.deepEqual(
    waysOf(l, now).map((w) => [w.cord.out, w.forms, w.on]),
    [
      ['screen', ['letters'], false],
      ['video', ['video'], true],
    ],
  );
  assert.equal(formOf(l, now), 'video');
  assert.equal(formOf(l, cord('words', 'screen', 'crt', 'screen')), 'letters', 'by what it states, before it gave any');
  assert.equal(formOf(l, cord('crt', 'screen', 'crt', 'screen'), LETTERS), 'letters');
  assert.equal(
    formOf(on([made('a', [], [video(null)]), made('b', [video(null)], [])]), cord('a', 'video', 'b', 'video')),
    '',
  );
  assert.equal(orOf(['a', 'b', 'c']), 'a, b or c');
});

test('a text in a form the inlet doesn’t take, or that isn’t whole, is told', () => {
  const inn = (...f) => madePorts([screen(...f)], 'in').ports[0],
    out = madePorts([screen()], 'out').ports[0];
  assert.equal(toldOf(out, inn('drawing', 'letters'), LETTERS, 'Wall'), '');
  assert.match(
    toldOf(out, inn('drawing', 'loop'), LETTERS, 'Wall'),
    /brings letters, and Wall takes drawing or loop there/,
  );
  assert.match(toldOf(madePorts([screen('letters')], 'out').ports[0], inn('drawing'), '', 'Wall'), /brings letters/);
  assert.match(toldOf(out, inn('letters'), '{"kind":"screen","type":{"glyphs":[]}}', 'Wall'), /“type › rows”|rows/);
  assert.equal(toldOf(out, inn('drawing'), '', 'Wall'), '', 'nothing came yet');
});

test('a page from before forms doesn’t take them off a card, and its cords stay', () => {
  const pane = { ...crt, x: 0, y: 0, w: 400, h: 300 },
    stored = migrate({ v: 67, panes: [pane], cables: [] }),
    bare = (list) => list.map(({ forms: _, ...p }) => p),
    sent = {
      ...stored,
      v: 66,
      panes: [{ ...stored.panes[0], ports: { in: bare(pane.ports.in), out: bare(pane.ports.out) } }],
    };
  assert.deepEqual(stored.panes[0].ports.in[0].forms, ['drawing', 'letters', 'loop']);
  assert.deepEqual(migrate(keepLook(sent, stored)).panes[0].ports, stored.panes[0].ports);
});
