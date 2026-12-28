// A website made from a Website card: which cords the board lets it have, and that the page has those and no others.
import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { refusal, startsByStats, wild, withoutCircles } from '../../desk/cords/patch.js';
import { SITE } from '../../desk/cords/site-ports.js';
import { footSays, placeOn } from '../../desk/cards/website.js';
import { KINDS as IN_FILES } from '../../src/boards/boardfile.js';
import { KEEPS } from '../../desk/boards/copy.js';
import { makeSite } from '../../src/cards/site.js';
import { firstCords, givesPage, siteAfter } from '../../desk/cards/site-start.js';
import { eventChanges, eventsOf } from '../../src/cards/site-events.js';
import { bootAuth, POLICY_ENV } from '../helpers.js';
import { makeAiComing } from '../../src/agents/ai-coming.js';

const V = { name: 'video', type: 'video', label: 'Picture' },
  C = { name: 'colors', type: 'text', label: 'Colors' },
  NEXT = { name: 'next', type: 'trigger', label: 'Next' },
  HAND = { name: 'hand', type: 'touch', label: 'Hand' };
const made = (id, ins, outs, more = {}) => ({
  id,
  app: 'made',
  made: `m${id}`,
  ports: { in: ins, out: outs },
  x: 0,
  y: 0,
  ...more,
});
const cord = (from, out, to, inlet) => ({ from, out, to, in: inlet });
/** Palette gives colors to Letters, which draws the page. */
const board = (more = [], cables = []) => ({
  panes: [made('pal', [NEXT], [C]), made('let', [C, HAND], [V]), { id: 'web', app: 'site', x: 0, y: 0 }, ...more],
  cables: [cord('pal', 'colors', 'let', 'colors'), cord('let', 'video', 'web', 'video'), ...cables],
});
const CLICK = cord('web', 'click', 'pal', 'next'),
  MOUSE = cord('web', 'mouse', 'let', 'hand');

test('what’s done on the page may lead back to its picture, whichever cord was there first, and only from this card', () => {
  const l = board();
  assert.equal(refusal(l, CLICK), '');
  assert.equal(refusal(l, MOUSE), '');
  const all = board([], [CLICK, MOUSE]);
  assert.deepEqual(wild(all), []);
  assert.equal(withoutCircles(all).length, 4);
  assert.equal(withoutCircles({ ...all, cables: [...all.cables].reverse() }).length, 4);
  assert.equal(
    refusal({ ...all, cables: all.cables.filter((c) => c.to !== 'web') }, cord('let', 'video', 'web', 'video')),
    '',
  );
  // The same circle from a card's own trigger stays refused.
  const own = {
    panes: [made('pal', [NEXT], [C]), made('go', [C], [{ name: 'done', type: 'trigger', label: 'Done' }])],
    cables: [cord('pal', 'colors', 'go', 'colors')],
  };
  assert.match(refusal(own, cord('go', 'done', 'pal', 'next')), /loop/);
  assert.deepEqual(
    SITE.out.map((x) => x.name),
    ['click', 'mouse', 'stats'],
    'one that goes off by itself may not close a circle: see fromSite in patch.js first',
  );
});

test('Stats change by themselves: they close no circle, start no chain and stay off the page', () => {
  const T = { name: 'text', type: 'text', label: 'Text' },
    GO = { name: 'go', type: 'trigger', label: 'Go' },
    ai = { id: 'ai', app: 'ai', x: 0, y: 0 },
    note = { id: 'n', app: 'note', piece: 'piecen', x: 0, y: 0 },
    chart = made('chart', [T], []),
    alarm = made('alarm', [T], [GO]),
    stats = (to, inlet = 'text') => cord('web', 'stats', to, inlet);
  const l = board([ai, note, chart, alarm]);
  for (const c of [stats('chart'), stats('n'), stats('alarm'), stats('ai')]) assert.equal(refusal(l, c), '', c.to);
  assert.match(refusal(l, stats('let', 'colors')), /loop/);
  const starts = cord('alarm', 'go', 'ai', 'run'),
    on = (...cables) => ({ ...l, cables: [...l.cables, ...cables] });
  assert.equal(refusal(l, starts), '');
  // Whichever cord comes last is refused, also with a note on the way.
  assert.match(refusal(on(starts), stats('alarm')), /set off a chain/);
  assert.match(refusal(on(stats('alarm')), starts), /set off a chain/);
  assert.match(refusal(on(stats('n'), starts), cord('n', 'text', 'alarm', 'text')), /set off a chain/);
  // A card whose sockets changed later: such a cord carries nothing.
  assert.deepEqual(startsByStats(on(stats('alarm'), stats('chart'))), []);
  assert.deepEqual(
    startsByStats(on(starts, stats('alarm'), stats('chart'))).map((c) => c.to),
    ['alarm'],
  );
  const e = eventsOf(on(CLICK, stats('chart')), 'web', ['let']);
  assert.deepEqual([e.sides, e.cords.map((c) => c.out), e.stays], [['pal'], ['click', 'colors'], []]);
});

test('it never reaches what costs money, keeps things or asks another site, near or far, in a circle or not', () => {
  for (const app of ['ai', 'note', 'capture', 'send', 'lights', 'button', 'pd', 'filter'])
    assert.notEqual(
      refusal(
        board([{ id: 'x', app, x: 0, y: 0 }]),
        cord('web', 'click', 'x', app === 'capture' ? 'freeze' : 'trigger'),
      ),
      '',
      app,
    );
  const far = board([{ id: 'n', app: 'note', piece: 'piecen', x: 0, y: 0 }], [cord('pal', 'colors', 'n', 'text')]);
  assert.match(refusal(far, CLICK), /What visitors do/);
  assert.match(
    refusal(
      board([{ id: 'n', app: 'note', piece: 'piecen', x: 0, y: 0 }], [CLICK]),
      cord('pal', 'colors', 'n', 'text'),
    ),
    /What visitors do/,
  );
  const paid = board([made('key', [NEXT], [], { api: true })]);
  assert.match(refusal(paid, cord('web', 'click', 'key', 'next')), /What visitors do/);
  const asks = (p) => p.id === 'away',
    away = board([made('away', [NEXT, C], [])]),
    to = cord('web', 'click', 'away', 'next');
  assert.equal(refusal(away, to), '', 'nothing says yet that it asks a site');
  assert.match(refusal(away, to, asks), /What visitors do/);
  // It asks a site only since a later version: nothing goes along that cord any more.
  const later = { ...away, cables: [...away.cables, to, cord('pal', 'colors', 'away', 'colors'), CLICK] };
  assert.deepEqual(wild(later, asks), [to, CLICK]);
  assert.deepEqual(wild(later), []);
});

test('no copy, board file or older version of the card says which page it’s on', () => {
  assert.deepEqual(KEEPS.site, ['shapes', 'leaving']);
  assert.deepEqual(IN_FILES.site, ['shapes', 'leaving']);
});

test('the page’s cords are those that lead back to the picture. The others stay behind, and are named', () => {
  const l = board(
    [
      made('step', [NEXT], [{ name: 'go', type: 'trigger', label: 'Go' }]),
      made('lone', [NEXT], []),
      { id: 's', app: 'scope', x: 0, y: 0 },
    ],
    [
      cord('web', 'click', 'step', 'next'),
      cord('step', 'go', 'pal', 'next'),
      cord('web', 'click', 'lone', 'next'),
      MOUSE,
    ],
  );
  const { sides, cords, stays } = eventsOf(l, 'web', ['let']);
  assert.deepEqual(sides, ['step', 'pal']);
  assert.deepEqual(
    cords.map((c) => `${c.from} ${c.out} ${c.to}`),
    [' click step', ' mouse let', 'step go pal', 'pal colors let'],
  );
  assert.deepEqual(
    stays.map((c) => c.to),
    ['lone'],
  );
  assert.deepEqual(
    eventsOf(board(), 'web', ['let']),
    { sides: [], cords: [], stays: [] },
    'no cord, nothing a click does',
  );
});

test('what a page from before did on a click counts as the same cord', () => {
  const side = { id: 'mpal', card: 'pal', name: 'Palette', side: true },
    now = { events: [{ out: 'click', by: 'A click', to: 'Palette', card: 'pal' }], cards: [side] };
  assert.equal(eventChanges({ cards: [side] }, now), null);
  assert.equal(eventChanges({ cards: [{ ...side, card: undefined }] }, now), null);
  assert.deepEqual(
    eventChanges({ cards: [side] }, { events: [], cards: [] }).less.map((x) => x.to),
    ['Palette'],
  );
  assert.deepEqual(eventChanges({ cards: [] }, now).more, now.events);
});

test('on the card: where a pointer is, and what stands under the picture', () => {
  assert.deepEqual(placeOn({ left: 10, top: 20, width: 100, height: 50 }, 60, 70), { at: 0.5, press: 1 });
  assert.equal(placeOn({ left: 0, top: 0, width: 0, height: 0 }, 5, 5), null);
  // A wide picture in a square box has black above and below it.
  const box = { left: 0, top: 0, width: 300, height: 300 };
  assert.deepEqual(placeOn(box, 150, 150, 600, 200), { at: 0.5, press: 0.5 });
  assert.deepEqual(placeOn(box, 0, 125, 600, 200), { at: 0, press: 0.25 });
  assert.equal(placeOn(box, 150, 50, 600, 200), null);
  const text = JSON.stringify({
    kind: 'page',
    label: 'by me',
    links: [{ text: 'a', url: 'https://a.example' }, { text: 'b' }],
  });
  assert.deepEqual(footSays([{ text }]), { label: 'by me', links: ['a'] });
  for (const t of ['', 'x', 'null', '{"kind":"other"}']) assert.equal(footSays([{ text: t }]), null);
});

test('put online: the same cords, the label from its own socket, and the address its picture had', async (t) => {
  const E = 'fran@example.com',
    code = (own) => `<main id="view"></main><script>/* ${own} */ hetu.on('colors', () => {});</script>`;
  let site;
  const w = await bootAuth(t, {
    env: { ...POLICY_ENV, OWNER_EMAILS: E },
    site: ({ db, desk, made: cards, auth }) =>
      (site = makeSite({ db, desk, made: cards, host: 'hetu.example.com', may: (e) => auth.isOwner(e) })),
  });
  await w.call('/login?rd=/');
  const make = (name, inlets, outlets, cords = []) => {
    const r = w.made.tool(E, 'artifact_make', { name, code: code(name), inlets, outlets, cords });
    assert.ok(r.card, JSON.stringify(r));
    w.made.went(E, r.artifact, 1, 'ran');
    return r.card;
  };
  const letters = make('Letters', [C, HAND, { name: 'page', type: 'text', label: 'Page' }], [V]),
    pal = make('Palette', [NEXT], [C], [{ from: 'this', out: 'colors', to: letters, in: 'colors' }]),
    page = make('Page', [], [{ name: 'page', type: 'text', label: 'Page' }]);
  w.made.keep(E, page, { out: { name: 'page', text: JSON.stringify({ kind: 'page', label: 'by fran', links: [] }) } });
  w.made.keep(E, pal, { out: { name: 'colors', text: 'LAST' } });
  const change = (fn) => {
    const b = w.desk.list(E).find((x) => x.layout.panes.some((p) => p.id === letters)),
      layout = structuredClone(b.layout);
    fn(layout);
    const r = w.desk.put(E, b.id, { name: b.name, version: b.version, layout });
    assert.equal(r.status, 200, r.error);
  };
  // As it is today: the picture card itself, with the Page card plugged into it.
  change((l) => l.cables.push(cord(page, 'page', letters, 'page')));
  const old = await site.look(E, letters, 'lab');
  assert.equal((await site.online(E, letters, 'lab', old.hash)).status, 200, old.no);
  const before = site.page('lab');

  change((l) => {
    l.panes.push({ id: 'web', app: 'site', x: 0, y: 900, w: 480, h: 360 });
    l.cables = l.cables.filter((c) => c.from !== page);
    l.cables.push(
      cord(letters, 'video', 'web', 'video'),
      cord(page, 'page', 'web', 'page'),
      cord('web', 'click', pal, 'next'),
    );
  });
  let r = await site.look(E, 'web');
  assert.equal(r.no, undefined);
  assert.equal(r.name, 'lab', 'the address its picture is at');
  assert.equal(r.live.card, letters);
  assert.deepEqual(site.page('lab'), before, 'the page stays as it is until Update');
  assert.equal(r.changes.events, undefined, 'a click did that already');
  assert.equal(r.changes.foot, undefined, 'the label moved to another socket, not off the page');
  assert.deepEqual(
    r.cards.map((c) => [c.name, !!c.side]),
    [
      ['Palette', true],
      ['Letters', false],
    ],
  );
  assert.equal((await site.online(E, 'web', 'lab', r.hash)).status, 200);
  const { page: html } = site.page('lab');
  assert.match(html, /const WIRES = \[\["","click","s0","next","trigger"\],\["s0","colors","c0","colors","text"\]\]/);
  assert.match(html, /by fran/);
  for (const secret of [E, 'LAST', letters, pal, '"web"']) assert.ok(!html.includes(secret), secret);
  new vm.Script(html.match(/<script>([\s\S]*)<\/script>/)[1]);
  assert.deepEqual(
    site.names().sites.map((s) => [s.name, s.card]),
    [['lab', 'web']],
  );

  // Another cord, and the window says so.
  change((l) => {
    l.cables = l.cables.filter((c) => c.from !== 'web');
    l.cables.push(cord('web', 'mouse', letters, 'hand'));
  });
  r = await site.look(E, 'web');
  assert.deepEqual(
    [r.changes.events.more.map((x) => [x.by, x.to]), r.changes.events.less.map((x) => [x.by, x.to])],
    [[['The pointer', 'Letters']], [['A click', 'Palette']]],
  );
  // The copy of the card has no page.
  change((l) => l.panes.push({ id: 'web-2', app: 'site', x: 600, y: 900, w: 480, h: 360 }));
  assert.match((await site.look(E, 'web-2')).no, /Plug the picture/);
  assert.equal(site.names().sites.length, 1);
});

const PLAY = { name: 'play', type: 'trigger', label: 'Play' },
  CHANGE = { name: 'change', type: 'trigger', label: 'Change' },
  TUNE = { name: 'music', type: 'text', label: 'Music' };

test('a music card plugged into the picture runs on the page without a cord from the Website card, for the page’s button', () => {
  const lines = (r) => r.cords.map((c) => `${c.from} ${c.out} ${c.to} ${c.in}`),
    l = board([], [cord('tune', 'music', 'let', 'music')]);
  l.panes[1] = made('let', [C, HAND, TUNE], [V]);
  l.panes.push(made('tune', [PLAY, CHANGE], [TUNE]));
  let r = eventsOf(l, 'web', ['let']);
  assert.deepEqual([r.sides, lines(r), r.stays], [['tune'], ['tune music let music'], []]);
  // A click reaches it only by a cord, which a new Website card starts with.
  l.cables.push(cord('web', 'click', 'tune', 'change'));
  r = eventsOf(l, 'web', ['let']);
  assert.deepEqual(r.sides, ['tune']);
  assert.deepEqual(lines(r).sort(), [' click tune change', 'tune music let music']);
  assert.deepEqual(
    firstCords({ ...l, cables: l.cables.filter((c) => c.from !== 'web' && c.to !== 'web') }, 'let', 'web'),
    [cord('let', 'video', 'web', 'video'), CLICK, cord('web', 'click', 'tune', 'change'), MOUSE],
  );
  // Two texts in one inlet: they go along as the texts they are, as on a page without a Website card.
  l.cables = l.cables.filter((c) => c.from !== 'web');
  l.panes.push(made('other', [], [TUNE]));
  l.cables.push(cord('other', 'music', 'let', 'music'));
  assert.deepEqual(eventsOf(l, 'web', ['let']).sides, []);
});

test('a new Website card starts with the cords its page has had: its picture, its links, and what a click moved on', () => {
  const P = { name: 'page', type: 'text', label: 'Page' },
    LINK = cord('links', 'page', 'cam', 'page');
  const l = board(
    [made('cam', [V, P], [V]), made('links', [], [P]), made('lone', [NEXT], [C])],
    [cord('let', 'video', 'cam', 'video'), LINK],
  );
  const was = JSON.stringify(l),
    asks = (id) => (p) => p.id === id;
  l.panes.push({ id: 'new', app: 'site', x: 0, y: 0 });
  assert.deepEqual(firstCords(l, 'cam', 'new'), [
    cord('cam', 'video', 'new', 'video'),
    cord('links', 'page', 'new', 'page'),
    cord('new', 'click', 'pal', 'next'),
  ]);
  assert.deepEqual(
    firstCords(l, 'cam', 'new', asks('pal')).map((c) => c.in),
    ['video', 'page'],
    'no click into a card that asks a site',
  );
  assert.equal(JSON.stringify({ ...l, panes: l.panes.slice(0, -1) }), was, 'and nothing else changes');
  const cam = l.panes.find((p) => p.id === 'cam');
  cam.ports.in.push(HAND);
  assert.deepEqual(firstCords(l, 'cam', 'new').at(-1), cord('new', 'mouse', 'cam', 'hand'));
  cam.ports.in.pop();
  assert.equal(siteAfter(l, 'let').id, 'web');
  assert.equal(siteAfter(l, 'cam'), null);
  assert.ok(givesPage(l.panes[1]) && !givesPage(l.panes[0]) && !givesPage(l.panes[2]));
});

test('a Semantic card with Stats plugged in reads the visits, straight or through a note, when it runs on the server', async () => {
  const text = '{"kind":"website stats","total":3}',
    note = { id: 'n', app: 'note', piece: 'piecen', x: 0, y: 0 },
    ai = { id: 'ai', app: 'ai', x: 0, y: 0 };
  const { comingIn } = makeAiComing({
    GIVES: new Set(),
    Trouble: Error,
    readNote: async () => ({ title: 'Mine', body: 'words' }),
    statsOf: (email, card) => (email === 'a@example.com' && card === 'web' ? text : ''),
  });
  const run = { email: 'a@example.com', given: {}, out: {}, loops: new Map() };
  const straight = await comingIn(run, board([ai], [cord('web', 'stats', 'ai', 'text')]), 'ai');
  assert.deepEqual(straight, [{ title: 'Visits to the website', text }]);
  const through = board([ai, note], [cord('web', 'stats', 'n', 'text'), cord('n', 'text', 'ai', 'text')]);
  assert.match(JSON.stringify(await comingIn(run, through, 'ai')), /website stats/);
});
