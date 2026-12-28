// The Desk event and Desk action cards: what goes off, what may be plugged in, when an action is skipped, and that no yes comes along with a copy.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  DOES,
  HAPPENS,
  askAgain,
  happenOf,
  instead,
  makePace,
  passes,
  promises,
  setOffBy,
} from '../../desk/cards/happen-rules.js';
import { FRESH, makeHand } from '../../desk/shared/hand.js';
import { REST, makeHappen } from '../../desk/cards/happen.js';
import { LAYOUT_VERSION, keepLook, migrate } from '../../desk/boards/layout.js';
import { refusal } from '../../desk/cords/patch.js';
import { copyOf } from '../../desk/boards/copy.js';
import { DatabaseSync } from 'node:sqlite';
import { makeDesk } from '../../src/boards/desk.js';
import { makeMade } from '../../src/custom/made.js';
import { wholeDesk } from '../source.js';

const card = (id, app, more) => ({ id, app, x: 0, y: 0, w: 312, h: 240, ...more }),
  cord = { from: 'e', out: 'trigger', to: 'a', in: 'do' };
const pair = (e = {}, a = {}) => ({ panes: [card('e', 'happen', e), card('a', 'act', a)], cables: [cord] });

test('a Desk event goes into a Desk action, and those two into nothing else', () => {
  const others = ['ai', 'note', 'capture', 'env', 'homelight', 'button', 'send', 'chain'].map((app) => card(app, app));
  const made = card('m', 'made', {
      ports: { in: [{ name: 'go', type: 'trigger' }], out: [{ name: 'done', type: 'trigger' }] },
    }),
    l = { panes: [...pair().panes, ...others, made], cables: [] };
  assert.equal(refusal(l, cord), '');
  for (const c of [
    { to: 'ai', in: 'run' },
    { to: 'capture', in: 'freeze' },
    { to: 'env', in: 'hit' },
    { to: 'm', in: 'go' },
  ])
    assert.match(refusal(l, { from: 'e', out: 'trigger', ...c }), /nothing else/, c.to);
  for (const c of [
    { from: 'button', out: 'trigger' },
    { from: 'm', out: 'done' },
  ])
    assert.match(refusal(l, { to: 'a', in: 'do', ...c }), /nothing else/, c.from);
  assert.match(
    refusal({ panes: [...l.panes, card('n.a', 'act')], cables: [] }, { ...cord, to: 'n.a' }),
    /board of its own/,
  );
});
test('a board that is sent with such a cord loses it, whoever sent it', () => {
  const l = migrate({
    v: LAYOUT_VERSION,
    panes: [...pair().panes, card('ai', 'ai'), card('b', 'button')],
    cables: [cord, { ...cord, to: 'ai', in: 'run' }, { from: 'b', out: 'trigger', to: 'a', in: 'do' }],
  });
  assert.deepEqual(l.cables, [cord]);
});
test('only known settings are kept, and none that is usual', () => {
  assert.deepEqual(happenOf({ app: 'happen', when: 'keys', mark: 9 }), {});
  assert.deepEqual(happenOf({ app: 'happen', when: 'zoom', mark: 99, way: 'in', also: true }), {
    when: 'zoom',
    mark: 2,
    way: 'in',
  });
  assert.deepEqual(happenOf({ app: 'act', does: 'delete', goes: 'x' }), {});
  assert.deepEqual(happenOf({ app: 'act', does: 'full', goes: 'x' }), { does: 'full' });
  assert.deepEqual(happenOf({ app: 'act', does: 'board', goes: 'b-1' }), { does: 'board', goes: 'b-1' });
  assert.deepEqual(happenOf({ app: 'note', when: 'zoom' }), {});
});
test('a page from before these cards keeps what they are set to, their wait and their cords', () => {
  const stored = migrate({ v: LAYOUT_VERSION, ...pair({ when: 'zoom', wait: true }, { does: 'full' }) }),
    sent = { v: 49, panes: [card('e', 'happen'), card('a', 'act')], cables: [] },
    l = migrate(keepLook(sent, stored));
  assert.deepEqual([l.panes[0].when, l.panes[0].wait, l.panes[1].does, l.cables], ['zoom', true, 'full', [cord]]);
});
test('a copy and an older version wait for Start, and go to the copy of the card', () => {
  let n = 0;
  const l = { ...pair({}, { does: 'card', goes: 'x' }) };
  l.panes.push(card('x', 'note'));
  const c = copyOf(l, ['e', 'a', 'x'], () => `n${n++}`);
  assert.deepEqual(
    c.panes.map((p) => p.wait),
    [true, true, undefined],
  );
  assert.equal(c.panes[1].goes, 'n2');
  assert.deepEqual(
    askAgain(l).panes.map((p) => p.wait),
    [true, true, undefined],
  );
  assert.equal(askAgain({ panes: [card('x', 'note')] }).panes[0].wait, undefined);
});
test('what goes off, and what waits, is passed by or is set to something else does not', () => {
  assert.deepEqual(setOffBy(pair(), 'middle'), [{ happen: 'e', act: 'a' }]);
  assert.deepEqual(setOffBy(pair(), 'open'), []);
  for (const x of [pair({ wait: true }), pair({}, { wait: true }), pair({ off: true }), { ...pair(), cables: [] }])
    assert.deepEqual(setOffBy(x, 'middle'), []);
  assert.ok(instead(pair()));
  assert.ok(!instead(pair({ also: true })));
  assert.ok(!instead(pair({ wait: true })));
  assert.deepEqual(promises(pair({ when: 'open' }, { does: 'full' })), [
    'When you open this board, the zoom goes to 100%',
  ]);
  assert.deepEqual(
    promises(pair({ when: 'zoom' }, { does: 'board', goes: 'b' }), (_, id) => (id === 'b' ? 'Red' : '')),
    ['When you zoom past the mark at 50%, the board “Red” opens'],
  );
  assert.ok(
    Object.values(HAPPENS).every((x) => x.label && x.says) && Object.values(DOES).every((x) => x.label && x.says),
  );
});
test('a zoom passes the mark once, each way it asks for', () => {
  const p = (way) => ({ mark: 0.5, way });
  assert.ok(passes(p(), { from: 0.4, to: 0.6 }) && passes(p(), { from: 0.6, to: 0.4 }));
  assert.ok(!passes(p(), { from: 0.6, to: 0.9 }) && !passes(p(), { from: 0.5, to: 0.5 }));
  assert.ok(passes(p('in'), { from: 0.4, to: 0.5 }) && !passes(p('in'), { from: 0.6, to: 0.4 }));
  assert.ok(!passes(p('out'), { from: 0.4, to: 0.6 }));
});
test('at most two actions a second, and light, dark and sounds once in two', () => {
  let t = 0;
  const pace = makePace(() => t);
  assert.ok(pace.act('whole'));
  t = 400;
  assert.ok(!pace.act('full'));
  t = 500;
  assert.ok(pace.act('full'));
  assert.ok(pace.act('theme'));
  t = 2400;
  assert.ok(!pace.act('theme'));
  assert.ok(pace.act('sound'));
  t = 2500;
  assert.ok(pace.act('theme'));
});
test('only what the page saw a hand do is fresh, and a zoom from inside a card is doubted', () => {
  let t = 5000;
  const on = {},
    h = makeHand({
      page: {
        addEventListener: (k, f) => {
          on[k] = f;
        },
      },
      now: () => t,
    });
  assert.ok(!h.fresh());
  on.pointerdown({ isTrusted: false });
  assert.ok(!h.fresh());
  on.wheel({ isTrusted: true });
  assert.ok(h.fresh() && !h.doubted());
  h.turned();
  assert.ok(h.doubted());
  t += FRESH;
  assert.ok(!h.fresh() && !h.doubted());
});

/** The two cards on a page with a clock of its own. */
function desk(e = {}, a = {}) {
  let t = 10_000,
    all = [];
  const on = {},
    ran = [],
    shields = [],
    d = { layout: pair(e, a), why: '', safe: false, stage: {}, ms: 480 };
  const later = (fn, ms) => {
    const x = { fn, at: t + ms };
    all.push(x);
    return x;
  };
  globalThis.clearTimeout = ((real) => (x) => {
    if (x?.fn) all = all.filter((y) => y !== x);
    else real(x);
  })(globalThis.clearTimeout);
  const h = makeHappen(
    { el: () => ({}), iconButton: () => ({}) },
    {
      pane: (id) => d.layout.panes.find((p) => p.id === id),
      layout: () => d.layout,
      save() {},
      cards: () => [],
      boards: () => [],
      off: () => (d.safe ? 'Off in safe mode' : d.dev === false ? 'Needs Developer mode' : ''),
      phone: () => false,
      onBoard: (n) => n === d.stage,
      shield: (x) => shields.push(x),
      unfit: () => d.why,
      run: (does) => {
        ran.push(does);
        d.during?.();
        return d.ms;
      },
    },
    {
      page: {
        addEventListener: (k, f) => {
          on[k] = f;
        },
      },
      now: () => t,
      later,
    },
  );
  const pass = (ms) => {
    for (const end = t + ms; ;) {
      const x = all.filter((y) => y.at <= end).sort((p, q) => p.at - q.at)[0];
      if (!x) {
        t = end;
        return;
      }
      all = all.filter((y) => y !== x);
      t = Math.max(t, x.at);
      x.fn();
    }
  };
  const press = (target = d.stage) => {
    let stopped = false;
    on.pointerdown({
      target,
      preventDefault() {},
      stopImmediatePropagation() {
        stopped = true;
      },
    });
    return stopped;
  };
  return { d, h, ran, shields, pass, press };
}
test('a double middle click shows the whole board, and presses do nothing until it has come to rest', () => {
  const x = desk();
  assert.ok(!x.press());
  x.h.happened('middle');
  assert.deepEqual(x.ran, []);
  x.pass(1);
  assert.deepEqual(x.ran, ['whole']);
  assert.ok(x.press());
  assert.ok(!x.press({}), 'the bars go on working');
  x.pass(480 + REST - 10);
  assert.ok(x.press());
  x.pass(20);
  assert.ok(!x.press());
  assert.deepEqual(x.shields, [true, false]);
});
test('what an action does is no event, so no two cards keep each other going', () => {
  const x = desk({ when: 'open' }, { does: 'board', goes: 'b' });
  x.d.during = () => x.h.happened('open');
  x.h.happened('open');
  x.pass(5000);
  assert.deepEqual(x.ran, ['board']);
  const z = desk({ when: 'zoom' }, { does: 'full' });
  z.d.during = () => z.h.zoomed(0.3, 1);
  z.h.zoomed(1, 0.8);
  z.pass(100);
  z.h.zoomed(0.8, 0.3);
  z.pass(5000);
  assert.deepEqual(z.ran, ['full']);
});
test('it is skipped, and not done later, at a wrong moment, in safe mode, while it waits and once the cord is out', () => {
  const x = desk();
  x.d.why = 'Skipped';
  x.h.happened('middle');
  x.pass(10);
  x.d.why = '';
  x.pass(5000);
  assert.deepEqual(x.ran, []);
  x.d.safe = true;
  x.h.happened('middle');
  x.pass(10);
  assert.equal(x.h.act('a'), false);
  x.d.safe = false;
  x.d.dev = false;
  x.h.happened('middle');
  x.pass(10);
  assert.equal(x.h.act('a'), false, 'nothing without developer mode');
  x.d.dev = true;
  x.h.happened('middle');
  x.d.layout = { ...x.d.layout, cables: [] };
  x.pass(10);
  assert.deepEqual(x.ran, []);
  const w = desk({ wait: true }, { wait: true });
  w.h.happened('middle');
  w.pass(10);
  assert.equal(w.h.act('a'), false);
  assert.deepEqual(w.ran, []);
});
test('an agent can’t place, set or plug in either card, and going back to an older version asks again', () => {
  let at = Date.UTC(2026, 11, 25);
  const E = 'fran@example.com',
    db = new DatabaseSync(':memory:'),
    desk = makeDesk({ db, now: () => at }),
    made = makeMade({ db, desk, now: () => at });
  desk.list(E);
  const save = (layout) => {
      const b = desk.list(E)[0],
        r = desk.put(E, b.id, { ...b, layout: { ...b.layout, ...layout } });
      assert.equal(r.status, 200, r.error);
    },
    now = () => desk.list(E)[0].layout;
  const tool = (name, args) => {
      try {
        return made.tool(E, name, args);
      } catch (e) {
        return { status: 400, message: e.message };
      }
    },
    no = (r) => assert.ok(r.message || r.error || r.status >= 400, JSON.stringify(r));
  save(pair());
  save(pair({}, { does: 'full' }));
  assert.ok(!now().panes.some((p) => p.wait));
  for (const kind of ['happen', 'act']) no(tool('board_add_card', { kind, board: 'desk' }));
  assert.match(JSON.stringify(tool('board_cords', { board: 'desk', plug: [cord] })), /Only Fran plugs in a Desk event/);
  no(tool('board_set_card', { board: 'desk', card: 'a', on: true }));
  assert.equal(now().panes[1].does, 'full');
  const n = desk.history.list(E, 'desk').versions.at(-1).n;
  at += 24 * 3600_000;
  save({ panes: [], cables: [] });
  const r = desk.goBack(E, 'desk', n);
  assert.equal(r.status, 200, r.error);
  assert.deepEqual(
    now().panes.map((p) => [p.id, p.wait]),
    [
      ['e', true],
      ['a', true],
    ],
  );
});

test('the desk hands every pinch from a custom card on through hand.turned, so that its zoom never counts as a person’s', () => {
  const code = wholeDesk().replaceAll('desk.', ''); // the parts read what the desk sets as desk.name
  const all = code.match(/pinch\.fromCard\b/g) || [],
    told = code.match(/hand\?\.turned\(\); pinch\.fromCard\(/g) || [];
  assert.ok(all.length > 0);
  assert.equal(told.length, all.length, 'a card’s pinch reaches the board without hand.turned()');
  assert.match(code, /!hand\?\.doubted\(\)\) didIt\('zoom'/);
  assert.match(code, /!hand\?\.fresh\(\)\) return;/);
});

test('without developer mode the desk doesn’t offer the two cards, hear of anything for them, or ask about them', () => {
  const code = wholeDesk().replaceAll('desk.', '');
  assert.match(
    code,
    /const hooksOff = \(\) => \(safe\.on\(\) \? '[^']+' : devOn\(\) \? '' : 'Needs Developer mode'\);/,
  );
  assert.match(code, /\.\.\.\(!devOn\(\) \? \[\] : \[plain\('desk', 'happen'/);
  assert.match(code, /function didIt\([^)]*\) \{ if \(hooksOff\(\)\) return;/);
  assert.match(code, /if \(hooksOff\(\) \|\| !instead\(/);
  assert.match(code, /p\.wait && \(devOn\(\) \|\| !isDeskCard\(p\)\)/);
  assert.match(code, /off: hooksOff,/);
});
