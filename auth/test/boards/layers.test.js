import test from 'node:test';
import assert from 'node:assert/strict';
import { closing, flowing, idleIn, throughOf, whyNotBy } from '../../desk/boards/layers.js';
import { keepLook, migrate } from '../../desk/boards/layout.js';
import { copyOf } from '../../desk/boards/copy.js';

const ports = (s) =>
  s
    ? s.split(' ').map((x) => {
        const [name, type] = x.split(':');
        return { name, type, label: name };
      })
    : [];
const made = (id, ins, outs, more = {}) => ({
  id,
  app: 'made',
  x: 0,
  y: 0,
  w: 360,
  h: 288,
  ports: { in: ports(ins), out: ports(outs) },
  ...more,
});
const cords = (...all) =>
  all.map((c) => {
    const [a, b] = c.split(' > '),
      [from, out] = a.split('.'),
      [to, inn] = b.split('.');
    return { from, out, to, in: inn };
  });
const said = (l) =>
  flowing(l)
    .cables.map((c) => `${c.from}.${c.out} > ${c.to}.${c.in}`)
    .sort();
/** A bar, its shape, its fixture and the room: each of the two in the middle takes light and gives it on. */
const chain = (off = []) => ({
  panes: [
    made('bar', '', 'video:video'),
    made('shape', 'video:video', 'video:video form:text'),
    made('fixture', 'video:video form:text', 'video:video beam:text'),
    made('room', 'video:video beam:text', ''),
  ].map((p) => (off.includes(p.id) ? { ...p, off: true } : p)),
  cables: cords(
    'bar.video > shape.video',
    'shape.video > fixture.video',
    'shape.form > fixture.form',
    'fixture.video > room.video',
    'fixture.beam > room.beam',
  ),
});

test('a card that is passed by lets what comes in go straight on, by name or by the only inlet of that type', () => {
  assert.deepEqual(
    throughOf(chain(), 'fixture').map((t) => `${t.from.name} > ${t.to.name}`),
    ['video > video', 'form > beam'],
  );
  assert.deepEqual(said(chain(['fixture'])), [
    'bar.video > shape.video',
    'shape.form > fixture.form',
    'shape.form > room.beam',
    'shape.video > fixture.video',
    'shape.video > room.video',
  ]);
});
test('several in a row, and an outlet with nothing to give', () => {
  assert.deepEqual(said(chain(['shape'])), [
    'bar.video > fixture.video',
    'bar.video > shape.video',
    'fixture.beam > room.beam',
    'fixture.video > room.video',
  ]);
  const idle = (l) => [...idleIn(l)].map((c) => `${c.from}.${c.out}`);
  assert.deepEqual(idle(chain()), []);
  assert.deepEqual(idle(chain(['shape'])), ['shape.form']);
  assert.deepEqual(idle(chain(['shape', 'fixture'])), ['shape.form', 'fixture.beam']);
  assert.deepEqual(said(chain(['shape', 'fixture'])), [
    'bar.video > fixture.video',
    'bar.video > room.video',
    'bar.video > shape.video',
  ]);
});
test('the saved cords stay, nothing is worked out when all are on, and putting one back is seen', () => {
  const l = chain();
  assert.equal(flowing(l), l);
  const before = JSON.stringify(l.cables),
    p = l.panes[2];
  p.off = true;
  const past = flowing(l);
  assert.equal(flowing(l), past);
  assert.equal(JSON.stringify(l.cables), before);
  l.cables.push(...cords('shape.video > room.other'));
  assert.notEqual(flowing(l), past);
  delete p.off;
  assert.equal(flowing(l), l);
});
test('two inlets of one type that aren’t named like the outlet give nothing: that would be a guess', () => {
  const l = { panes: [made('mix', 'weather:text envelope:text', 'envelope:text scale:text')], cables: [] };
  assert.deepEqual(
    throughOf(l, 'mix').map((t) => `${t.from.name} > ${t.to.name}`),
    ['envelope > envelope'],
  );
});
test('a stack is passed by as one', () => {
  const l = chain();
  l.panes.push({ id: 'both', app: 'folder', x: 0, y: 0, w: 360, h: 288, off: true });
  for (const p of l.panes) if (['shape', 'fixture'].includes(p.id)) p.folder = 'both';
  assert.deepEqual(
    throughOf(l, 'both').map((t) => `${t.from.id}.${t.from.name} > ${t.to.id}.${t.to.name}`),
    ['shape.video > fixture.video'],
  );
  assert.deepEqual(said(l), [
    'bar.video > room.video',
    'bar.video > shape.video',
    'shape.form > fixture.form',
    'shape.video > fixture.video',
  ]);
});
test('touch and light that would go back into the card they come from go nowhere', () => {
  const l = {
    panes: [
      made('pad', 'light:light', 'touch:touch light:light'),
      made('bar', 'light:light', 'light:light', { off: true }),
    ],
    cables: cords('pad.light > bar.light', 'bar.light > pad.light'),
  };
  assert.deepEqual(said(l), ['pad.light > bar.light']);
});
test('only what changes something on its way can be passed by, and not before a card that runs on the server', () => {
  const l = {
    panes: [
      made('a', '', 'text:text'),
      made('b', 'text:text', 'text:text', { off: true }),
      { id: 'n', app: 'note' },
      { id: 'ai', app: 'ai' },
      { id: 'w', app: 'wave' },
      { id: 'v', app: 'volume' },
      { id: 'k', app: 'key' },
    ],
    cables: cords('a.text > b.text', 'b.text > n.text', 'n.text > ai.text'),
  };
  for (const id of ['a', 'n', 'ai', 'w', 'v', 'k']) assert.deepEqual(throughOf(l, id), [], id);
  assert.match(whyNotBy(l, 'b'), /server/);
  assert.deepEqual(flowing(l).cables, l.cables);
  l.cables.pop();
  assert.equal(whyNotBy(l, 'b'), '');
  assert.ok(said(l).includes('a.text > n.text'));
});
test('a stored board keeps it, an older page can’t undo it, and a copy has it too', () => {
  const l = migrate(chain(['fixture'])),
    off = (x) => x.panes.filter((p) => p.off).map((p) => p.id);
  assert.deepEqual(off(l), ['fixture']);
  assert.deepEqual(off(migrate(migrate({ ...chain(), panes: chain().panes.map((p) => ({ ...p, off: 'yes' })) }))), []);
  const old = { ...structuredClone(l), v: 46 };
  for (const p of old.panes) delete p.off;
  assert.deepEqual(off(keepLook(old, l)), ['fixture']);
  assert.deepEqual(off(keepLook({ ...old, v: 47 }, l)), []);
  let n = 0;
  assert.equal(copyOf(l, ['fixture'], () => `c${n++}`).panes[0].off, true);
});
test('a stack joins only an inlet and an outlet that its own cords lead between, so no new way is made', () => {
  const inside = (...inner) => ({
    panes: [
      { id: 'f', app: 'file' },
      { id: 's', app: 'folder', off: true },
      made('a', 'text:text', 'text:text go:trigger', { folder: 's' }),
      made('b', 'text:text go:trigger', 'text:text', { folder: 's' }),
      made('out', 'text:text', ''),
    ],
    cables: cords('f.text > a.text', 'b.text > out.text', ...inner),
  });
  const apart = inside();
  assert.deepEqual(throughOf(apart, 's'), []);
  assert.ok(whyNotBy(apart, 's'));
  assert.ok(!said(apart).includes('f.text > out.text'));
  // By a trigger nothing of the file's gets there: private.js doesn't count the card outside then, so nor may this.
  assert.deepEqual(throughOf(inside('a.go > b.go'), 's'), []);
  assert.ok(said(inside('a.text > b.text')).includes('f.text > out.text'));
});
test('a card passed by inside a stack that is too changes nothing outside, in whatever order they are', () => {
  const l = chain(['shape', 'fixture']),
    both = { id: 'both', app: 'folder', off: true };
  for (const p of l.panes) if (['shape', 'fixture'].includes(p.id)) p.folder = 'both';
  for (const panes of [
    [both, ...l.panes],
    [...l.panes, both],
  ])
    assert.ok(said({ ...l, panes }).includes('bar.video > room.video'));
});
test('many cards side by side, row after row, are still quick', () => {
  const rows = 16,
    panes = [made('a', '', 'text:text')],
    cables = [];
  for (let r = 0; r < rows; r++)
    for (const s of ['l', 'r']) {
      panes.push(made(`${s}${r}`, 'text:text', 'text:text', { off: true }));
      for (const b of r ? [`l${r - 1}`, `r${r - 1}`] : ['a']) cables.push(...cords(`${b}.text > ${s}${r}.text`));
    }
  panes.push(made('z', 'text:text', ''));
  cables.push(...cords(`l${rows - 1}.text > z.text`, `r${rows - 1}.text > z.text`));
  const l = { panes, cables },
    began = performance.now();
  assert.ok(said(l).includes('a.text > z.text'));
  assert.equal(idleIn(l).size, 0);
  assert.equal(idleIn(l), idleIn(l));
  assert.ok(performance.now() - began < 250, `${performance.now() - began} ms`);
});
test('closing a card that’s passed by leaves the cord that went past it, and closing any other leaves none', () => {
  const l = chain(['shape']);
  assert.deepEqual(closing(l, 'shape').map((c) => `${c.from}.${c.out} ${c.to}.${c.in}`).length > 0, true);
  for (const c of closing(l, 'shape'))
    assert.ok(flowing(l).cables.some((x) => ['from', 'out', 'to', 'in'].every((k) => x[k] === c[k])));
  assert.deepEqual(closing(chain([]), 'shape'), []);
});
