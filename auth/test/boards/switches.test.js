import test from 'node:test';
import assert from 'node:assert/strict';
import { buttonFor, goingOn, switchesOf } from '../../desk/boards/switches.js';

const pane = (id, app, x, more = {}) => ({ id, app, x, y: 0, w: 300, h: 200, ...more });
const ids = (l) => l.map((p) => p.id);

test('the cards in a folder that start and stop, those in folders inside it too', () => {
  const l = {
    cables: [],
    panes: [
      pane('f', 'folder', 0),
      pane('g', 'folder', 0, { folder: 'f' }),
      pane('time', 'timer', 0, { folder: 'f' }),
      pane('two', 'mic', 900, { folder: 'g' }),
      pane('one', 'mic', 400, { folder: 'f' }),
      pane('cam', 'camera', 800, { folder: 'f' }),
      pane('fil', 'filter', 0, { folder: 'f' }),
      pane('out', 'camera', 0),
    ],
  };
  assert.deepEqual(ids(switchesOf(l, 'f')), ['cam', 'one', 'two', 'time'], 'cameras and mics first, whatever is on');
  assert.deepEqual(ids(switchesOf(l, 'g')), ['two']);
  const sound = [{ name: 'sound', type: 'sound' }],
    made = (id, x, ports) => pane(id, 'made', x, { folder: 'f', ports }); // a custom card with a microphone counts as one
  assert.deepEqual(
    ids(
      switchesOf(
        {
          cables: [],
          panes: [
            pane('f', 'folder', 0),
            pane('time', 'timer', 0, { folder: 'f' }),
            made('adc', 5, { in: [], out: sound }),
            made('dac', 6, { in: sound, out: sound }),
            made('other', 7, { in: [], out: [] }),
          ],
        },
        'f',
      ),
    ),
    ['adc', 'time'],
  );
});

test('the button shows the one card, or those that are on', () => {
  const cards = ['camera', 'mic', 'mic', 'timer', 'volume'].map((app, i) => pane(`${i}`, app, i)),
    is =
      (...on) =>
      (p) => ({ on: on.includes(p.id) });
  const one = buttonFor(cards.slice(0, 1), () => undefined);
  assert.deepEqual([ids(one.show), one.on, one.live], [['0'], false, false], 'before the card is here');
  assert.deepEqual(buttonFor(cards, is()), { show: [], more: 0, on: false, busy: false, live: false });
  assert.deepEqual(
    [ids(buttonFor(cards, is('3', '4')).show), buttonFor(cards, is('3', '4')).live],
    [['3', '4'], false],
  );
  const all = buttonFor(cards, is('0', '1', '2', '3', '4'));
  assert.deepEqual([ids(all.show), all.more, all.live], [['0', '1'], 3, true]);
  assert.equal(buttonFor(cards, is('0', '1', '3')).more, 0);
});

test('what goes on when a board is left: custom cards, synth and Pd, and the cords between those only', () => {
  const made = (id, i = [], o = [], more = {}) =>
      pane(id, 'made', 0, { made: 'm1', ports: { in: i, out: o }, ...more }),
    text = (name) => ({ name, type: 'text', label: name }),
    cord = (from, out, to, into) => ({ from, out, to, in: into });
  const l = {
    panes: [
      made('mix', [text('notes'), text('words')], [{ name: 'beat', type: 'trigger', label: 'beat' }]),
      made('voice', [], [text('notes')]),
      pane('n', 'note', 0),
      pane('s', 'ai', 0),
      pane('mic', 'mic', 0),
      pane('real', 'homelight', 0),
      pane('hook', 'send', 0),
      pane('w', 'wave', 0),
      made('off'),
      made('held', [], [], { wait: true }),
      pane('new', 'nobody', 0),
    ],
    cables: [
      cord('voice', 'notes', 'mix', 'notes'),
      cord('n', 'text', 'mix', 'words'),
      cord('mix', 'beat', 's', 'run'),
      cord('s', 'text', 'mix', 'words'),
    ],
  };
  const on = goingOn(
    l,
    (p) => p.id !== 'off',
    (p) => p.app === 'made',
  );
  assert.deepEqual(ids(on.panes), ['mix', 'voice', 'w']);
  assert.deepEqual(on.cables, [l.cables[0]], 'nothing leads to an AI, a light or out of Hetu');
  assert.deepEqual([...on.cut], ['mix words'], 'it keeps the words it had');
  assert.equal(
    goingOn(
      { panes: [pane('w', 'wave', 0)], cables: [] },
      () => true,
      (p) => p.app === 'made',
    ),
    null,
    'nothing there that’s worth it',
  );
});
test('a custom card with a port of a kind that isn’t named doesn’t go on', () => {
  const with_ = (type, side) => ({
    panes: [
      pane('c', 'made', 0, { made: 'm1', ports: { in: [], out: [], [side]: [{ name: 'x', type, label: 'x' }] } }),
    ],
    cables: [],
  });
  assert.ok(
    goingOn(
      {
        panes: [pane('c', 'made', 0, { made: 'm1', hosts: ['api.example.com'], ports: { in: [], out: [] } })],
        cables: [],
      },
      () => true,
      () => true,
    ),
    'one that asks a site has a place for a key',
  );
  for (const side of ['in', 'out']) {
    assert.ok(
      goingOn(
        with_('number', side),
        () => true,
        () => true,
      ),
    );
    assert.equal(
      goingOn(
        with_('sound', side),
        () => true,
        () => true,
      ),
      null,
    );
  }
});
