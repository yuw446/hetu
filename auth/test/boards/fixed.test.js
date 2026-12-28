// A board locked against slips (desk/boards/fixed.js), and where that's kept (src/boards/desk.js).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  CHOICES,
  FREE_STILL,
  PRESSED,
  group,
  isSetUp,
  makeFixed,
  onlyUse,
  setsIt,
  setsWords,
  usable,
} from '../../desk/boards/fixed.js';
import { difference } from '../../desk/boards/undo.js';
import { bootAuth, OPEN_ENV } from '../helpers.js';
import { deskFile, wholeDesk } from '../source.js';

const signIn = async (call) => {
  await call('/login?rd=/');
};

test('undo inside a card: a prompt and a list’s columns are settings, its rows, tasks and notes are use', () => {
  for (const words of [{ kind: 'ask' }, { kind: 'shot' }, { kind: 'rows', was: [{ column: { id: 'a', gone: true } }] }])
    assert.equal(setsWords(words), true, JSON.stringify(words));
  for (const words of [
    { kind: 'note' },
    { kind: 'tasks', was: [{ id: 't' }] },
    { kind: 'rows', was: [{ put: 'r', vals: {} }] },
    { kind: 'rows', was: [{ newest: true }] },
  ])
    assert.equal(setsWords(words), false, JSON.stringify(words));
});

test('a slider, a knob and Start are use; a model, a filter’s kind and a timer’s hour are settings', () => {
  assert.equal(setsIt({ app: 'slider', value: 0.1 }, { value: 0.9 }), false);
  assert.equal(setsIt({ app: 'timer' }, { on: true }), false);
  assert.equal(setsIt({ app: 'timer', every: 5 }, { every: 10 }), true);
  assert.equal(setsIt({ app: 'ai' }, { model: undefined, who: undefined }), false, 'nothing is different');
  assert.equal(setsIt({ app: 'ai' }, { pinned: true }), true);
  const f = { app: 'filter', filter: { kind: 'hue', amount: 0.2 } };
  assert.equal(setsIt(f, { filter: { kind: 'hue', amount: 0.7 } }), false);
  assert.equal(setsIt(f, { filter: { kind: 'blur', amount: 0.2 } }), true);
  assert.equal(
    setsIt({ app: 'sample', shape: 'kick' }, { piece: 'x', shape: undefined }),
    false,
    'a recording is kept',
  );
  assert.ok(isSetUp('ai') && !isSetUp('note') && !isSetUp('made'));
});
test('on a locked board only use can be undone', () => {
  const board = (panes, cables = [], name = 'A') => ({ name, layout: { panes, cables } }),
    s = { id: 's', app: 'slider', x: 0, y: 0, w: 288, h: 168, value: 0 },
    t = { ...s, id: 't' },
    cord = { from: 's', out: 'level', to: 't', in: 'amount' };
  const d = (a, b) => onlyUse(difference(a, b));
  assert.equal(d(board([s]), board([{ ...s, value: 1 }])), true);
  assert.equal(d(board([s]), board([{ ...s, collapsed: true }])), true);
  assert.equal(d(board([s]), board([{ ...s, x: 24 }])), false);
  assert.equal(d(board([s]), board([])), false);
  assert.equal(d(board([s, t], [cord]), board([s, t])), false);
  assert.equal(d(board([s]), board([s], [], 'B')), false);
});
test('what was pressed here stands until it’s saved, and an older answer doesn’t undo it', () => {
  const l = makeFixed(['a']),
    since = l.turn();
  l.set('b', true);
  assert.ok(l.has('a') && l.has('b'));
  assert.deepEqual(l.next(), ['b', true]);
  assert.equal(l.hear(['a'], since), false);
  l.saved('b', true, ['a', 'b']);
  assert.equal(l.next(), null);
  assert.equal(l.hear(['a'], since), false, 'asked before the press');
  assert.ok(l.has('b'));
  assert.equal(l.hear(['b']), true);
  assert.deepEqual(l.list(), ['b']);
  l.set('b', false);
  l.set('b', true);
  l.saved('b', false, []);
  assert.ok(l.has('b'), 'pressed again meanwhile');
});
test('the styles dim the same fields the page guards', () => {
  const css = deskFile('desk.css').match(/\n\.fixed [^\n]*pointer-events: none[^\n]*/)[0];
  for (const x of [...CHOICES.matchAll(/\[(?:type="[a-z]+"|data-[a-z]+)\]/g)].map((m) => m[0]))
    assert.ok(x === '[data-set]' || css.includes(x), x);
});
test('a menu can leave out what can’t be used, and submenus with nothing else in them', () => {
  const go = { label: 'Open' },
    no = { label: 'Rename', disabled: true },
    sub = (...all) => ({ label: 'Sub', items: () => all }),
    names = (all) => all.map((x) => x.label || x);
  assert.deepEqual(
    names(usable([null, go, no, 'sep', no, sub(), sub('sep', { label: 'Why', hint: true }), 'sep', no])),
    ['Open'],
  );
  assert.deepEqual(names(usable([go, 'sep', sub(go)])), ['Open', 'sep', 'Sub']);
});
test('a group of a menu is there when something is in it, and opens in play mode unless all in it would change the board', () => {
  const line = (more) => ({ label: 'A', ...more });
  assert.equal(group('Share', 'share', [null, 'sep', line({ hint: true })]), null);
  assert.equal(group('Look', 'palette', [line({ fix: true }), 'sep', null, line({ fix: true })]).fix, true);
  const some = group('Settings', 'gear', [line({ fix: true }), null, line()]);
  assert.equal(some.fix, false);
  assert.equal(some.items().length, 2);
});
test('play mode hides the same sockets on the card and in its border', () => {
  const idle = wholeDesk().match(/const IDLE = '([^']+)'/)[1];
  assert.ok(deskFile('desk.css').includes(`.stage.fixed :is(${idle}) { opacity: 0; visibility: hidden; }`));
});
test('each person locks boards for themselves, and hears of it on another device', async (t) => {
  const w = await bootAuth(t, { env: { ...OPEN_ENV, OWNER_EMAILS: 'fran@example.com' }, dev: 'stranger@example.com' });
  await signIn(w.call);
  const put = (lock) => w.call('/desk/api/settings', { method: 'PUT', body: { lock }, headers: { origin: w.base } }),
    state = async () => (await w.call('/desk/api/state')).json(),
    id = (await state()).boards[0].id;
  assert.deepEqual((await (await put({ board: id, on: true })).json()).settings.locked, [id]);
  assert.deepEqual((await state()).settings.locked, [id]);
  assert.deepEqual((await (await w.call('/desk/api/changes')).json()).locked, [id]);
  await put({ board: 'gone', on: true });
  assert.deepEqual(
    (await (await put({ board: id, on: false })).json()).settings.locked,
    undefined,
    'a board that isn’t there leaves the list',
  );
  assert.equal((await put({ board: 'a b', on: true })).status, 400);
  assert.equal((await put({ board: id })).status, 400);
});
test('locked controls take no press by the same lists in the script and the styles', () => {
  const css = deskFile('boards/clamped.css').replace(/\/\*[\s\S]*?\*\//g, ''),
    list = (text) =>
      text
        .split(',')
        .map((x) => x.trim().replace(/"/g, "'"))
        .filter(Boolean)
        .sort(),
    [, pressed, free] = css.replace(/\s+/g, ' ').match(/:is\( ?(button.*?) ?\):not\( ?(a\[href.*?) ?\) \{/);
  assert.deepEqual(list(pressed), list(PRESSED));
  assert.deepEqual(
    list(free),
    FREE_STILL.split(', ')
      .flatMap((x) => list(`${x}, ${x} *`))
      .sort(),
  );
});
test('each person locks the controls of a board apart from play mode', async (t) => {
  const w = await bootAuth(t, { env: { ...OPEN_ENV, OWNER_EMAILS: 'fran@example.com' } });
  await signIn(w.call);
  const put = async (lock) =>
      (await w.call('/desk/api/settings', { method: 'PUT', body: { lock }, headers: { origin: w.base } })).json(),
    id = (await (await w.call('/desk/api/state')).json()).boards[0].id,
    both = ({ locked, clamped }) => [locked, clamped];
  assert.deepEqual(both((await put({ board: id, on: true, controls: true })).settings), [undefined, [id]]);
  assert.deepEqual(both(await (await w.call('/desk/api/changes')).json()), [undefined, [id]]);
  assert.deepEqual(both((await put({ board: id, on: true })).settings), [[id], [id]]);
  assert.deepEqual(both((await put({ board: id, on: false, controls: true })).settings), [[id], undefined]);
});
