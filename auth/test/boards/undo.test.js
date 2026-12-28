// Undo and redo (desk/boards/undo.js), and what's kept beside a card that was closed (src/boards/desk.js).
import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { asksFor, difference, inWords, makeSteps, takeBack } from '../../desk/boards/undo.js';
import { makeDesk } from '../../src/boards/desk.js';
import { makePatches } from '../../src/cards/patches.js';
import { wordsBack, wordsOf, wordsTurned } from '../../desk/boards/written.js';
import { stillFits, valueOf, wayBack, withChanges } from '../../desk/cards/rows.js';

const pane = (id, app = 'slider', more = {}) => ({ id, app, x: 0, y: 0, w: 288, h: 168, ...more });
const cord = (from, to) => ({ from, out: 'value', to, in: 'amount' });
const doc = (panes, cables = [], more = {}) => ({
  name: 'B',
  layout: { panes, cables, deck: panes.map((p) => p.id), ...more },
});
const change = (d, fn) => {
  const n = structuredClone(d);
  fn(n.layout, n);
  return n;
};
const get = (d, id) => d.layout.panes.find((p) => p.id === id);

test('taking a change back gives the board as it was, whatever it was', () => {
  const a = doc(
    [pane('a', 'slider', { value: 0.2 }), pane('b', 'filter', { filter: { kind: 'hue', amount: 0.5 } }), pane('c')],
    [cord('a', 'b')],
  );
  const all = {
    moved: (l) => Object.assign(l.panes[0], { x: 48, y: 24 }),
    resized: (l) => {
      l.panes[1].w = 400;
    },
    slid: (l) => {
      l.panes[0].value = 0.9;
    },
    closed: (l) => {
      l.panes = l.panes.filter((p) => p.id !== 'b');
      l.cables = [];
      l.deck = ['a', 'c'];
    },
    added: (l) => {
      l.panes.push(pane('n'));
      l.deck.push('n');
    },
    unplugged: (l) => {
      l.cables = [];
    },
    plugged: (l) => l.cables.push(cord('c', 'b')),
    wireless: (l) => {
      l.cables[0].wireless = true;
    },
    folded: (l) => {
      l.panes.push(pane('f', 'folder'));
      l.deck.push('f');
      l.panes[0].folder = l.panes[1].folder = 'f';
    },
    collapsed: (l) => {
      l.panes[2].collapsed = true;
    },
    colour: (l) => {
      l.colour = 'red';
    },
    renamed: (l, n) => {
      n.name = 'C';
    },
  };
  const sorted = (d) => ({
    ...d,
    layout: {
      ...d.layout,
      panes: [...d.layout.panes].sort((x, y) => (x.id < y.id ? -1 : 1)),
      deck: [...d.layout.deck].sort(),
    },
  });
  for (const [what, fn] of Object.entries(all)) {
    const b = change(a, fn),
      back = takeBack(difference(a, b), b);
    assert.deepEqual(sorted(back.doc), sorted(a), what);
    assert.equal(back.kept, 0, what);
    assert.deepEqual(sorted(takeBack(difference(b, back.doc), back.doc).doc), sorted(b), `${what}, and again`);
  }
});

test('what somebody else did since stays, and is said', () => {
  const a = doc([pane('a', 'slider', { value: 0.2 }), pane('b', 'filter')]),
    moved = change(a, (l) => Object.assign(l.panes[0], { x: 48, y: 48 })),
    d = difference(a, moved);
  let r = takeBack(
    d,
    change(moved, (l) => {
      l.panes[0].y = 96;
      l.panes[0].value = 0.7;
    }),
  );
  assert.deepEqual(
    [get(r.doc, 'a').x, get(r.doc, 'a').y, r.ids.size],
    [48, 96, 0],
    'moved again: not half of it goes back',
  );
  assert.ok(r.kept);
  r = takeBack(
    d,
    change(moved, (l) => {
      l.panes[0].value = 0.7;
    }),
  );
  assert.deepEqual(
    [get(r.doc, 'a').x, get(r.doc, 'a').value, r.kept],
    [0, 0.7, 0],
    'another field of the same card stays',
  );
  const made = change(a, (l) => l.panes.push(pane('n'))),
    add = difference(a, made);
  assert.ok(
    !get(
      takeBack(
        add,
        change(made, (l) => {
          get({ layout: l }, 'n').x = 500;
        }),
      ).doc,
      'n',
    ),
    'only moved: it goes',
  );
  for (const since of [
    (l) => {
      get({ layout: l }, 'n').value = 1;
    },
    (l) => l.cables.push(cord('n', 'b')),
  ]) {
    r = takeBack(add, change(made, since));
    assert.ok(get(r.doc, 'n'));
    assert.equal(r.kept, 1);
  }
  assert.ok(
    takeBack(
      difference(
        a,
        change(a, (l) => {
          l.panes[0].value = 1;
        }),
      ),
      change(a, (l) => {
        l.panes.shift();
      }),
    ).kept,
    'closed elsewhere',
  );
});

test('undo starts nothing: a card comes back off, without what lets it run by itself, and still waiting for Start', () => {
  const a = doc([
      pane('t', 'timer', { on: true, every: 60 }),
      pane('s', 'ai', { alone: true, auto: true, wait: true, who: 'client', title: 'Hi' }),
    ]),
    none = change(a, (l) => {
      l.panes = [];
    });
  const { doc: r } = takeBack(difference(a, none), none);
  assert.deepEqual(get(r, 't'), pane('t', 'timer', { every: 60 }));
  assert.deepEqual(get(r, 's'), pane('s', 'ai', { wait: true, who: 'client', title: 'Hi' }));
  for (const k of ['on', 'alone', 'auto', 'wait'])
    assert.equal(
      difference(
        a,
        change(a, (l) => {
          for (const p of l.panes) delete p[k];
        }),
      ),
      null,
      k,
    );
  assert.equal(
    difference(doc([pane('n', 'note', { title: 'x' })]), doc([pane('n', 'note', { title: 'y' })])),
    null,
    'a note’s own title',
  );
  assert.ok(
    difference(doc([pane('n', 'folder', { title: 'x' })]), doc([pane('n', 'folder', { title: 'y' })])),
    'a folder’s name is hers',
  );
});

test('cords come back only where they still fit, and cards only where they can', () => {
  const a = doc([pane('a'), pane('b', 'filter')], [cord('a', 'b')]),
    none = change(a, (l) => {
      l.panes.shift();
      l.cables = [];
    }),
    d = difference(a, none);
  let r = takeBack(d, none, { may: () => false });
  assert.equal(r.doc.layout.cables.length, 0);
  assert.ok(get(r.doc, 'a'));
  assert.equal(r.kept, 1);
  r = takeBack(d, none, { back: () => 'moved' });
  assert.equal(r.blocked, 'moved');
  assert.equal(r.doc, none);
  r = takeBack(d, none, { back: () => 'gone' });
  assert.ok(!get(r.doc, 'a'));
  assert.equal(r.doc.layout.cables.length, 0);
  assert.equal(takeBack(d, none, { room: 1 }).blocked, 'room');
  assert.deepEqual([...asksFor(d)].sort(), ['a', 'b']);
  assert.equal(
    asksFor(
      difference(
        a,
        change(a, (l) => {
          l.panes[0].x = 9;
        }),
      ),
    ).size,
    0,
    'moving asks for no check',
  );
});

test('borders, stack fronts and controls: looks ask for no check, a new word about a card on a front does, and each is said in words', () => {
  const nameOf = (id) => id.toUpperCase(),
    front = (...pieces) => [{ pieces }],
    dial = (more = {}) => ({ card: 'b', control: 'at-peak', type: 'number', ...more });
  const a = doc([pane('b', 'tone', { folder: 'f' }), pane('a'), pane('f', 'folder', { front: front({ card: 'b' }) })]);
  const edged = change(a, (l) => Object.assign(l.panes[1], { edge: 'thick', edgeColour: 'red' })),
    e = difference(a, edged);
  assert.equal(asksFor(e).size, 0);
  assert.equal(inWords(e, nameOf), 'changed how “A” looks');
  assert.equal(get(takeBack(e, edged).doc, 'a').edge, undefined);
  assert.deepEqual([...takeBack(e, edged).redraw], [], 'a border draws no card again');
  assert.equal(
    get(
      takeBack(
        e,
        change(edged, (l) => {
          l.panes[1].edgeColour = 'blue';
        }),
      ).doc,
      'a',
    ).edge,
    'thick',
    'not half of a border',
  );
  // Taking a piece off a front needs no check. Putting it back says something of its card, so it does, and so does a stack that comes back with it.
  const off = change(a, (l) => {
      l.panes[2].front = front({ card: 'a' });
    }),
    f = difference(a, off);
  assert.deepEqual([...asksFor(f)], ['b']);
  assert.deepEqual([...asksFor(difference(off, a))], ['a']);
  assert.equal(inWords(f, nameOf), 'changed what “F” shows');
  assert.deepEqual(
    [
      ...asksFor(
        difference(
          a,
          change(a, (l) => {
            l.panes[2].front = front({ card: 'b', w: 200 });
          }),
        ),
      ),
    ],
    [],
    'wider is no change',
  );
  const named = change(a, (l) => {
      l.panes[2].front = front(dial({ name: 'Tone' }));
    }),
    renamed = change(named, (l) => {
      l.panes[2].front = front(dial({ name: 'Other' }));
    });
  assert.deepEqual([...asksFor(difference(named, renamed))], ['b']);
  assert.ok(
    asksFor(
      difference(
        a,
        change(a, (l) => {
          l.panes.pop();
          delete l.panes[0].folder;
        }),
      ),
    ).has('b'),
  );
  // A cord into a control: the control goes with it, and the card isn't drawn again.
  const into = change(a, (l) => {
      l.panes[0].controls = [{ name: 'at-peak', type: 'number', label: 'Peak' }];
      l.cables.push({ from: 'a', out: 'value', to: 'b', in: 'at-peak' });
    }),
    c = difference(a, into),
    back = takeBack(c, into);
  assert.equal(inWords(c, nameOf), 'plugged “A” into “B”');
  assert.equal(inWords(difference(into, a), nameOf), 'unplugged “A” from “B”');
  assert.deepEqual(
    [get(back.doc, 'b').controls, back.doc.layout.cables.length, back.kept, [...back.redraw]],
    [undefined, 0, 0, []],
  );
  assert.ok(asksFor(c).has('b'));
  let seen = null;
  const again = takeBack(difference(into, back.doc), back.doc, {
    may: (l) => {
      seen = l.panes.find((p) => p.id === 'b').controls;
      return true;
    },
  });
  assert.equal(again.doc.layout.cables.length, 1);
  assert.equal(seen?.[0].name, 'at-peak', 'the control is there when its cord is asked about');
  assert.equal(
    difference(doc([pane('v', 'shot', { title: 'x' })]), doc([pane('v', 'shot', { title: 'y' })])),
    null,
    'a Video card’s name is how its prompt begins',
  );
});

test('steps: one press is one, a slide is one, moves are each their own; a new one ends redo; they outlast a reload', async () => {
  let t = 1e12,
    kept = null;
  const keep = {
      get: () => kept,
      set: (x) => {
        kept = x;
      },
    },
    b = { id: 'b', ...doc([pane('a', 'slider', { value: 0 }), pane('c')]) },
    here = new Set(['b']),
    tick = () => new Promise((r) => setTimeout(r, 2));
  const s = makeSteps({ now: () => t, keep });
  s.know(b);
  const says = (parts) => inWords(parts[0].d, (id) => id.toUpperCase()),
    did = async (fn) => {
      fn(b.layout);
      s.note([b], says);
      await tick();
    },
    count = () => JSON.parse(kept).done.length;
  s.pressed();
  for (const v of [0.1, 0.2, 0.3]) {
    t += 3000;
    await did((l) => {
      l.panes[0].value = v;
    });
  }
  assert.equal(count(), 1, 'one slide, however slow');
  const back = takeBack(s.top(here).parts[0].d, b);
  assert.equal(get(back.doc, 'a').value, 0);
  s.pressed();
  t += 3000;
  await did((l) => {
    l.panes[0].value = 0.5;
  });
  assert.equal(count(), 2);
  for (const x of [24, 48]) {
    s.pressed();
    await did((l) => {
      l.panes[0].x = x;
    });
  }
  assert.equal(count(), 4);
  assert.equal(s.top(here).says, 'moved “A”');
  b.layout.panes.pop();
  s.note([b], says);
  b.layout.panes.pop();
  s.note([b], says);
  await tick();
  assert.equal(count(), 5);
  assert.equal(s.top(here).says, 'closed 2 cards');
  b.layout.camera = { x: 5 };
  assert.equal(s.note([b], says), false, 'looking elsewhere is no step');
  const top = s.top(here),
    r = takeBack(top.parts[0].d, b),
    other = difference(b, r.doc);
  Object.assign(b, r.doc);
  s.know(b);
  s.took(top, { parts: [{ id: 'b', d: other }], says: top.says });
  assert.equal(s.top(here, true).says, 'closed 2 cards');
  assert.equal(s.top(new Set(['x'])), null, 'another board’s steps aren’t offered');
  const again = makeSteps({ now: () => t, keep });
  again.know(b);
  assert.equal(again.top(here, true).says, 'closed 2 cards');
  assert.equal(again.top(here).says, 'moved “A”');
  await did((l) => {
    l.panes[0].x = 7;
  });
  assert.equal(s.top(here, true), null);
  t += 13 * 3600e3;
  assert.equal(s.top(here), null, 'and not for ever');
});

test('what a new card is filled with belongs to making it, and others’ changes to nobody', async () => {
  const b = { id: 'b', ...doc([]) },
    here = new Set(['b']),
    s = makeSteps(),
    says = (p) => inWords(p[0].d, (id) => id),
    tick = () => new Promise((r) => setTimeout(r, 2));
  s.know(b);
  b.layout.panes.push(pane('f', 'file'));
  s.note([b], says);
  await tick();
  Object.assign(b.layout.panes[0], { piece: 'abcd', title: 'x.pdf', file: 'pdf' });
  s.note([b], says);
  assert.equal(s.top(here).says, 'added “f”');
  assert.equal(takeBack(s.top(here).parts[0].d, b).doc.layout.panes.length, 0);
  b.layout.panes.push(pane('g'));
  s.know(b);
  assert.equal(s.top(here).says, 'added “f”');
  b.layout.panes.push(pane('h'));
  s.note([b], says);
  await tick();
  s.join();
  b.layout.panes[0].x = 1;
  s.note([b], says);
  const d = s.top(here).parts[0].d;
  assert.deepEqual([d.added.map((p) => p.id), d.set.map((x) => x.id)], [['h'], ['f']], 'what it was told to join');
});

test('what’s kept beside a card stays a day after it was closed, however old it is', () => {
  let t = 1e12;
  const db = new DatabaseSync(':memory:'),
    now = () => t,
    desk = makeDesk({ db, now }),
    kept = makePatches({ db, desk, now }),
    e = 'f@x',
    text = { files: { 'a.pd': '#N canvas 0 0 450 300 10;\n' } };
  const put = (panes) => {
    const b = desk.list(e)[0];
    assert.equal(desk.put(e, b.id, { ...b, layout: { ...b.layout, panes } }).status, 200);
  };
  put([pane('p1', 'pd'), pane('p2', 'pd')]);
  assert.equal(kept.put(e, 'p1', text).status, 200);
  t += 90 * 864e5;
  put([pane('p2', 'pd')]);
  assert.ok(desk.near(e).has('p1') && !desk.cardsOn(e).has('p1'));
  kept.put(e, 'p2', text);
  assert.equal(kept.get(e, 'p1').status, 200);
  put([pane('p1', 'pd'), pane('p2', 'pd')]);
  t += 2 * 864e5;
  assert.ok(desk.near(e).has('p1'));
  put([]);
  desk.closed.forget(e, 'desk', ['p1', 'p2']);
  assert.ok(desk.near(e).has('p1'), 'also when they took it out of the board’s closed cards');
  t += 2 * 864e5;
  assert.ok(!desk.near(e).has('p1'));
});

test('a cord into one slider of a card brings that slider with it, and leaves another’s alone', () => {
  const to = (n) => ({ from: 'a', out: 'level', to: 'b', in: `at-${n}` }),
    ctl = (n) => ({ name: `at-${n}`, type: 'number', label: n });
  const a = doc([pane('a'), pane('b', 'pads')]),
    b = change(a, (l) => {
      l.cables.push(to('x'));
      l.panes[1].controls = [ctl('x')];
    }),
    d = difference(a, b);
  assert.deepEqual(takeBack(d, b).doc, a);
  const both = change(b, (l) => {
      l.cables.push(to('y'));
      l.panes[1].controls.push(ctl('y'));
    }),
    r = takeBack(d, both);
  assert.deepEqual([r.kept, r.doc.layout.cables, get(r.doc, 'b').controls], [0, [to('y')], [ctl('y')]]);
  const again = takeBack(difference(both, r.doc), r.doc);
  assert.deepEqual([again.kept, again.doc.layout.cables.length, get(again.doc, 'b').controls.length], [0, 2, 2]);
});

test('a card’s border goes back with its colour', () => {
  const a = doc([pane('a')]),
    b = change(a, (l) => {
      Object.assign(l.panes[0], { edge: 'double', edgeColour: 'red' });
    }),
    d = difference(a, b);
  assert.equal(
    inWords(d, () => 'A'),
    'changed how “A” looks',
  );
  assert.equal(asksFor(d).size, 0);
  const since = change(b, (l) => {
    l.panes[0].edgeColour = 'blue';
  });
  assert.deepEqual(get(takeBack(d, since).doc, 'a'), get(since, 'a'));
});

const kept = (a, b) => {
  const words = wordsOf(a, b);
  return words && { words };
};
test('what was written goes back while it’s still as they left it, and not otherwise', () => {
  const was = { title: 'List', body: 'One\nTwo 🍚\nThree', tags: ['a'] },
    now = { title: 'List', body: 'One\nTwo 🍜 and more\nThree', tags: ['a', 'b'] },
    w = wordsOf(was, now);
  assert.deepEqual(Object.keys(w), ['body', 'tags']);
  assert.ok(w.body.now.length < 12, 'only what differs is kept');
  const tab = JSON.parse(JSON.stringify(w)); // as it's kept in the tab
  assert.deepEqual({ ...now, ...wordsBack(tab, now) }, was);
  assert.deepEqual({ ...was, ...wordsBack(wordsTurned(tab), was) }, now);
  assert.equal(wordsBack(tab, { ...now, body: `${now.body}!` }), null, 'somebody wrote in it since');
  assert.equal(wordsBack(tab, { ...now, tags: [] }), null);
  assert.ok(wordsBack(tab, { ...now, title: 'Other' }), 'the name isn’t part of this step');
  assert.equal(wordsOf(now, structuredClone(now)), null);
});

test('typing is one step until they stop, presses elsewhere or goes on long', () => {
  let t = 1e6;
  const s = makeSteps({ now: () => t }),
    here = new Set(['b']),
    about = { board: 'b', card: 'x', kind: 'ask' };
  const type = (a, b) => s.wrote(about, { ask: a }, { ask: b }, 'wrote in “X”', { keep: kept, typing: true }),
    text = () => s.top(here)?.words.words.ask;
  type('', 'a');
  t += 500;
  type('a', 'ab');
  assert.deepEqual([text().was, text().now], ['', 'ab']);
  t += 4000;
  type('ab', 'abc');
  assert.deepEqual([text().was, text().now], ['', 'c'], 'they stopped for a while');
  s.pressed();
  type('abc', 'abcd');
  assert.equal(text().now, 'd', 'they pressed somewhere');
  type('abcd', 'abc');
  assert.equal(text().now, 'c', 'typed and taken out again: no step');
  const step = s.top(here);
  s.took(step, { ...step });
  assert.equal(s.top(here, true).says, 'wrote in “X”');
  assert.equal(s.top(new Set(['other'])), null);
  type('ab', 'abz');
  assert.equal(s.top(here, true), null, 'something new: nothing to do again');
  s.wrote({ board: 'b', card: 'r', kind: 'rows', n: 'n1' }, [1], [2], 'added');
  assert.deepEqual(s.top(here).words.was, [1]);
  s.drop('n1');
  assert.equal(text().now, 'z');
  s.forget('b');
  assert.equal(s.top(here), null);
});

test('a placeholder taken out of a prompt and the cord it takes along are one step', () => {
  const s = makeSteps(),
    here = new Set(['b']),
    b = { id: 'b', ...doc([pane('a'), pane('x', 'ai')], [{ from: 'a', out: 'value', to: 'x', in: 'b1' }]) };
  s.know(b);
  s.wrote({ board: 'b', card: 'x', kind: 'ask' }, { ask: 'Hi {{n}}' }, { ask: 'Hi' }, 'wrote in “X”', {
    keep: kept,
    typing: true,
  });
  s.pressed();
  b.layout.cables = [];
  s.note([b], () => 'unplugged');
  const one = s.top(here);
  assert.equal(one.says, 'wrote in “X”');
  assert.equal(one.parts[0].d.pulled.length, 1);
  assert.ok(one.words);
  b.layout.panes[0].x = 400;
  s.note([b], () => 'moved');
  assert.equal(s.top(here).says, 'moved', 'anything else is a step of its own');
  assert.ok(!s.top(here).words);
});

test('each change in a Records card has a way back and a way to do it again', () => {
  const cols = [
      { id: 'f-name', name: 'Name', kind: 'text' },
      { id: 'f-t', name: 'Done', kind: 'tick' },
    ],
    start = { columns: cols, rows: new Map([['r1', { id: 'r1', n: 1, vals: { 'f-name': 'Rice' } }]]), newest: false };
  const plain = (c) =>
    JSON.stringify([
      c.columns,
      [...c.rows.values()].sort((a, b) => a.n - b.n).map((r) => [r.id, r.n, cols.map((x) => valueOf(r, x))]),
      c.newest,
    ]);
  for (const change of [
    { put: 'r2', vals: { 'f-name': 'Tea' }, fresh: true },
    { put: 'r1', vals: { 'f-t': true }, was: { 'f-t': false } },
    { drop: 'r1' },
    { column: { id: 'f-t', gone: true } },
    { column: { id: 'f-t', name: 'Ready' } },
    { column: { id: 'f-n', name: 'New', kind: 'text' } },
    { newest: true },
  ]) {
    const after = withChanges(start, [change]),
      { was, now, says } = JSON.parse(JSON.stringify(wayBack(start, after, change)));
    assert.ok(says);
    assert.ok(stillFits(after, was), says);
    const back = withChanges(after, [was]);
    assert.equal(plain(back), plain(start), says);
    assert.ok(stillFits(back, now), says);
    assert.equal(plain(withChanges(back, [now])), plain(after), `${says}, and again`);
  }
  const change = { put: 'r1', vals: { 'f-name': 'Tea' }, was: { 'f-name': 'Rice' } },
    after = withChanges(start, [change]),
    { was } = wayBack(start, after, change);
  assert.ok(!stillFits(withChanges(after, [{ put: 'r1', vals: { 'f-name': 'Oats' } }]), was), 'changed since');
  assert.ok(!stillFits(withChanges(after, [{ drop: 'r1' }]), was));
  assert.ok(stillFits(withChanges(after, [{ put: 'r1', vals: { 'f-t': true } }]), was), 'another value of the row');
});
