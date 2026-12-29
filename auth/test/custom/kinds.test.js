// The built-in cards an agent may add, with their settings and places.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { makeDesk } from '../../src/boards/desk.js';
import { calledOf, makeMade } from '../../src/custom/made.js';
import { KINDS, NOT_FOR_AGENTS, SETS, setsOf } from '../../src/custom/kinds.js';
import { KINDS as IN_FILES } from '../../src/boards/boardfile.js';
import { DIAL_SETS } from '../../src/custom/slider-set.js';
import { makeStyles } from '../../src/cards/styles.js';
import { TYPE_ICONS } from '../../desk/cards/dress.js';
import { hasHowto, kindNamed } from '../../desk/cards/howto.js';
import { LAYOUT_VERSION, migrate } from '../../desk/boards/layout.js';
import { SAMPLER, STARTER } from '../../desk/sound/synth-rules.js';
import { BOARD_TOOLS } from '../../../src/boards.js';

const E = 'fran@example.com';
function boot(t) {
  const db = new DatabaseSync(':memory:'),
    desk = makeDesk({ db }),
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kinds-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const styles = makeStyles({ db, dir, desk }),
    made = makeMade({ db, desk, styles: () => styles });
  desk.list(E);
  return {
    desk,
    styles,
    tool: (n, a) => made.tool(E, n, a),
    make: (a) => made.use(E, 'board_make', a, 'claude', '', 'Claude'),
    pane: (id) =>
      desk
        .list(E)
        .flatMap((b) => b.layout.panes)
        .find((p) => p.id === id),
  };
}

test('every kind of card is either for agents or has a reason why not', () => {
  const APPS = ['invento', 'garden', 'erb', 'todo', 'folder']; // an app’s own tile, and a stack, which board_stack makes
  for (const app of Object.keys(TYPE_ICONS).filter((a) => !APPS.includes(a)))
    assert.equal(
      Object.hasOwn(KINDS, app) + Object.hasOwn(NOT_FOR_AGENTS, app),
      1,
      `${app}: put it in KINDS or in NOT_FOR_AGENTS in src/custom/kinds.js`,
    );
  const offered = BOARD_TOOLS.find((x) => x.name === 'board_add_card').inputSchema.properties.kind.enum;
  assert.deepEqual(
    [...offered].sort(),
    [...Object.keys(KINDS).map(calledOf), 'web_page', 'web_search'].sort(),
    'the tools offer the same ones',
  );
  for (const k of offered) if (k !== 'artifact') assert.ok(hasHowto(kindNamed(k)), `card_howto knows ${k}`);
});

test('settings are those a board file may hold, and the board keeps them', () => {
  for (const [app, may] of Object.entries(SETS))
    for (const k of Object.keys(may))
      assert.ok(IN_FILES[app].includes(app === 'slider' && Object.hasOwn(DIAL_SETS, k) ? 'dial' : k), `${app}.${k}`);
  for (const { id, x, y, w, h, app, title, ...set } of [...STARTER.panes, ...SAMPLER.panes]) {
    if (set.knobs?.level > 0.6) set.knobs = { level: 0.6 };
    assert.ok(id && Number.isFinite(x + y + w + h));
    assert.deepEqual(setsOf(app, Object.keys(set).length ? set : undefined), { set }, title || app);
  }
  const all = {
    wave: { shape: 'saw', flip: true },
    range: { low: 0.2, high: 0.7, flip: true },
    piano: { octave: '-2' },
    osc: { shape: 'square', octave: 'slow', knobs: { tune: 0.3, bend: 1 } },
    env: { knobs: { attack: 0, releaseBend: 0.4 } },
    tone: { mode: 'high', knobs: { cutoff: 0.1 } },
    scope: { span: 60 },
    volume: { knobs: { level: 0.6 } },
    sample: { shape: 'clap', mode: 'loop', pad: 16, knobs: { start: 0.1 } },
  };
  for (const [app, set] of Object.entries(all)) {
    assert.deepEqual(Object.keys(set).sort(), Object.keys(SETS[app]).sort(), `${app}: all of its settings are tried`);
    assert.deepEqual(setsOf(app, set), { set });
    const pane = { id: 'p-1', app, x: 0, y: 0, w: 336, h: 336, ...set },
      kept = migrate({ v: LAYOUT_VERSION, panes: [pane], deck: ['p-1'], cables: [] }).panes[0];
    for (const [k, v] of Object.entries(set)) assert.deepEqual(kept[k], v, `${app}.${k}`);
  }
});

test('an agent makes a whole synth, with its settings, places and sizes', async (t) => {
  const { desk, make } = boot(t),
    cards = STARTER.panes.map(({ id, app, x, y, w, h, ...set }) => ({
      key: id,
      kind: calledOf(app),
      at: { x: x - 500, y: y + 1000 },
      width: w,
      height: h,
      ...(Object.keys(set).length ? { settings: set } : {}),
    })),
    r = await make({
      name: 'Synth',
      cards,
      cords: STARTER.cables.map(({ from, out, to, in: into }) => ({ from, out, to, in: into })),
    });
  assert.equal(r.status, 200, r.message);
  const { layout } = desk.list(E).find((b) => b.id === r.board.id);
  assert.equal(layout.cables.length, STARTER.cables.length);
  for (const { id, x, y, ...rest } of STARTER.panes) {
    const p = layout.panes.find((q) => q.id === r.cards[id]);
    assert.deepEqual([p.x, p.y], [x - 500, y + 1000]);
    for (const [k, v] of Object.entries(rest))
      assert.deepEqual(p[k], ['midi', 'scope'].includes(id) && k === 'h' ? 240 : v, `${id}.${k}`); // these two are 240 high at least
    assert.equal(p.on, undefined);
  }
  const top = layout.camera.y + 1000 * layout.camera.scale;
  assert.equal(Math.round(top), 72, 'the view starts where the cards do');
});

test('without places Hetu lays the cards out, and some with and some without is refused', async (t) => {
  const { desk, make } = boot(t),
    two = (a, b) => ({
      name: 'Two',
      cards: [
        { key: 'a', kind: 'piano', ...a },
        { key: 'b', kind: 'oscillator', ...b },
      ],
    });
  const no = await make(two({ at: { x: 0, y: 0 } }, {}));
  assert.match(no.message, /b: either every card has an at/);
  assert.match((await make(two({}, { at: { x: 0, y: 0 } }))).message, /either every card/);
  assert.equal(desk.list(E).length, 1, 'nothing was made');
  assert.equal((await make(two({}, {}))).status, 200);
});

test('a card lands where the agent says, and what’s wrong is refused in words', (t) => {
  const { tool, pane } = boot(t),
    add = (a) => tool('board_add_card', a),
    r = add({ kind: 'sample', settings: { shape: 'kick', pad: 1 }, at: { x: -240, y: 4800 } });
  assert.equal(r.status, 200, r.message);
  const p = pane(r.card);
  assert.deepEqual([p.app, p.x, p.y, p.shape, p.pad, p.title], ['sample', -240, 4800, 'kick', 1, 'Kick']);
  assert.deepEqual(tool('board_get', { card: r.card }).card.settings, {
    shape: 'kick',
    pad: 1,
  });
  const why = (a) => {
    const x = add(a);
    assert.equal(x.status, 400);
    return x.message;
  };
  for (const at of [{ x: 0.5, y: 0 }, { x: 0 }, 'left', null, { x: 20_001, y: 0 }, { x: NaN, y: 0 }])
    assert.match(why({ kind: 'piano', at }), /whole numbers/);
  assert.match(
    why({ kind: 'oscillator', settings: { knobs: { tune: 2 } } }),
    /knobs is an object with any of tune, bend/,
  );
  assert.match(why({ kind: 'oscillator', settings: { knobs: { cutoff: 0.2 } } }), /knobs is/);
  assert.match(why({ kind: 'volume', settings: { knobs: { level: 0.61 } } }), /only Fran turns it up/);
  assert.match(why({ kind: 'volume', settings: { on: true } }), /no setting on/);
  assert.match(why({ kind: 'volume', settings: { constructor: 1 } }), /no setting constructor/);
  assert.match(why({ kind: 'range', settings: { low: 0.8, high: 0.2 } }), /above/);
  assert.match(why({ kind: 'timer', settings: { every: 5 } }), /isn’t for this kind/);
  assert.match(why({ kind: 'webcam', settings: { framing: {} } }), /isn’t for this kind/);
  for (const kind of ['key', 'desk_action', 'happen', 'lights', 'ais'])
    assert.match(why({ kind }), /^Only Fran adds that card, on the desk: it /);
  assert.match(why({ kind: 'osc' }), /kind is one of/, 'the tools’ own word is oscillator');
});

test('a style comes with its words, and nothing of one that was refused stays', (t) => {
  const { tool, pane, styles } = boot(t),
    look = 'Flat gouache, warm light\nand big shapes';
  const r = tool('board_add_card', { kind: 'style', look, always: 'paper grain', never: 'text' });
  assert.equal(r.status, 200, r.message);
  assert.equal(pane(r.card).title, 'Flat gouache, warm light');
  const s = styles.state(E, r.card);
  assert.deepEqual([s.look, s.always, s.never, s.refs], [look, 'paper grain', 'text', []]);
  assert.match(tool('board_add_card', { kind: 'style', look: 'x'.repeat(1501) }).message, /up to 1500/);
  assert.match(tool('board_add_card', { kind: 'style', always: 5 }).message, /up to 600/);
  assert.match(tool('board_add_card', { kind: 'slider', never: 'x' }).message, /only for a Style card/);
  assert.match(
    tool('board_add_card', { kind: 'style', cords: [{ from: 'this', out: 'no', to: 'p', in: 'x' }] }).message,
    /p/,
  );
  assert.equal(tool('board_get', {}).board.cards.length, 1);
});

test('a place is a wish: a card never lands on another one, and the answer says where it went', async (t) => {
  const { desk, tool, make, pane } = boot(t),
    apart = (a, b) => a.x + a.w <= b.x || b.x + b.w <= a.x || a.y + a.h <= b.y || b.y + b.h <= a.y;
  const first = tool('board_add_card', { kind: 'slider', at: { x: 0, y: 0 } }),
    second = tool('board_add_card', { kind: 'note', note: 'abcd1234', at: { x: 10, y: 10 } });
  assert.deepEqual([first.at, second.status], [{ x: 0, y: 0 }, 200]);
  const [a, b] = [pane(first.card), pane(second.card)];
  assert.ok(apart(a, b));
  assert.deepEqual(second.at, { x: b.x, y: b.y });
  const r = await make({
    name: 'Pile',
    cards: ['a', 'b', 'c'].map((key) => ({ key, kind: 'slider', at: { x: 48, y: 48 } })),
  });
  const { panes } = desk.list(E).find((x) => x.id === r.board.id).layout;
  assert.deepEqual(Object.keys(r.moved), ['b', 'c']);
  for (const p of panes) for (const q of panes) if (p !== q) assert.ok(apart(p, q));
});

test('a File, Browser, Send webhook or Pd card comes empty, and takes no cord a full one couldn’t', (t) => {
  const { tool, pane } = boot(t),
    code = tool('artifact_make', { name: 'Reads', code: '<p>hi</p>', inlets: [{ name: 'words', type: 'text' }] });
  assert.equal(code.status, 200, code.message);
  for (const kind of ['file', 'browser', 'pd']) {
    const r = tool('board_add_card', { kind });
    assert.equal(r.status, 200, r.message);
    const { id, x, y, w, h, ...rest } = pane(r.card);
    assert.ok(id && Number.isFinite(x + y + w + h));
    assert.deepEqual(kind === 'pd' ? { app: rest.app } : rest, { app: kind });
  }
  for (const [kind, settings] of [
    ['file', { file: 'f' }],
    ['browser', { url: 'https://example.com' }],
    ['send_webhook', { url: 'https://example.com' }],
    ['pd', { patch: '#N canvas' }],
  ])
    assert.equal(tool('board_add_card', { kind, settings }).status, 400, kind);
  const file = tool('board_add_card', {
    kind: 'file',
    cords: [{ from: 'this', out: 'text', to: code.card, in: 'words' }],
  });
  assert.match(file.message, /nothing to plug that into|Only Fran can plug in a File card/);
});
