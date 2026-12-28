// Which card a file opens in (desk/cards/open-rules.js), what's kept of that on a board, for a person and by an agent.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import {
  asking,
  keepOpened,
  notesOf,
  openedOf,
  openerFor,
  openersOf,
  typeFor,
  typeName,
  typesOf,
} from '../../desk/cards/open-rules.js';
import { FILE_ICONS } from '../../desk/cards/file-icons.js';
import { keepLook, LAYOUT_VERSION, migrate } from '../../desk/boards/layout.js';
import { readsFrom, reaching } from '../../desk/agents/uses.js';
import { madePorts, portsOf } from '../../desk/cords/patch.js';
import { makeDesk } from '../../src/boards/desk.js';
import { unread } from '../../src/boards/unread.js';
import { makeMade } from '../../src/custom/made.js';
import { bootAuth, OPEN_ENV } from '../helpers.js';

const E = 'fran@example.com',
  pane = (id, app, more = {}) => ({ id, app, x: 0, y: 0, w: 360, h: 360, ...more }),
  opened = { piece: 'keep1111', file: 'text', title: 'a.md' },
  reads = (...ends) => ({ in: [{ name: 'file', type: 'file', label: 'File', opens: ends }], out: [] });

const signIn = async (call) => {
  await call('/login?rd=/');
};

test('each file has a type, and opens in the card for it unless another was chosen', () => {
  assert.deepEqual(
    ['a.wav', 'a.pd', 'a.MD', 'a.js', 'a.otf', 'a.svg', 'a.blend', 'noending'].map((n) => typeFor(n)),
    ['sound', 'pd', 'text', 'code', 'font', 'drawing', 'x-blend', 'x-'],
  );
  assert.equal(typeFor('a.wav', 61), 'long');
  assert.deepEqual(
    ['a.wav', 'a.pd', 'a.txt', 'a.js', 'a.ttf', 'a.png', 'a.csv'].map((n) => openerFor(n)),
    ['sample', 'pd', 'note', 'file', 'file', 'file', 'file'],
  );
  assert.equal(openerFor('a.wav', { seconds: 90 }), 'file', 'a long one is played whole');
  assert.equal(openerFor('a.txt', { chosen: { by: { text: 'file' } } }), 'file');
  assert.equal(openerFor('a.txt', { chosen: { by: { text: 'sample' } } }), 'note', 'a card that can’t open it');
  assert.equal(typeName('x-blend'), '.blend files');
});

test('a custom card opens files only once it was chosen for them, and asks until then', () => {
  const m = { id: 'a1234567890', ports: reads('ttf', 'otf', 'blend') },
    is = `made:${m.id}`;
  assert.deepEqual(openersOf('x.ttf', [m]), ['file', is]);
  assert.deepEqual(openersOf('x.png', [m]), ['file']);
  assert.equal(openerFor('x.ttf', { made: [m] }), 'file');
  assert.equal(openerFor('x.ttf', { made: [m], chosen: { by: { font: is } } }), is);
  assert.equal(openerFor('x.ttf', { made: [], chosen: { by: { font: is } } }), 'file', 'the card was deleted');
  assert.deepEqual(typesOf(m), ['font', 'x-blend']);
  assert.deepEqual(asking([m], null)[0].types, ['font', 'x-blend']);
  assert.deepEqual(asking([m], { by: { font: is } })[0].types, ['x-blend']);
  assert.deepEqual(asking([m], { no: [m.id] }), []);
  assert.deepEqual(asking([{ id: 'a1', ports: reads('txt') }], null), [], 'text has a card of Hetu’s own');
});

test('only a File inlet says which files it opens, by their endings', () => {
  const of = (more, side = 'in') => madePorts([{ name: 'whole', type: 'file', ...more }], side, () => ({}));
  assert.deepEqual(of({ opens: ['.TTF', 'otf', 'ttf'] }).ports[0].opens, ['ttf', 'otf']);
  for (const opens of [[], 'ttf', ['a/b'], ['.toolongending'], Array(13).fill('ttf')])
    assert.match(of({ opens }).problem || '', /opens is a list/, JSON.stringify(opens));
  assert.match(
    madePorts([{ name: 'words', type: 'text', opens: ['.txt'] }], 'in', () => ({})).problem,
    /only a file inlet/,
  );
});

test('a board keeps the file a card is open with, made safe, and the card gives it out', () => {
  const kinds = FILE_ICONS;
  assert.deepEqual(openedOf(pane('n', 'note', { opened }), kinds), { opened });
  for (const odd of [
    { ...opened, piece: '../x' },
    { ...opened, file: 'toString' },
    { ...opened, title: ' ' },
    { ...opened, title: 3 },
    'x',
  ])
    assert.deepEqual(openedOf(pane('n', 'note', { opened: odd }), kinds), {});
  assert.deepEqual(openedOf(pane('n', 'ai', { opened }), kinds), {}, 'a card no file opens in');
  assert.deepEqual(openedOf(pane('f', 'file', { asNote: 'text1111', opened }), kinds), { asNote: 'text1111' });
  const doc = migrate({
    v: LAYOUT_VERSION,
    panes: [pane('n', 'note', { piece: 'text1111', opened, evil: 1 })],
    cables: [],
  });
  assert.deepEqual(doc.panes[0].opened, opened);
  assert.ok(portsOf(doc.panes[0]).out.some((x) => x.type === 'file'));
  assert.ok(!portsOf(pane('n', 'note', { piece: 'text1111' })).out.some((x) => x.type === 'file'));
  assert.deepEqual(notesOf(doc.panes[0]), ['text1111', 'keep1111']);
});

test('a page from before this leaves the file and its cord, and a newer one may take them', () => {
  const m = pane('m', 'made', { made: 'x1', ports: reads('md') }),
    n = pane('n', 'note', { piece: 'text1111', opened }),
    cord = { from: 'n', out: 'file', to: 'm', in: 'file' },
    stored = { v: LAYOUT_VERSION, panes: [n, m], cables: [cord] },
    { opened: _, ...bare } = n;
  const sent = (v, first = bare) => keepLook({ v, panes: [first, m], cables: [] }, stored);
  assert.deepEqual([sent(84).panes[0].opened, sent(84).cables], [opened, [cord]]);
  assert.deepEqual([sent(LAYOUT_VERSION).panes[0].opened, sent(LAYOUT_VERSION).cables], [undefined, []]);
  assert.equal(sent(84, { ...bare, piece: 'other111' }).panes[0].opened, undefined, 'another note is there now');
  assert.equal(keepOpened({ panes: null }, stored, () => false).panes, null);
});

test('the choices are kept for each person, a change at a time', async (t) => {
  const w = await bootAuth(t, { env: { ...OPEN_ENV, OWNER_EMAILS: E }, dev: 'stranger@example.com' });
  await signIn(w.call);
  const put = async (opens) => {
    const r = await w.call('/desk/api/settings', {
      method: 'PUT',
      body: { opens },
      headers: { origin: w.base },
    });
    return r.status === 200 ? (await r.json()).settings.openers : r.status;
  };
  const card = 'a1234567890';
  assert.deepEqual(await put({ types: ['text'], opener: 'file' }), { by: { text: 'file' } });
  assert.deepEqual(await put({ no: card }), { by: { text: 'file' }, no: [card] });
  assert.deepEqual(await put({ types: ['font', 'x-blend'], opener: `made:${card}` }), {
    by: { text: 'file', font: `made:${card}`, 'x-blend': `made:${card}` },
  });
  assert.equal((await (await w.call('/desk/api/state')).json()).settings.openers.by.text, 'file', 'on every device');
  for (const odd of [
    null,
    {},
    { types: [], opener: 'file' },
    { types: ['__proto__'], opener: 'file' },
    { types: ['text'], opener: 'ai' },
    { types: ['text'], opener: 'made:../x' },
    { types: ['text'] },
    { no: 'x' },
    { no: card, types: ['text'], opener: 'file' },
  ])
    assert.equal(await put(odd), 400, JSON.stringify(odd));
  assert.deepEqual(await put({ types: ['text'], opener: null }), {
    by: { font: `made:${card}`, 'x-blend': `made:${card}` },
  });
  assert.equal(await put({ types: ['font', 'x-blend'], opener: null }), undefined, 'as for who never chose');
});

function world(panes, cables = []) {
  const db = new DatabaseSync(':memory:'),
    desk = makeDesk({ db }),
    made = makeMade({ db, desk });
  desk.list(E);
  const save = (p = panes, c = cables) =>
    desk.put(E, 'desk', {
      name: 'Desk',
      version: desk.list(E)[0].version,
      layout: { v: LAYOUT_VERSION, panes: p, cables: c },
    });
  assert.equal(save().status, 200);
  return { desk, made, save };
}
const TEXT = {
  in: [{ name: 'text', type: 'text', label: 'Text in' }],
  out: [{ name: 'out', type: 'text', label: 'Text out' }],
};
test('what’s in a file stays hers in any card it’s open in', () => {
  const both = { ...TEXT, in: [...TEXT.in, ...reads('md').in] },
    m = pane('m', 'made', { made: 'x1', ports: both, opened }),
    next = pane('t', 'made', { made: 'x2', ports: TEXT }),
    cord = { from: 'm', out: 'out', to: 't', in: 'text' };
  const w = world([m, next], [cord]);
  assert.deepEqual([...w.desk.rowCards(E)].sort(), ['m', 't'], 'the card itself, and what it feeds');
  w.save([{ ...m, opened: undefined }, next], []);
  assert.deepEqual([...w.desk.rowCards(E)].sort(), ['m', 't'], 'and it stays so');
  assert.ok(!world([{ ...m, opened: undefined }, next], [cord]).desk.rowCards(E).size);
});
test('an agent can’t plug in a card with a file of hers open in it', () => {
  const w = world([
    pane('n', 'note', { piece: 'text1111', opened }),
    pane('p', 'note', { piece: 'text2222' }),
    pane('t', 'made', { made: 'x2', ports: TEXT }),
  ]);
  const plug = (from) =>
    w.made.tool(E, 'board_cords', { board: 'desk', plug: [{ from, out: 'text', to: 't', in: 'text' }] });
  assert.match(plug('n').message || '', /Only Fran can plug in a File card/);
  assert.doesNotMatch(plug('p').message || '', /Only Fran can plug in a File card/);
});
test('a private card closes the note its file is kept in, and every card with that file', () => {
  const w = world([
    pane('n', 'note', { piece: 'text1111', opened }),
    pane('f', 'file', { piece: 'keep1111', file: 'text' }),
    pane('s', 'sample', { opened: { ...opened, title: 'a.wav', file: 'audio' } }),
    pane('o', 'note', { piece: 'else1111' }),
  ]);
  w.desk.locks.set(E, ['n'], 'private');
  const shut = unread(w.desk, E);
  assert.deepEqual([...shut.notes].sort(), ['keep1111', 'text1111']);
  assert.deepEqual([...shut.cards].sort(), ['f', 'n', 's']);
  assert.ok(w.desk.locks.piece(E, 'keep1111'), 'its file isn’t changed without the check either');
  assert.ok(!w.desk.locks.piece(E, 'else1111'));
});
test('a file open in a custom card counts as something of hers that reaches it, by itself and by a cord', () => {
  const m = pane('m', 'made', { made: 'x1', ports: { ...TEXT, in: [...TEXT.in, ...reads('md').in] }, opened }),
    t = pane('t', 'made', { made: 'x2', ports: TEXT }),
    w = world([m, t], [{ from: 'm', out: 'out', to: 't', in: 'text' }]),
    boards = () => w.desk.list(E);
  assert.deepEqual(reaching(boards(), ['m']), ['file:keep1111']);
  assert.deepEqual(reaching(boards(), ['t']), ['file:keep1111'], 'its text may hold what’s in the file');
  assert.deepEqual(readsFrom(boards()[0].layout, 't'), ['m']);
  assert.equal(w.made.unseen(E, { card: 'm' }, []), true, 'a page that showed no file gets no yes');
  assert.equal(w.made.unseen(E, { card: 'm' }, ['file:keep1111']), false);
  assert.equal(w.made.unseen(E, { made: 'x1' }, ['file:keep1111']), false);
  w.save([{ ...m, opened: { ...opened, piece: 'keep2222' } }, t]);
  assert.equal(w.made.unseen(E, { card: 'm' }, ['file:keep1111']), true, 'another file is something new');
});
test('a file no AI may read gets no note of its words', async (t) => {
  const sent = [],
    pieces = { url: 'http://127.0.0.1:8797', token: 't'.repeat(40) },
    piecesFetch = async (url, o = {}) => {
      if (o.method === 'POST') sent.push(JSON.parse(o.body));
      return new Response(JSON.stringify({ note: { id: 'made1111', body: '' }, notes: [] }), { status: 200 });
    };
  const w = await bootAuth(t, {
    env: { ...OPEN_ENV, OWNER_EMAILS: E },
    dev: E,
    pieces,
    piecesFetch,
  });
  await signIn(w.call);
  const at = { origin: w.base },
    post = (of) => w.call('/desk/api/notes', { method: 'POST', body: { title: 'a', body: 'x', of }, headers: at });
  const [b] = (await (await w.call('/desk/api/state')).json()).boards;
  const put = await w.call(`/desk/api/boards/${b.id}`, {
    method: 'PUT',
    body: {
      name: b.name,
      version: b.version,
      layout: { v: LAYOUT_VERSION, panes: [pane('f1', 'file', { piece: 'keep1111', file: 'text' })], cables: [] },
    },
    headers: at,
  });
  assert.equal(put.status, 200);
  assert.equal((await post('keep1111')).status, 200);
  assert.deepEqual(sent, [{ title: 'a', body: 'x' }], 'pieces isn’t told which file');
  w.desk.locks.set(E, ['f1'], 'private');
  assert.equal((await post('keep1111')).status, 423);
  assert.equal((await post('else1111')).status, 200);
  assert.equal(sent.length, 2);
});
