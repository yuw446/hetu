// What the text in a socket is, and what turns into what by it (desk/cords/text-kinds.js).
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  MAX_KINDS,
  schemaAt,
  apart,
  heldIn,
  portKind,
  mappingsOf,
  mappingsText,
  unlike,
} from '../../desk/cords/text-kinds.js';
import { madePorts, portsOf, portsSaid, refusal } from '../../desk/cords/patch.js';
import { toldOf } from '../../desk/cords/matching.js';
import { readSchema } from '../../desk/custom/schema.js';
import { keepLook, migrate } from '../../desk/boards/layout.js';

const port = (p, side = 'in') => madePorts([{ name: 'a', label: 'A', type: 'text', ...p }], side).ports[0];

test('a text port may say what its text is, and only a text port', () => {
  assert.equal(port({ kind: 'Pixel-Font' }).kind, 'pixel font');
  assert.equal(port({ kind: 'screen,  layer, screen' }).kind, 'screen, layer');
  for (const kind of [undefined, '', 7, {}, '<b>', '1st', 'x'.repeat(25), 'safe\u202Eevil', '河图'])
    assert.ok(!('kind' in port({ kind })), String(kind));
  assert.ok(!('kind' in port({ type: 'number', kind: 'screen' })));
  assert.equal(portKind('a,b,c,d,e,f').split(', ').length, MAX_KINDS);
  assert.equal(portsSaid([port({ kind: 'screen' })]), 'A (text: screen)');
});

test('what a text says it is', () => {
  assert.equal(heldIn('{"kind":"pixel-font","fonts":[]}'), 'pixel font');
  for (const x of [
    '',
    'kind: screen',
    '{"kind":',
    '{"kind":7}',
    '{"kind":null}',
    '[{"kind":"screen"}]',
    '{}',
    null,
    undefined,
  ])
    assert.equal(heldIn(x), '', String(x));
});

test('another kind is told, and never refused', () => {
  const screen = port({ kind: 'screen, layer' }),
    font = port({ kind: 'pixel font' }, 'out'),
    plain = port({}, 'out');
  assert.deepEqual(unlike(font, screen, ''), { carries: 'pixel font', takes: 'screen, layer' });
  assert.deepEqual(unlike(plain, screen, '{"kind":"page"}'), { carries: 'page', takes: 'screen, layer' });
  assert.equal(unlike(port({ kind: 'layer' }, 'out'), screen, ''), null);
  assert.equal(unlike(plain, screen, 'just words'), null, 'not known, so nothing is said');
  assert.equal(unlike(font, port({}), ''), null, 'an inlet that says nothing takes anything');
  const made = (id, side, p) => ({ id, app: 'made', ports: { in: [], out: [], [side]: [p] } });
  assert.equal(
    refusal(
      { panes: [made('f', 'out', font), made('s', 'in', screen)], cables: [] },
      { from: 'f', out: 'a', to: 's', in: 'a' },
    ),
    '',
  );
});

test('what turns into what, by the sockets of custom cards', () => {
  const card = (name, ins, outs, saves) => ({
    name,
    saves,
    ports: {
      in: madePorts(
        ins.map(([name, type, kind]) => ({ name, type, kind })),
        'in',
      ).ports,
      out: madePorts(
        outs.map(([name, type, kind]) => ({ name, type, kind })),
        'out',
      ).ports,
    },
  });
  const rows = mappingsOf([
    card(
      'Screen to video',
      [
        ['screen', 'text', 'screen'],
        ['size', 'number'],
      ],
      [['video', 'video']],
      true,
    ),
    card(
      'Meter | big',
      [['level', 'number']],
      [
        ['out', 'text', 'readings'],
        ['level', 'number'],
      ],
    ),
    card('Same', [['a', 'text', 'screen']], [['b', 'text', 'screen']]),
    card('Ends', [['a', 'text']], []),
  ]);
  assert.deepEqual(rows, [
    { from: 'Screen', to: 'Video', card: 'Screen to video', saves: true },
    { from: 'Number', to: 'Readings', card: 'Meter | big', saves: false },
  ]);
  const text = mappingsText(rows).split('\n');
  assert.equal(text[2], '| Screen | Video | Screen to video | In the card | By its sockets |');
  assert.match(text[3], /Meter \\\| big/);
  assert.equal(mappingsText([]), '');
});

test('an older page takes neither away, and only the Mappings card has a socket', () => {
  const side = (list) => ({ in: list, out: [] }),
    pane = { x: 0, y: 0, w: 400, h: 300 },
    was = migrate({
      panes: [
        {
          id: 'p-1',
          app: 'made',
          made: 'a1234567890ab',
          ports: side([{ name: 'a', type: 'text', label: 'A', kind: 'screen' }]),
          ...pane,
        },
        { id: 'p-2', app: 'system', shows: 'mappings', ...pane },
      ],
    }),
    sent = structuredClone(was);
  sent.v = 65; // before the two of them
  delete sent.panes[0].ports.in[0].kind;
  delete sent.panes[1].shows;
  const now = migrate(keepLook(sent, was));
  assert.equal(now.panes[0].ports.in[0].kind, 'screen');
  assert.equal(now.panes[1].shows, 'mappings');
  assert.deepEqual(
    portsOf(now.panes[1]).out.map((x) => x.type),
    ['text'],
  );
  for (const shows of ['mods', 'performance', 'trust', 'computers', undefined])
    assert.deepEqual(portsOf({ app: 'system', shows }), { in: [], out: [] });
});

const SCREEN = {
  type: 'object',
  required: ['name', 'draw'],
  properties: { name: { type: 'string' }, draw: { type: 'string' }, line: { type: 'string' } },
};
test('an artifact keeps the schema of a socket, and a board never does', () => {
  const list = [{ name: 'screen', type: 'text', label: 'Screen', schema: SCREEN }],
    ports = { in: madePorts(list, 'in', readSchema).ports, out: [] };
  assert.deepEqual(ports.in[0].schema, SCREEN);
  assert.ok(!('schema' in madePorts(list, 'in').ports[0]));
  assert.match(madePorts([{ ...list[0], schema: { $ref: 'x' } }], 'in', readSchema).problem, /port "screen".*\$ref/);
  const a = apart(ports);
  assert.ok(!('schema' in a.ports.in[0]));
  assert.deepEqual(schemaAt(a, 'in', 'screen'), SCREEN);
  assert.equal(schemaAt(a, 'out', 'screen'), undefined);
  assert.equal(schemaAt(undefined, 'in', 'screen'), undefined);
  assert.ok(!('schemas' in apart({ in: [], out: [] })));
});

test('the two ends of a cord are compared by their schemas, or by the text itself', () => {
  const into = { type: 'text', schema: SCREEN },
    from = (schema) => ({ type: 'text', ...(schema ? { schema } : {}) }),
    said = (out, text, inlet = into) => toldOf(out, inlet, text, 'Wall');
  assert.equal(said(from(SCREEN), ''), '', 'the same');
  assert.equal(said(from(), '{"name":"a","draw":"b","more":1}'), '', 'more than it needs');
  assert.equal(said(from(), ''), '', 'nothing came yet, so nothing is known');
  assert.match(said(from(), '{"name":"a"}'), /isn’t in the form Wall takes there: “draw” is missing\. It’s plugged in/);
  assert.match(said(from(), '{"name":"a","draw":7}'), /“draw” is number there, not text/);
  assert.match(said(from(), 'just words'), /all of it is text there, not group/);
  assert.match(said(from(), '[draft] words'), /all of it is text/);
  assert.match(said(from({ ...SCREEN, required: ['name'] }), ''), /“draw” is missing/, 'it may be missing');
  assert.match(
    said({ ...from(SCREEN), kind: 'page' }, '', { ...into, kind: 'screen' }),
    /brings “page”, and Wall takes “screen”/,
    'the same form, and something else',
  );
  assert.equal(said(from(), 'anything', { type: 'text' }), '');
});
