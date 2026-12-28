// "They can't start any of these" in the board's window: no step of a friend who works on a board (src/friends/doing.js) gets to a card with one of the eight kinds of
// risk, or one that isn't known. Every kind of card is tried, right behind what they set and one card further. Moving, sizing and folding set nothing off.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeDoing } from '../../src/friends/doing.js';
import { HARMLESS } from '../../src/friends/may.js';
import { KINDS } from '../../src/boards/boardfile.js';
import { LEAD_KINDS } from '../../desk/agents/level-kinds.js';
import { BY_KIND } from '../../desk/agents/risks.js';
import { TYPE_ICONS } from '../../desk/cards/dress.js';
import { portsOf } from '../../desk/cords/patch.js';

const FRIEND = 'mira@example.com',
  THEIRS = 'p-0123456789abcdef',
  port = (name, type) => ({ name, type, label: name }),
  LEVEL = port('level', 'number'),
  CALM = { in: [LEVEL], out: [LEVEL] },
  at = { x: 0, y: 0, w: 240, h: 200 };
/** The custom cards, by what their code may ask: null for one Hetu knows nothing of. */
const HOSTS = { calm: [], hears: [], through: [], asks: ['api.example.com'], strange: null };
const custom = (made, ports = CALM, more = {}) => ({ app: 'made', made, ports, ...more });

/** A board with a slider that leads to this card, by way of a calm one if far, and a second slider with no cord. */
function world(card, far) {
  const panes = [
      { id: 'dial', app: 'slider', value: 0.2, ...at },
      { id: 'loose', app: 'slider', value: 0.2, ...at },
      { id: 'press', app: 'button', ...at },
      { id: 'theirs', app: 'slider', value: 0.2, ...at },
      { id: 'between', ...custom('calm'), ...at },
      { id: 'end', ...card, ...at },
    ],
    inlet = portsOf(panes.at(-1)).in[0]?.name || 'level',
    into = far ? 'between' : 'end',
    socket = far ? 'level' : inlet,
    b = {
      ...{ id: 'b', name: 'b', version: 1 },
      layout: {
        panes,
        cables: [
          { from: 'dial', out: 'level', to: into, in: socket },
          { from: 'theirs', out: 'level', to: into, in: socket },
          ...(far ? [{ from: 'between', out: 'level', to: 'end', in: inlet }] : []),
        ],
      },
    };
  let layout = b.layout;
  const show = (real) => ({ id: real === 'theirs' ? THEIRS : `s-${real}`, real, by: real === 'theirs' ? FRIEND : '' }),
    s = {
      ...{ email: 'fran@example.com', board: 'b', by: 'Fran', until: Infinity, people: new Set([FRIEND]) },
      ...{ cards: panes.map((p) => show(p.id)), gone: [], did: [], times: new Map(), adds: new Map() },
      what: { together: true, cards: panes.map((p) => p.id), writes: [] },
    },
    doing = makeDoing({
      desk: {
        list: () => [{ ...b, layout }],
        put: (e, id, next) => ((layout = next.layout), { status: 200 }),
        privateCards: () => [],
        rowCards: () => [],
        locks: { list: () => [] },
      },
      made: {
        get: (e, id) => (HOSTS[id] ? { hosts: HOSTS[id] } : null),
        reach: (e, id) => (HOSTS[id] ? { hosts: HOSTS[id], given: false } : null),
      },
      together: {
        boardOf: () => ({ ...b, layout }),
        cordsOf: (_, l) => l.cables.map((c) => [c, c]),
        ...{ now: () => ({}), send: () => {} },
      },
    });
  return { into: `s-${into}`, socket, act: (step) => doing.act({ s, guest: { who: FRIEND } }, { steps: [step] }) };
}
/** The steps that could set something off, each on a board of its own: { name: refused }. */
async function tried(card, far) {
  const steps = {
      value: () => ({ do: 'set', card: 's-dial', value: 0.9 }),
      ends: () => ({ do: 'set', card: THEIRS, high: 3 }),
      cord: (w) => ({ do: 'cord', from: 's-loose', out: 'level', to: w.into, in: w.socket }),
      press: (w) => ({ do: 'cord', from: 's-press', out: 'go', to: w.into, in: w.socket }),
      uncord: (w) => ({ do: 'uncord', from: 's-dial', out: 'level', to: w.into, in: w.socket }),
      close: () => ({ do: 'close', card: THEIRS }),
    },
    out = {};
  for (const [name, step] of Object.entries(steps)) {
    const w = world(card, far),
      r = await w.act(step(w));
    assert.equal(r.status, 200, JSON.stringify(r));
    out[name] = r.refused.length > 0;
  }
  return out;
}
const risky = (kinds) => kinds.some((k) => k === 'unknown' || LEAD_KINDS.includes(k));
const ALL = [...new Set([...Object.keys(BY_KIND), ...Object.keys(TYPE_ICONS), ...Object.keys(KINDS), 'something-new'])];

test('no step of a friend gets to a card that can do one of the eight kinds, right behind it or further on', async () => {
  let held = 0;
  for (const app of ALL.filter((k) => k !== 'made')) {
    const x = Object.hasOwn(BY_KIND, app) ? BY_KIND[app] : { does: { unknown: '' } },
      its = typeof x === 'function' ? x({ app }) : x,
      not = risky(Object.keys({ ...its.does, ...its.takes }));
    if (not) assert.ok(!HARMLESS.has(app), `${app}: may.js calls it harmless`);
    if (HARMLESS.has(app) && !not) continue;
    held++;
    for (const far of [false, true])
      for (const [step, refused] of Object.entries(await tried({ app }, far)))
        assert.ok(refused, `${app}: ${step} went through${far ? ', one card further' : ''}`);
  }
  assert.ok(held > 40, String(held));
});

test('nor to a custom card with a microphone, a site, a key or code that Hetu doesn’t know', async () => {
  const sound = port('sound', 'sound'),
    cards = {
      microphone: custom('hears', { in: [LEVEL], out: [sound] }),
      site: custom('asks'),
      key: custom('calm', CALM, { api: 'openai' }),
      strange: custom('strange'),
    };
  for (const [name, card] of Object.entries(cards))
    for (const far of [false, true])
      for (const [step, refused] of Object.entries(await tried(card, far)))
        assert.ok(refused, `${name}: ${step} went through${far ? ', one card further' : ''}`);
});

test('what’s harmless still goes through', async () => {
  const sound = port('sound', 'sound');
  for (const card of [custom('calm'), custom('through', { in: [LEVEL, sound], out: [sound] })])
    for (const far of [false, true]) {
      const { press, ...rest } = await tried(card, far);
      assert.ok(press, 'a press doesn’t fit a number');
      assert.deepEqual(rest, { value: false, ends: false, cord: false, uncord: false, close: false });
    }
  assert.equal((await tried({ app: 'range' }, false)).value, false);
});
