import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { makeDesk } from '../../src/boards/desk.js';
import { makeMade } from '../../src/custom/made.js';
import { makePaste } from '../../src/custom/made-paste.js';
import { makeMoves } from '../../src/custom/made-moves.js';
import { makeCopies } from '../../src/boards/copies.js';
import { makeLinkedStacks } from '../../src/boards/linked.js';
import { BY_SHAPE, changedNames, withValues } from '../../desk/boards/linked-rules.js';

const E = 'fran@example.com',
  CODE = '<main class="card-root"><p>hi</p></main>',
  VIDEO = [{ name: 'video', type: 'video', label: 'Picture' }];
const pane = (id, app, more = {}) => ({ id, app, x: 0, y: 0, w: 480, h: 360, ...more }),
  cord = (from, to) => ({ from, out: 'video', to, in: 'video' });
const good = (r) => {
  assert.equal(r.status, 200, r.error);
  return r;
};
/** A stack "look" of two custom cards, crt → cam, and a slider, on the board "desk"; and a linked copy of it on "projects". */
function boot({ linked: make = true } = {}) {
  const db = new DatabaseSync(':memory:'),
    desk = makeDesk({ db }),
    made = makeMade({ db, desk }),
    pastes = makePaste({ db, desk, made }),
    copies = makeCopies({ db, desk, made }),
    linked = makeLinkedStacks({ db, desk, made, pastes });
  const put = (id, fn, by = 'you') => {
      const b = structuredClone(desk.list(E).find((x) => x.id === id));
      fn(b.layout);
      return good(desk.put(E, id, b, by));
    },
    on = (id) => desk.list(E).find((x) => x.id === id).layout;
  const art = (name) =>
    made.tool(E, 'artifact_make', { name, about: name, code: CODE, inlets: VIDEO, outlets: VIDEO, icon: 'film', colour: 'gold', place: false }); // prettier-ignore
  const [crt, cam] = ['CRT', 'Camera'].map((n) => art(n).artifact),
    card = (id, a, more) => pane(id, 'made', { made: a, ports: { in: VIDEO, out: VIDEO }, ...more });
  for (const id of ['desk', 'projects'])
    good(desk.put(E, id, { name: id, layout: { panes: [], cables: [], deck: [] } }));
  put('desk', (l) => {
    l.panes.push(
      pane('look', 'folder', { title: 'Look', view: 'cam' }),
      card('crt', crt, { folder: 'look' }),
      card('cam', cam, { folder: 'look', x: 500 }),
      pane('amount', 'slider', { folder: 'look', value: 0.5 }),
    );
    l.cables.push(cord('crt', 'cam'));
  });
  const save = (id, state, by = 'you') =>
      good(made.keep(E, id, { state: JSON.stringify(state), turn: made.turnOf(E, id), by })),
    has = (id) => made.card(E, id).state;
  save('crt', { curve: 0.2, lines: 0.5 });
  save('cam', { bloom: 1, id: 'layer-1' });
  const h = { db, desk, made, pastes, copies, linked, put, on, save, has, card, crt, cam };
  h.copy = (from = 'look', board = 'desk', to = 'projects') => {
    const r = good(linked.make(E, { board, cards: [from], to }, copies));
    put(to, (l) => {
      l.panes.push(...r.panes);
      l.cables.push(...r.cables);
    });
    return Object.fromEntries(Object.entries(r.from).map(([id, old]) => [old, id]));
  };
  if (make) h.of = h.copy();
  h.row = () => linked.list(E)[0];
  return h;
}

test('values are taken over by name, and one for a shape of screen counts by itself', () => {
  const was = { a: 1, b: [1], [BY_SHAPE]: { upright: { a: 2 } } },
    is = { a: 1, b: [2], [BY_SHAPE]: { upright: { a: 3, b: [4] }, '3:4': { a: 5 } } };
  assert.deepEqual(changedNames(was, is).sort(), ['b', `${BY_SHAPE}/3:4/a`, `${BY_SHAPE}/upright/a`, `${BY_SHAPE}/upright/b`]); // prettier-ignore
  assert.deepEqual(withValues(was, is, [`${BY_SHAPE}/upright/a`]), {
    a: 1,
    b: [1],
    [BY_SHAPE]: { upright: { a: 3 } },
  });
  assert.deepEqual(withValues(was, { a: 1 }, ['b', `${BY_SHAPE}/upright/a`]), { a: 1 });
  assert.deepEqual([withValues({ a: 1 }, 'text', ['']), changedNames(null, 'text')], ['text', ['']]);
  assert.equal({}.x, undefined);
  withValues({}, JSON.parse(`{"${BY_SHAPE}":{"__proto__":{"x":1}},"__proto__":{"x":1}}`), ['__proto__', `${BY_SHAPE}/__proto__/x`]); // prettier-ignore
  assert.equal({}.x, undefined);
});

test('what someone sets in the original goes to the copy, and what a card saves by itself doesn’t', () => {
  const h = boot();
  assert.deepEqual(h.has(h.of.crt), { curve: 0.2, lines: 0.5 });
  const turn = h.made.turnOf(E, h.of.crt);
  h.save('crt', { curve: 0.9, lines: 0.5 });
  assert.deepEqual(h.has(h.of.crt), { curve: 0.9, lines: 0.5 });
  assert.equal(h.made.turnOf(E, h.of.crt), turn + 1); // so a page that shows it starts it again
  h.save('crt', { curve: 0.9, lines: 0.5, seed: 7 }, 'itself');
  assert.equal(h.has(h.of.crt).seed, undefined);
  h.save('crt', { curve: 0.8, lines: 0.5, seed: 8 });
  assert.deepEqual(h.has(h.of.crt).curve, 0.8);
});

test('what’s set in the copy is its own, until it’s given back', () => {
  const h = boot();
  h.save(h.of.cam, { bloom: 0.42, id: 'layer-1' });
  assert.equal(h.has('cam').bloom, 1);
  h.save('cam', { bloom: 0.7, id: 'layer-1', glow: 3 });
  assert.deepEqual(h.has(h.of.cam), { bloom: 0.42, id: 'layer-1', glow: 3 });
  assert.deepEqual(h.row().own, [{ card: h.of.cam, name: 'bloom', what: 'value', now: '0.42', there: '0.7' }]);
  good(h.linked.clear(E, { stack: h.of.look, card: h.of.cam, what: 'value', name: 'bloom' }));
  assert.equal(h.has(h.of.cam).bloom, 0.7);
  assert.deepEqual(h.row().own, []);
  h.save('cam', { bloom: 0.1, id: 'layer-1', glow: 3 });
  assert.equal(h.has(h.of.cam).bloom, 0.1);
});

test('cards and cords that come and go in the original do so in the copy', () => {
  const h = boot(),
    copy = (id) => h.on('projects').panes.find((p) => p.id === id);
  h.put('desk', (l) => {
    l.panes.push(h.card('mid', h.crt, { folder: 'look', x: 250, y: 40 }));
    l.cables = [cord('crt', 'mid'), cord('mid', 'cam')];
    l.panes.find((p) => p.id === 'amount').value = 0.9;
    l.panes.find((p) => p.id === 'cam').name = 'Eye';
  });
  const mid = h.on('projects').panes.find((p) => !Object.values(h.of).includes(p.id));
  assert.deepEqual([mid.made, mid.folder, mid.x, mid.y], [h.crt, h.of.look, 250, 40]);
  assert.deepEqual(
    h.on('projects').cables.map((c) => [c.from, c.to]),
    [
      [h.of.crt, mid.id],
      [mid.id, h.of.cam],
    ],
  );
  assert.deepEqual([copy(h.of.amount).value, copy(h.of.cam).name], [0.9, 'Eye']);
  assert.deepEqual(h.row().own, []); // none of it counts as changed in the copy
  h.put('desk', (l) => {
    l.panes = l.panes.filter((p) => p.id !== 'mid');
    l.cables = [cord('crt', 'cam')];
  });
  assert.equal(copy(mid.id), undefined);
  assert.deepEqual(
    h.on('projects').cables.map((c) => [c.from, c.to]),
    [[h.of.crt, h.of.cam]],
  );
});

test('what the copy has plugged in, and a field set there, stay', () => {
  const h = boot();
  h.put('projects', (l) => {
    l.panes.push(h.card('feed', h.crt));
    l.panes.find((p) => p.id === h.of.amount).value = 0.1;
    l.cables.push(cord('feed', h.of.crt));
  });
  h.put('desk', (l) => {
    l.panes.find((p) => p.id === 'amount').value = 0.7;
    l.panes.find((p) => p.id === 'look').title = 'New look';
  });
  const l = h.on('projects');
  assert.equal(l.panes.find((p) => p.id === h.of.amount).value, 0.1);
  assert.equal(l.panes.find((p) => p.id === h.of.look).title, 'New look');
  assert.ok(l.cables.some((c) => c.from === 'feed' && c.to === h.of.crt));
  good(h.linked.clear(E, { stack: h.of.look, card: h.of.amount, what: 'field', name: 'value' }));
  assert.equal(h.on('projects').panes.find((p) => p.id === h.of.amount).value, 0.7);
});

test('giving a copy’s own to the original brings it to every copy', () => {
  const h = boot(),
    other = h.copy();
  h.save(h.of.cam, { bloom: 0.42, id: 'layer-1' });
  h.put('projects', (l) => {
    l.panes.find((p) => p.id === h.of.amount).value = 0.1;
  });
  good(h.linked.handUp(E, { stack: h.of.look }));
  assert.deepEqual([h.has('cam').bloom, h.has(other.cam).bloom], [0.42, 0.42]);
  assert.equal(h.on('desk').panes.find((p) => p.id === 'amount').value, 0.1);
  assert.equal(h.on('projects').panes.find((p) => p.id === other.amount).value, 0.1);
  assert.deepEqual(h.row().own, []);
});

test('a copy of a copy follows too, and one on the same board', () => {
  const h = boot(),
    second = h.copy(h.of.look, 'projects', 'desk');
  h.save('crt', { curve: 1, lines: 0.5 });
  h.put('desk', (l) => {
    l.panes.find((p) => p.id === 'amount').value = 0.3;
  });
  assert.equal(h.has(second.crt ?? second[h.of.crt]).curve, 1);
  assert.equal(h.on('desk').panes.find((p) => p.id === second[h.of.amount]).value, 0.3);
});

test('a sensitive, Live or frozen copy waits for Update', () => {
  for (const hold of [
    (h) => h.desk.locks.setLive(E, [h.of.cam], true),
    (h) => h.put('projects', (l) => (l.panes.find((p) => p.id === h.of.cam).frozen = 1)),
  ]) {
    const h = boot();
    hold(h);
    h.save('crt', { curve: 0.6, lines: 0.5 });
    for (const value of [0.6, 0.8])
      h.put('desk', (l) => {
        l.panes.find((p) => p.id === 'amount').value = value;
      });
    assert.equal(h.has(h.of.crt).curve, 0.2);
    assert.equal(h.on('projects').panes.find((p) => p.id === h.of.amount).value, 0.5);
    assert.equal(h.row().behind, true);
    h.put('projects', (l) => delete l.panes.find((p) => p.id === h.of.cam).frozen);
    good(h.linked.update(E, { stack: h.of.look }));
    assert.equal(h.has(h.of.crt).curve, 0.6);
    assert.equal(h.on('projects').panes.find((p) => p.id === h.of.amount).value, 0.8);
    assert.equal(h.row().behind, undefined);
  }
  // One that's locked isn't changed by an update that nobody confirmed.
  const h = boot();
  h.desk.locks.set(E, [h.of.crt], 'locked');
  h.save('crt', { curve: 0.6, lines: 0.5 });
  assert.equal(h.linked.update(E, { stack: h.of.look }).status, 423);
  assert.equal(h.has(h.of.crt).curve, 0.2);
});

test('the copy stays as it is when the original goes, or when it stops following', () => {
  const h = boot();
  h.put('desk', (l) => {
    l.panes = l.panes.filter((p) => p.id !== 'look' && p.folder !== 'look');
    l.cables = [];
  });
  assert.equal(h.on('projects').panes.length, 4);
  assert.equal(h.row().gone, true);
  assert.equal(h.linked.update(E, { stack: h.of.look }).status, 409);
  const k = boot();
  good(k.linked.stop(E, { stack: k.of.look }));
  k.save('crt', { curve: 1 });
  assert.deepEqual([k.has(k.of.crt).curve, k.linked.list(E).length], [0.2, 0]);
});

test('only a stack of cards that can follow is copied as linked, and only its owner’s', () => {
  const h = boot({ linked: false });
  assert.equal(h.linked.make(E, { board: 'desk', cards: ['crt'], to: 'projects' }, h.copies).status, 400);
  assert.equal(h.linked.make('x@example.com', { board: 'desk', cards: ['look'], to: 'projects' }, h.copies).status, 400); // prettier-ignore
  h.put('desk', (l) => l.panes.push(pane('ask', 'ai', { folder: 'look' })));
  assert.match(h.linked.make(E, { board: 'desk', cards: ['look'], to: 'projects' }, h.copies).error, /prompt/);
  // One that comes into the original later is left out of the copies, and they say so.
  const k = boot();
  k.put('desk', (l) => k && l.panes.push(pane('ask', 'ai', { folder: 'look' })));
  assert.equal(k.on('projects').panes.length, 4);
  assert.equal(k.row().without, 1);
});

test('an agent’s change to the original waits at the copy, and the list says so and what comes', () => {
  const h = boot(),
    amount = () => h.on('projects').panes.find((p) => p.id === h.of.amount).value,
    set = (who, value) =>
      h.put(
        'desk',
        (l) => {
          l.panes.find((p) => p.id === 'amount').value = value;
        },
        who,
      );
  set('claude', 0.2);
  assert.equal(amount(), 0.5);
  assert.deepEqual([h.row().ai, h.row().comes.changes], [true, 1]);
  // Taken back in the original, nothing waits any more.
  set('claude', 0.5);
  assert.deepEqual([h.row().behind, h.row().ai], [undefined, undefined]);
  // A cord, and a value saved for an agent.
  h.put('desk', (l) => {
    l.cables = [];
  }, 'claude'); // prettier-ignore
  good({ status: 200, ...h.made.replace(E, 'crt', { curve: 0.9, lines: 0.5 }, 'claude') });
  assert.equal(h.on('projects').cables.length, 1);
  assert.equal(h.has(h.of.crt).curve, 0.2);
  const { sum, ...comes } = h.row().comes;
  assert.deepEqual(comes, { pulled: 1, changes: 1 });
  // What the person sets after that waits with it, and a press counts only for what was shown.
  set('you', 0.7);
  assert.equal(amount(), 0.5);
  assert.equal(h.linked.update(E, { stack: h.of.look, sum }).status, 409);
  good(h.linked.update(E, { stack: h.of.look, sum: h.row().comes.sum }));
  assert.deepEqual([amount(), h.has(h.of.crt).curve, h.on('projects').cables.length], [0.7, 0.9, 0]);
  assert.deepEqual([h.row().behind, h.row().ai], [undefined, undefined]);
});

test('a value an agent sets for one shape of screen waits at the copy too', () => {
  const h = boot();
  h.put('desk', (l) => l.panes.push(pane('web', 'site', { shapes: ['3:4'] })));
  const r = h.made.tool(E, 'board_set_card', {
    ...{ board: 'desk', card: 'crt', screen: 'upright' },
    ...{ values: { curve: 0.9 }, author: 'claude' },
  });
  assert.equal(r.status, 200, r.message);
  assert.deepEqual(h.made.card(E, 'crt').state['hetu:shapes'], { upright: { curve: 0.9 } });
  assert.equal(h.has(h.of.crt)['hetu:shapes'], undefined, 'not at once');
  assert.deepEqual([h.row().ai, h.row().comes.changes], [true, 1]);
  good(h.linked.update(E, { stack: h.of.look, sum: h.row().comes.sum }));
  assert.deepEqual(h.has(h.of.crt)['hetu:shapes'], { upright: { curve: 0.9 } });
});

test('settings an agent suggested wait at the copy, and go when they’re taken back', () => {
  const h = boot(),
    moves = makeMoves({ desk: h.desk, made: h.made, pastes: h.pastes, No: Error }),
    cards = moves.put(E, [{ from: 'cam', to: 'crt', values: { curve: 0.9 } }]);
  assert.deepEqual([h.has('crt').curve, h.has(h.of.crt).curve], [0.9, 0.2]);
  assert.deepEqual([h.row().ai, h.row().comes.changes], [true, 1]);
  good(moves.undo(E, cards));
  assert.deepEqual([h.has('crt').curve, h.has(h.of.crt).curve], [0.2, 0.2]);
  assert.deepEqual([h.row().behind, h.row().ai], [undefined, undefined]);
  // What the person sets under a name takes the place of what waited there.
  moves.put(E, [{ from: 'cam', to: 'crt', values: { curve: 0.9 } }]);
  h.save('crt', { curve: 0.4, lines: 0.5 });
  assert.deepEqual([h.has(h.of.crt).curve, h.row().behind], [0.4, undefined]);
});

test('what’s private in the original is private in the copy once it goes there', () => {
  const read = (h) => JSON.stringify(h.made.tool(E, 'board_get', { board: 'projects' }));
  // Another name for a private card.
  const h = boot();
  h.put('desk', (l) => {
    l.panes.find((p) => p.id === 'amount').name = 'Secret name';
  }, 'claude'); // prettier-ignore
  h.desk.locks.set(E, ['amount'], 'private');
  assert.ok(!read(h).includes('Secret name'));
  good(h.linked.update(E, { stack: h.of.look }));
  assert.equal(h.on('projects').panes.find((p) => p.id === h.of.amount).name, 'Secret name');
  assert.equal(h.desk.locks.kinds(E).get(h.of.amount), 'private');
  assert.ok(!read(h).includes('Secret name'));
  // A new card that's private.
  const k = boot();
  k.desk.locks.set(E, ['new'], 'private');
  k.put('desk', (l) => l.panes.push(pane('new', 'slider', { folder: 'look', name: 'Secret card', value: 0.1 })));
  good(k.linked.update(E, { stack: k.of.look }));
  assert.ok(k.on('projects').panes.some((p) => p.name === 'Secret card'));
  assert.ok(!read(k).includes('Secret card'));
});

test('an agent hears which stacks are linked, and nothing of a board it can’t see', () => {
  const h = boot(),
    look = (board, id) => h.made.tool(E, 'board_get', { board }).board.cards.find((c) => c.id === id);
  const one = look('desk', 'look'),
    two = look('projects', h.of.look);
  assert.deepEqual(one.followed_by, [{ board: 'projects', stack: h.of.look }]);
  assert.deepEqual([two.follows.board, two.follows.stack, two.followed_by], ['desk', 'look', undefined]);
  h.desk.guard({ locked: (e, id) => id === 'projects', says: 'Shut.' });
  assert.deepEqual(look('desk', 'look').followed_by, [{ private: 'A board you can’t see.' }]);
});
