// Back and forward on the desk (desk/boards/going.js), run against a small stand-in for the desk. The rules by themselves are in places.test.js.
import test from 'node:test';
import assert from 'node:assert/strict';
import { makeGoing } from '../../desk/boards/going.js';

const card = (id, x = 0, more = {}) => ({ id, app: 'note', x, y: 0, w: 200, h: 100, open: false, ...more });

/** Two boards of cards, and a desk that does as it's told. did: what it was told, in order. pass(ms): that much time goes by. */
function desk(t, { kept = '', current = 'a' } = {}) {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  let time = 0;
  t.mock.method(performance, 'now', () => time);
  const page = new EventTarget(),
    win = new EventTarget(),
    classes = new Set(),
    had = { document: globalThis.document, addEventListener: globalThis.addEventListener };
  page.body = { classList: { contains: (c) => classes.has(c) } };
  page.querySelector = () => null;
  page.activeElement = null;
  globalThis.document = page;
  globalThis.addEventListener = win.addEventListener.bind(win);
  t.after(() => Object.assign(globalThis, had));
  const boards = [
    ['a', 'Main', [card('one'), card('two', 300), card('three', 5000)]],
    ['b', 'Glow', [card('x')]],
  ].map(([id, name, panes]) => ({ id, name, layout: { panes, cables: [], camera: { x: 0, y: 0, scale: 1 } } }));
  const is = {
      current,
      full: null,
      deck: '',
      chosen: new Set(),
      traced: null,
      around: false,
      stepping: false,
      phone: false,
      fixed: false,
    },
    did = [],
    nodes = new Map(),
    store = { text: kept };
  const its = (id) => boards.find((b) => b.id === id),
    board = () => {
      const b = its(is.current);
      return b && { ...b, layout: b.layout, inside: '' };
    },
    pane = (id) => board()?.layout.panes.find((p) => p.id === id);
  const node = (id) => {
    if (!pane(id)) return undefined;
    if (!nodes.has(id)) {
      const on = new Set();
      nodes.set(id, {
        classList: { add: (c) => on.add(c), remove: (c) => on.delete(c), contains: (c) => on.has(c) },
        scrollIntoView: () => did.push(`scroll ${id}`),
      });
    }
    return nodes.get(id);
  };
  const arrows = [0, 1].map(() => ({
    disabled: true,
    title: '',
    label: '',
    setAttribute(_, says) {
      this.label = says;
    },
  }));
  const going = makeGoing({
    board,
    its,
    pane,
    standsFor: (id) => (pane(id) ? id : ''),
    node,
    size: () => ({ width: 1000, height: 600 }),
    title: (p) => `Card ${p.id}`,
    icon: () => 'note',
    plain: 'board',
    phone: () => is.phone,
    still: () => true,
    full: () => is.full,
    deck: () => is.deck,
    chosen: () => is.chosen,
    traced: () => is.traced,
    around: () => is.around,
    stepping: () => is.stepping,
    fixed: () => is.fixed,
    hasCords: () => true,
    typesIn: (n) => !!n?.field,
    arrows: () => arrows,
    unfill: () => {
      is.full = null;
      did.push('unfill');
    },
    closeDeck: () => {
      is.deck = '';
    },
    leaveAround: () => {
      is.around = false;
      did.push('leave');
    },
    open: (id) => {
      is.current = id;
      did.push(`open ${id}`);
    },
    goIn: async () => {},
    letGo: () => {
      is.chosen.clear();
      is.traced = null;
    },
    fly: (id) => did.push(`fly ${id}`),
    look: (cam, atOnce) => {
      board().layout.camera = cam;
      did.push(`look ${cam.x}${atOnce ? ' at once' : ''}`);
    },
    lift: (id) => did.push(`lift ${id}`),
    trace: (id) => {
      is.traced = { id };
    },
    choose: (id) => is.chosen.add(id),
    fill: (id) => {
      is.full = { id, cam: board().layout.camera };
      did.push(`fill ${id}`);
    },
  });
  const pass = (ms) => {
    time += ms;
    t.mock.timers.tick(ms);
  };
  const target = (id, more = {}) => ({ closest: (q) => (q === '.pane' && id ? { dataset: { id } } : null), ...more });
  const fire = (on, type, more = {}) => {
    const e = new Event(type, { cancelable: true });
    for (const [k, value] of Object.entries(more)) Object.defineProperty(e, k, { value });
    on.dispatchEvent(e);
    return e;
  };
  /** A press on a card, and staying there. */
  const at = (id, stay = 1000) => {
    fire(page, 'pointerdown', { button: 0, target: target(id) });
    pass(1);
    pass(stay);
  };
  const look = (x) => {
    board().layout.camera = { x, y: 0, scale: 1 };
    going.placed();
    pass(1);
  };
  const open = (id) => {
    is.current = id;
    going.placed();
    pass(1);
  };
  going.start({
    get: () => store.text,
    set: (text) => {
      store.text = text;
    },
  });
  going.wire();
  going.placed();
  pass(1);
  return {
    going,
    is,
    did,
    boards,
    arrows,
    classes,
    page,
    win,
    store,
    pass,
    target,
    fire,
    at,
    look,
    open,
    node,
    says: () => arrows.map((b) => b.label),
  };
}

test('the arrows say where they lead, and can’t be pressed when that’s nowhere', (t) => {
  const d = desk(t);
  assert.deepEqual(
    [d.says(), d.arrows.map((b) => b.disabled)],
    [
      ['Nothing to go back to', 'Nothing to go forward to'],
      [true, true],
    ],
  );
  d.at('one');
  d.at('two');
  d.open('b');
  assert.deepEqual([d.says()[0], d.arrows[0].disabled], ['Back to “Card two” on Main', false]);
  assert.match(d.arrows[0].title, /Ctrl or ⌘ and \[/);
});

test('going back brings the board, the view and the card, and forward goes on again', async (t) => {
  const d = desk(t);
  d.at('one');
  d.look(40);
  d.at('two');
  d.open('b');
  await d.going.go(-1);
  assert.deepEqual([d.is.current, d.did], ['a', ['open a', 'look 40 at once', 'lift two']]);
  assert.ok(d.node('two').classList.contains('came-to'));
  d.pass(1600);
  assert.ok(!d.node('two').classList.contains('came-to'), 'only for a moment');
  await d.going.go(-1);
  assert.equal(d.says()[1], 'Forward to “Card two”');
  await d.going.go(1);
  await d.going.go(1);
  assert.equal(d.is.current, 'b');
});

test('a card counts once they stay at it, or at once when they work it', (t) => {
  const d = desk(t);
  d.at('one');
  d.at('two', 200);
  d.at('three');
  assert.deepEqual(
    d.going.menu(-1).items.map((x) => x.label),
    ['“Card one”'],
  );
  d.at('two', 50);
  d.fire(d.page, 'input', { target: d.target('two') });
  d.at('one');
  assert.deepEqual(
    d.going.menu(-1).items.map((x) => x.label),
    ['“Card two”', '“Card three”', '“Card one”'],
  );
});

test('a chosen or traced card is so again, but not on a locked board', async (t) => {
  const d = desk(t);
  d.is.chosen.add('one');
  d.at('one');
  d.is.chosen.clear();
  d.is.traced = { id: 'two' };
  d.at('two');
  d.is.traced = null;
  d.open('b');
  await d.going.go(-1);
  assert.equal(d.is.traced?.id, 'two');
  await d.going.go(-1);
  assert.deepEqual([[...d.is.chosen], d.is.traced], [['one'], null]);
  await d.going.go(1);
  d.is.fixed = true;
  await d.going.go(-1);
  assert.deepEqual([...d.is.chosen], []);
});

test('a card that has moved out of its view is flown to, and one that’s gone is passed over', async (t) => {
  const d = desk(t),
    main = d.boards[0].layout;
  d.at('one');
  d.at('two');
  d.open('b');
  main.panes[1].x = 9000;
  await d.going.go(-1);
  assert.ok(d.did.includes('fly two'));
  d.open('b');
  main.panes.splice(1, 1);
  d.did.length = 0;
  await d.going.go(-1);
  assert.ok(d.did.includes('lift one'));
});

test('a card that filled the window fills it again', async (t) => {
  const d = desk(t);
  d.at('one');
  d.is.full = { id: 'one', cam: { x: 0, y: 0, scale: 1 } };
  d.going.placed();
  d.pass(1);
  await d.going.go(-1);
  assert.equal(d.is.full, null);
  await d.going.go(1);
  assert.deepEqual([d.is.full.id, d.did.slice(-1)], ['one', ['fill one']]);
});

test('the keys and a mouse’s side buttons go, and are kept from the browser', async (t) => {
  const d = desk(t),
    on = () => d.is.current,
    soon = () =>
      new Promise((r) => {
        setImmediate(r);
      });
  const key = async (more) => {
    const e = d.fire(d.page, 'keydown', { target: d.target(''), ...more });
    await soon();
    return e.defaultPrevented;
  };
  d.at('one');
  d.open('b');
  assert.deepEqual([await key({ key: '[', ctrlKey: true }), on()], [true, 'a']);
  assert.deepEqual([await key({ key: ']', metaKey: true }), on()], [true, 'b']);
  assert.deepEqual(
    [await key({ key: 'ArrowLeft', altKey: true, target: d.target('', { field: true }) }), on()],
    [false, 'b'],
    'by words, in a field',
  );
  assert.deepEqual([await key({ key: '[', ctrlKey: true, shiftKey: true }), on()], [false, 'b']);
  assert.deepEqual(
    [await key({ key: '[', ctrlKey: true, repeat: true }), on()],
    [true, 'b'],
    'held down, it goes once',
  );
  assert.deepEqual([await key({ key: 'ArrowLeft', altKey: true }), on()], [true, 'a']);
  assert.ok(d.fire(d.win, 'mousedown', { button: 4 }).defaultPrevented);
  assert.equal(on(), 'a');
  d.fire(d.win, 'mouseup', { button: 4 });
  await soon();
  assert.equal(on(), 'b');
});

test('it stays put during an undo, a drag or a tour, and before there’s anything kept', async (t) => {
  const d = desk(t);
  d.at('one');
  d.open('b');
  d.is.stepping = true;
  await d.going.go(-1);
  d.is.stepping = false;
  d.classes.add('dragging');
  await d.going.go(-1);
  d.classes.clear();
  assert.equal(d.is.current, 'b');
  d.classes.add('guided');
  d.open('a');
  d.classes.clear();
  d.open('b');
  assert.deepEqual(d.going.menu(-1).items.length, 1, 'what a tour showed is no place');
  const none = makeGoing({});
  none.placed();
  none.note();
  await none.go(-1);
  assert.deepEqual([none.items(), none.menu(-1)], [[], null]);
});

test('from all the boards, the first step back is to the board they came from', async (t) => {
  const d = desk(t);
  d.at('one');
  d.is.around = true;
  await d.going.go(-1);
  assert.deepEqual([d.is.around, d.is.current, d.did[0]], [false, 'a', 'leave']);
});

test('the places outlast a reload', (t) => {
  const first = desk(t);
  first.at('one');
  first.open('b');
  first.fire(first.win, 'pagehide');
  t.mock.reset();
  const again = desk(t, { kept: first.store.text, current: 'b' });
  assert.equal(again.says()[0], 'Back to “Card one” on Main');
});
