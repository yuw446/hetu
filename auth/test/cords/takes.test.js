// How many cords an inlet is for, and who says so (desk/cords/takes.js).
import test from 'node:test';
import assert from 'node:assert/strict';
import { madePorts, portsOf } from '../../desk/cords/patch.js';
import { takesFor, takesOf, takesSaid } from '../../desk/cords/takes.js';
import { readSchema } from '../../desk/custom/schema.js';
import { LAYOUT_VERSION, keepLook, migrate } from '../../desk/boards/layout.js';

const MADE = { app: 'made' },
  text = (more = {}) => ({ name: 'text', type: 'text', label: 'Text', ...more }),
  port = (p, side = 'in', read = readSchema) => madePorts([p], side, read);

test('Hetu knows how many its own cards take', () => {
  const inlet = (app, name) => portsOf({ app }).in.find((p) => p.name === name);
  assert.equal(takesOf(inlet('ai', 'text'), { app: 'ai' }), 'many');
  assert.equal(takesOf(inlet('ai', 'style'), { app: 'ai' }), 'one');
});

test('a custom card says it of its text inlets, and nothing is claimed where it doesn’t', () => {
  const plain = port(text()).ports[0],
    many = port(text({ takes: 'many' })).ports[0],
    one = port(text({ takes: 'one' })).ports[0];
  assert.deepEqual([takesOf(plain, MADE), takesFor(plain, MADE), takesSaid('')], ['', {}, '']);
  assert.deepEqual([takesOf(many, MADE), many.single], ['many', undefined]);
  assert.deepEqual([takesOf(one, MADE), one.single], ['one', true]);
  assert.equal(takesOf(port({ name: 'go', type: 'trigger' }).ports[0], MADE), 'many');
  assert.equal(takesOf(port({ name: 'speed', type: 'number' }).ports[0], MADE), 'one');
});

test('an agent hears what’s wrong with it, and a board that was sent goes without', () => {
  assert.match(port(text({ takes: 'lots' })).problem, /"one" or "many"/);
  assert.match(port(text({ takes: 'many' }), 'out').problem, /inlets only/);
  assert.match(port({ name: 'speed', type: 'number', takes: 'many' }).problem, /can’t choose/);
  assert.ok(!('takes' in port(text({ takes: 'lots' }), 'in', null).ports[0]));
  const speed = port({ name: 'speed', type: 'number', takes: 'many' }, 'in', null).ports[0];
  assert.deepEqual([speed.takes, speed.single], [undefined, true]);
});

test('a page that doesn’t know of it can’t take it off a card', () => {
  const board = (more) => ({
      v: LAYOUT_VERSION,
      panes: [
        {
          id: 'c',
          app: 'made',
          made: 'a0123456789ab',
          x: 0,
          y: 0,
          w: 288,
          h: 240,
          ports: { in: [text(more)], out: [] },
        },
      ],
      cables: [],
    }),
    kept = migrate(keepLook(board({}), migrate(board({ takes: 'one' })))).panes[0].ports.in[0];
  assert.deepEqual([kept.takes, kept.single], ['one', true]);
});
