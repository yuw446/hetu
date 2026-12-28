import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { makeDesk } from '../../src/boards/desk.js';
import { makeMade } from '../../src/custom/made.js';
import { makePaste } from '../../src/custom/made-paste.js';
import { KEEPS } from '../../desk/boards/copy.js';
import { paidByUse } from '../../desk/agents/board-ai.js';
import { NOT_PASTED, TAKES, canCopy, giveSettings, paidSays, settingsOf } from '../../desk/boards/paste-rules.js';
import { joined, meets, told } from '../../desk/custom/paste-names.js';
import { outOf, saysOf } from '../../desk/custom/paste-window.js';

const E = 'fran@example.com',
  CODE = '<main class="card-root"><p>hi</p></main>';
const pane = (id, app, more = {}) => ({ id, app, x: 0, y: 0, w: 480, h: 360, ...more });
function boot(marks = null) {
  const db = new DatabaseSync(':memory:'),
    desk = makeDesk({ db }),
    made = makeMade({ db, desk });
  const put = (fn) => {
    const b = desk.list(E).find((x) => x.id === 'desk');
    fn(b.layout);
    const r = desk.put(E, 'desk', b);
    assert.equal(r.status, 200, r.error);
  };
  return { db, desk, made, put, pastes: makePaste({ db, desk, made, uses: marks }) };
}
const good = (r) => {
  assert.equal(r.status, 200, r.error);
  return r;
};
/** Two artifacts, a (cards a1, a2) and b (card b1). */
async function cards(marks) {
  const h = boot(marks),
    a = good(await h.made.paste(E, CODE, 'Ripple')).made.id,
    b = good(await h.made.paste(E, CODE, 'Trail')).made.id;
  h.put((l) => {
    l.panes.push(pane('a1', 'made', { made: a }), pane('a2', 'made', { made: a }), pane('b1', 'made', { made: b }));
    l.deck.push('a1', 'a2', 'b1');
  });
  const save = (id, state) => good(h.made.keep(E, id, { state: JSON.stringify(state), turn: h.made.turnOf(E, id) })),
    has = (id) => h.made.card(E, id).state;
  return { ...h, a, b, save, has };
}

test('what is pasted of each kind of card is decided', () => {
  for (const app of Object.keys(KEEPS))
    if (app !== 'made')
      assert.ok(
        !!TAKES[app] !== NOT_PASTED.includes(app),
        `${app}: add it to TAKES or to NOT_PASTED in desk/boards/paste-rules.js`,
      );
  for (const [app, fields] of Object.entries(TAKES))
    for (const k of fields) assert.ok(KEEPS[app]?.includes(k), `${app}: ${k}`);
  assert.ok(!canCopy(pane('x', 'note')) && !canCopy(pane('x', 'wave', { frozen: true })) && canCopy(pane('x', 'wave')));
});

test('one of Hetu’s cards gets the settings and keeps the rest', () => {
  const from = pane('a', 'timer', { every: 5, on: true, title: 'A' }),
    to = pane('b', 'timer', { daily: '08:00', tz: 'Europe/Paris', wait: true });
  assert.ok(giveSettings(to, settingsOf(from)));
  assert.deepEqual(to, pane('b', 'timer', { every: 5, wait: true }));
  assert.ok(!giveSettings(to, settingsOf(from)), 'the second time nothing changes');
});

test('a card that a paste makes paid by use is told apart', () => {
  const free = { who: 'client', model: 'mac/qwen' },
    onBoard = { words: free };
  for (const [p, ai, is] of [
    [pane('a', 'ai', free), null, false],
    [pane('a', 'ai'), null, true],
    [pane('a', 'ai'), onBoard, false],
    [pane('a', 'ai', { who: 'openai' }), onBoard, true],
    [pane('a', 'paint'), onBoard, true],
    [pane('a', 'route'), null, false],
    [pane('a', 'route', { by: 'claude' }), null, true],
    [pane('a', 'route', { by: 'model', who: 'openai' }), null, true],
    [pane('a', 'timer', { every: 5 }), null, false],
  ])
    assert.equal(paidByUse(p, ai), is, JSON.stringify([p, ai]));
  assert.deepEqual(
    [paidSays(0, 3), paidSays(1, 1), paidSays(1, 3), paidSays(2, 3), paidSays(2, 2), paidSays(3, 3)],
    [
      '',
      ' It’s now paid by use.',
      ' 1 of them is now paid by use.',
      ' 2 of them are now paid by use.',
      ' Both are now paid by use.',
      ' All 3 are now paid by use.',
    ],
  );
});

test('names meet by what they hold', () => {
  const s = { r: 1, z: 2, id: 'x', words: 'hi', gone: true };
  assert.deepEqual(meets(s, { r: 1, z: 3, id: 'y', words: 7 }, false), {
    r: 'same',
    z: 'comes',
    id: 'comes',
    words: 'kind',
    gone: 'none',
  });
  assert.equal(meets(s, null, true).r, 'comes');
  assert.deepEqual(
    ['id', 'layerId', 'grid', 'width'].map((n) => told(n, 1).why),
    ['own', 'own', '', ''],
  );
  assert.deepEqual([told('font', 'x'.repeat(5000)).why, told('t', 'x'.repeat(300)).why], ['big', 'long']);
  const bad = JSON.parse('{"__proto__":{"evil":1},"r":1}');
  assert.deepEqual(joined(bad, {}, ['__proto__', 'r']), { r: 1 });
  assert.equal({}.evil, undefined);
});

test('the window says what comes and what stays out', () => {
  const r = { name: 'r', label: 'Radius', text: '1', was: '0.5', comes: 1, same: 0, kind: 0, none: 0, why: '' };
  assert.equal(saysOf(r, 1), '0.5 → 1');
  assert.equal(saysOf({ ...r, was: undefined }, 3), '1, for 1 of 3');
  assert.deepEqual(outOf([r, { ...r, comes: 0, none: 1, label: 'Glow' }, { ...r, comes: 0, same: 1 }], 1), [
    '1 is the same already.',
    'The other card has no “Glow”.',
  ]);
});

test('ticked names go to another card, and it’s taken back and done again', async () => {
  const { pastes, save, has, made } = await cards();
  save('a1', { radius: 1, zoom: 0.2, id: 'one' });
  save('a2', { radius: 0.5, zoom: 0.2, id: 'two', more: 1 });
  const { rows } = good(pastes.look(E, { from: 'a1', to: ['a2'] }));
  assert.deepEqual(
    rows.map((r) => [r.name, r.comes, r.same, r.why, r.was]),
    [
      ['radius', 1, 0, '', '0.5'],
      ['zoom', 0, 1, '', '0.2'],
      ['id', 1, 0, 'own', '“two”'],
    ],
  );
  const turn = made.turnOf(E, 'a2'),
    did = good(pastes.paste(E, { from: 'a1', to: ['a2'], names: ['radius', 'zoom'] }));
  assert.deepEqual(has('a2'), { radius: 1, zoom: 0.2, id: 'two', more: 1 });
  assert.ok(made.turnOf(E, 'a2') > turn, 'an open page starts it again');
  const back = good(pastes.undo(E, { cards: did.cards }));
  assert.deepEqual(has('a2'), { radius: 0.5, zoom: 0.2, id: 'two', more: 1 });
  const again = good(pastes.undo(E, { cards: back.cards }));
  assert.equal(has('a2').radius, 1);
  // Something else changed since: that stays. The same name changed: nothing is taken back.
  save('a2', { ...has('a2'), more: 9 });
  const last = good(pastes.undo(E, { cards: again.cards }));
  assert.deepEqual([has('a2').radius, has('a2').more], [0.5, 9]);
  save('a2', { ...has('a2'), radius: 0.7 });
  assert.equal(good(pastes.undo(E, { cards: last.cards })).changed, true);
  assert.equal(has('a2').radius, 0.7);
});

test('other code gets only the names it has, and a card with nothing saved goes back to nothing', async () => {
  const { pastes, save, has } = await cards();
  save('a1', { radius: 1, zoom: 0.2 });
  assert.equal(good(pastes.look(E, { from: 'a1', to: ['b1'] })).empty, 1);
  save('b1', { radius: 0.1, trail: 3 });
  const did = good(pastes.paste(E, { from: 'a1', to: ['a2', 'b1'], names: ['radius', 'zoom'] }));
  assert.deepEqual(
    [has('a2'), has('b1')],
    [
      { radius: 1, zoom: 0.2 },
      { radius: 1, trail: 3 },
    ],
  );
  good(pastes.undo(E, { cards: did.cards }));
  assert.deepEqual([has('a2'), has('b1')], [null, { radius: 0.1, trail: 3 }]);
});

test('sensitive cards, cards that are gone and other people’s stay out of it', async () => {
  const { pastes, save, has, desk } = await cards();
  save('a1', { radius: 1 });
  save('a2', { radius: 0.5 });
  const all = { from: 'a1', to: ['a2'], names: ['radius'] };
  for (const id of ['a1', 'a2']) {
    desk.locks.set(E, [id], true);
    assert.equal(pastes.look(E, all).status, 403);
    assert.equal(pastes.paste(E, all).status, 403);
    desk.locks.set(E, [id], false);
  }
  assert.equal(pastes.paste(E, { ...all, to: ['nope'] }).status, 404);
  assert.equal(pastes.paste('other@example.com', all).status, 404);
  assert.deepEqual(has('a2'), { radius: 0.5 });
});

test('the marks of what a card holds go along', async () => {
  const outside = new Set(['a1']),
    { pastes, save, desk } = await cards({ outside: (e, id) => outside.has(id), mark: (e, id) => outside.add(id) });
  save('a1', { radius: 1 });
  desk.markGiven(E, ['a1']);
  good(pastes.paste(E, { from: 'a1', to: ['a2'], names: ['radius'] }));
  const [b] = desk.list(E).filter((x) => x.id === 'desk'),
    given = desk.given(E);
  assert.ok(
    outside.has('a2') &&
      given.card(
        b.layout.panes.find((p) => p.id === 'a2'),
        b,
      ),
  );
  assert.ok(!outside.has('b1'));
});
