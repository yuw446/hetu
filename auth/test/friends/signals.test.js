// Signal and sound cards, and stacks, for friends who work together on a board (src/friends/may.js, setting.js, stacks.js): their settings and nothing else, and only what each can be set to.
import test from 'node:test';
import assert from 'node:assert/strict';
import { settled } from '../../src/friends/setting.js';
import { E, boot } from './boot.js';

const SECRET = 'Bluebeard',
  at = { x: 0, w: 336, h: 240 },
  PANES = [
    { id: 'rangecard1', app: 'range', low: 0.2, high: 0.8, folder: 'stackouter' },
    { id: 'wavecard01', app: 'wave', value: 0.4, shape: 'triangle', folder: 'stackouter' },
    { id: 'osccard001', app: 'osc', shape: 'saw', knobs: { tune: 0.3 } },
    { id: 'volume0001', app: 'volume', knobs: { level: 0.9 } },
    { id: 'hiddendial', app: 'slider', value: 0.1, name: `${SECRET}-dial`, folder: 'stackouter' },
  ],
  STACK = { id: 'stackouter', app: 'folder', title: 'Waves', view: 'hiddendial', open: true },
  EMPTY = { id: 'stackother', app: 'folder', title: `${SECRET}-other` },
  IDS = ['rangecard1', 'wavecard01', 'osccard001', 'volume0001', 'stackouter'];

async function begun(t) {
  const w = await boot(t);
  w.change((l) => {
    l.panes.push(...[STACK, EMPTY, ...PANES].map((p, i) => ({ ...p, ...at, y: 3000 + i * 300 })));
    l.panes.find((p) => p.id === 'dialdial01').folder = 'stackother';
    l.cables.push(
      { from: 'hiddendial', out: 'level', to: 'rangecard1', in: 'level' },
      { from: 'wavecard01', out: 'level', to: w.lamp.card, in: 'level' },
      { from: 'osccard001', out: 'sound', to: 'volume0001', in: 'sound' },
    );
    l.cables = l.cables.filter((c) => !(c.from === 'dialdial01' && c.to === w.lamp.card));
  });
  await w.begin({ cards: [w.lamp.card, ...IDS], together: true });
  const mira = await w.enter(),
    room = async () => JSON.parse((await mira.get('room')).text),
    first = await room(),
    id = (app) => first.board.panes.find((p) => p.app === app).id;
  const act = async (...steps) =>
    (
      await fetch(`${w.base}/friends/do`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', origin: w.base, cookie: mira.cookie },
        body: JSON.stringify({ steps }),
      })
    ).json();
  return { w, mira, room, first, id, act, pane: (x) => w.board().layout.panes.find((p) => p.id === x) };
}

test('they get settings, cords of sound and the ticked stack, and no word of what stays', async (t) => {
  const { mira, first, id } = await begun(t),
    by = (app) => first.board.panes.find((p) => p.app === app),
    stack = by('folder');
  assert.deepEqual([by('range').low, by('range').high, by('wave').shape], [0.2, 0.8, 'triangle']);
  assert.deepEqual(by('osc').knobs, { tune: 0.3 });
  assert.equal(by('volume').knobs, undefined); // each sets their own
  assert.ok(first.board.cables.some((c) => c.out === 'sound' && c.to === id('volume')));
  assert.deepEqual(
    [stack.name, stack.view, by('range').folder, by('osc').folder],
    ['Waves', 'none', stack.id, undefined],
  );
  assert.equal(first.board.panes.filter((p) => p.app === 'folder').length, 1);
  for (const x of [SECRET, ...IDS, 'hiddendial']) assert.ok(!mira.raw.includes(x), `${x} got out`);
});

test('they set what a card can be set to, where it leads to nothing but harmless cards', async (t) => {
  const { id, act, pane } = await begun(t);
  assert.deepEqual((await act({ do: 'set', card: id('wave'), shape: 'square', value: 7 })).refused, []);
  assert.deepEqual([pane('wavecard01').shape, pane('wavecard01').value], ['square', 1]);
  await act({ do: 'set', card: id('osc'), knobs: { tune: 9, evil: 1 } });
  assert.deepEqual(pane('osccard001').knobs, { tune: 1 });
  for (const bad of [{ shape: 'toString' }, { shape: { a: 1 } }, { value: 'x' }, { flip: 'yes' }])
    assert.equal((await act({ do: 'set', card: id('wave'), ...bad })).refused.length, 1, JSON.stringify(bad));
  await act({ do: 'set', card: id('volume'), knobs: { level: 0 } });
  assert.equal(pane('volume0001').knobs.level, 0.9);
});

test('a stack can be moved, not renamed, and goes when it’s marked as sensitive', async (t) => {
  const { w, id, act, pane, room } = await begun(t);
  assert.deepEqual((await act({ do: 'set', card: id('folder'), x: 77 })).refused, []);
  assert.equal(pane('stackouter').x, 77);
  await act({ do: 'set', card: id('folder'), name: 'Mine', open: false });
  assert.deepEqual([pane('stackouter').title, pane('stackouter').open], ['Waves', true]);
  assert.equal((await act({ do: 'close', card: id('folder') })).refused.length, 0);
  assert.ok(pane('stackouter'));
  w.desk.locks.set(E, ['stackouter'], 'private');
  w.friends.tick();
  assert.ok(!(await room()).board.panes.some((p) => p.app === 'folder'));
});

test('only where they work together: the page to watch has none of them, and says so', async (t) => {
  const { w } = await begun(t),
    seen = await w.friends.offer(E, w.what({ cards: IDS, together: false }));
  assert.match(seen.cards.find((c) => c.id === 'osccard001').why, /only in Work together/);
  assert.ok(!seen.cards.some((c) => c.stack));
});

test('a setting that isn’t one is refused, and null takes it back to how a new card has it', () => {
  assert.deepEqual(settled({ app: 'range', low: 0.5 }, { low: 9, high: 3 }), { low: 9, high: 9 });
  assert.deepEqual(settled({ app: 'wave' }, { flip: null }), { flip: null });
  assert.equal(settled({ app: 'slider' }, { value: null }), null);
  assert.equal(settled({ app: 'env' }, { knobs: [1] }), null);
  assert.deepEqual(settled({ app: 'tone' }, { mode: 'constructor' }), { mode: null });
});
