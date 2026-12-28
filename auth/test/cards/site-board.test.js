// A whole board as a website (src/cards/site-board.js): only what's ticked and named goes out, and the press puts online just what was shown.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import { makeSite, SITES_HEADERS } from '../../src/cards/site.js';
import { EVERY, KINDS, buildBoard, finds, openWords, shareStarts } from '../../src/cards/site-board.js';
import { bootAuth, device, POLICY_ENV } from '../helpers.js';

const E = 'fran@example.com',
  NOTE = 'a1'.repeat(8),
  NOTE2 = 'b2'.repeat(8),
  env = { ...POLICY_ENV, OWNER_EMAILS: E },
  V = { name: 'video', type: 'video', label: 'Picture' },
  T = { name: 'words', type: 'text', label: 'Words' };
const CODE = (more = '') => `<main id="view"></main><script>hetu.on('words', () => {});${more}</script>`;
const scriptOf = (page) => /<script>([\s\S]*)<\/script>/.exec(page)[1];

/** A board: Words (a note) and Secret (a note) into Letters, Letters into Tube, a Button and a Webcam on their own. */
async function boot(t) {
  let site;
  const notes = {
    [NOTE]: { title: 'My private title', body: 'NEO LAB' },
    [NOTE2]: { title: 'Diary', body: 'HIDDENWORD' },
  };
  const w = await bootAuth(t, {
    env,
    site: ({ db, desk, made, auth }) =>
      (site = makeSite({
        db,
        desk,
        made,
        host: 'hetu.example.com',
        readNote: async (e, id) => notes[id] || null,
        may: (e) => auth.isOwner(e),
      })),
  });
  await w.call('/login?rd=/');
  const make = (name, inlets, outlets, code = CODE()) => {
    const r = w.made.tool(E, 'artifact_make', { name, code, inlets, outlets });
    assert.ok(r.card, JSON.stringify(r));
    w.made.went(E, r.artifact, 1, 'ran');
    return r;
  };
  const letters = make('Letters', [T], [V]),
    tube = make('Tube', [V], []),
    board = () => w.desk.list(E).find((x) => x.layout.panes.some((p) => p.id === tube.card));
  const change = (fn) => {
    const b = board(),
      layout = structuredClone(b.layout);
    fn(layout);
    const r = w.desk.put(E, b.id, { name: b.name, version: b.version, layout });
    assert.equal(r.status, 200, r.error);
  };
  const note = (id, piece, y) => ({ id, app: 'note', piece, title: 'Taken from its text', x: 0, y, w: 360, h: 288 });
  change((l) => {
    l.panes.push(note('p-0123456789abcdef', NOTE, 900), note('p-1123456789abcdef', NOTE2, 1300), {
      id: 'button',
      app: 'button',
      name: 'Go',
      x: 960,
      y: 0,
      w: 288,
      h: 192,
    });
    l.panes.push({ id: 'cam', app: 'camera', x: 960, y: 600, w: 480, h: 360 });
    l.cables.push(
      { from: 'p-0123456789abcdef', out: 'text', to: letters.card, in: 'words' },
      { from: 'p-1123456789abcdef', out: 'text', to: letters.card, in: 'words' },
      { from: letters.card, out: 'video', to: tube.card, in: 'video' },
    );
  });
  const words = 'p-0123456789abcdef',
    all = [letters.card, tube.card, words, 'p-1123456789abcdef', 'button'],
    look = (more = {}, name = 'lab') => site.look(E, { board: board().id, title: 'Neotype Lab', ...more }, name);
  return Object.assign(w, { notes, site, board, change, letters, tube, words, all, look });
}
const by = (r, name) => r.cards.find((c) => c.name === name);

test('at first: every card that can go is ticked, but no note; what a hidden note may have reached starts as new', async (t) => {
  const w = await boot(t);
  w.made.keep(E, w.letters.card, { state: JSON.stringify({ last: 'HIDDENWORD' }) });
  const r = await w.look();
  assert.equal(r.status, 200);
  assert.equal(r.hold, undefined);
  assert.deepEqual(
    r.cards
      .filter((c) => c.on)
      .map((c) => c.name)
      .sort(),
    ['Go', 'Letters', 'Tube'],
  );
  assert.match(by(r, 'Webcam').why, /can’t go on a website yet/);
  assert.equal(by(r, 'Letters').keeps, false);
  assert.equal(by(r, 'Tube').keeps, false, 'also through another card');
  assert.deepEqual(by(r, 'Letters').after, ['Note', 'Note']);
  assert.deepEqual(by(r, 'Letters').saved, { last: 'HIDDENWORD' }, 'the window still shows it');
  assert.equal((await w.site.online(E, r.chosen, 'lab', r.hash)).status, 200);
  const { page } = w.site.page('lab');
  for (const s of [
    'HIDDENWORD',
    'NEO LAB',
    'Diary',
    'My private title',
    'Taken from its text',
    'Webcam',
    E,
    w.letters.card,
    w.letters.artifact,
    w.words,
    NOTE,
  ])
    assert.ok(!page.includes(s), s);
  assert.match(page, /<title>Neotype Lab<\/title>/);
  assert.match(page, /"in":\[\]/, 'no socket for the notes that stayed');
  new vm.Script(scriptOf(page));
});

test('ticked notes go with their words, then what the cards saved goes too; a tick for a saved value counts by itself', async (t) => {
  const w = await boot(t);
  w.made.keep(E, w.letters.card, { state: JSON.stringify({ last: 'SAVEDWORD' }) });
  let r = await w.look({ cards: w.all });
  assert.equal(by(r, 'Letters').keeps, true);
  assert.equal(r.cards.find((c) => c.id === w.words).words, 'NEO LAB');
  await w.site.online(E, r.chosen, 'lab', r.hash);
  let { page } = w.site.page('lab');
  for (const s of ['NEO LAB', 'HIDDENWORD', 'SAVEDWORD']) assert.ok(page.includes(s), s);
  const some = w.all.filter((x) => x !== 'p-1123456789abcdef');
  r = await w.look({ cards: some });
  assert.equal(by(r, 'Letters').keeps, false);
  r = await w.look({ cards: some, saved: { [w.letters.card]: true } });
  assert.equal(by(r, 'Letters').keeps, true, 'by its own tick');
  await w.site.online(E, r.chosen, 'lab', r.hash);
  ({ page } = w.site.page('lab'));
  assert.ok(page.includes('SAVEDWORD') && !page.includes('HIDDENWORD'));
  // Opened again it's as it went out, until another card that stays leads there.
  assert.equal(by(await w.site.look(E, { board: w.board().id }), 'Letters').keeps, true);
  w.change((l) => {
    l.panes.push({ id: 'p-2123456789abcdef', app: 'note', piece: NOTE2, x: 0, y: 1700, w: 360, h: 288 });
    l.cables.push({ from: 'p-2123456789abcdef', out: 'text', to: w.letters.card, in: 'words' });
  });
  const again = await w.site.look(E, { board: w.board().id });
  assert.equal(again.name, 'lab');
  assert.equal(again.title, 'Neotype Lab');
  assert.equal(by(again, 'Letters').keeps, false, 'asked again');
});

test('only what’s named goes: a word in any other field of a card, a cord or a board isn’t on the page', async (t) => {
  const w = await boot(t),
    b = w.board();
  const marked = structuredClone(b);
  marked.name = 'ZQX-board';
  for (const p of marked.layout.panes) {
    for (const k of [
      'title',
      'prompt',
      'blanks',
      'front',
      'watch',
      'by',
      'folderName',
      'note',
      'called',
      'busy',
      'anything',
    ])
      p[k] = `ZQX-${p.app}-${k}`;
    if (p.ports) for (const x of [...p.ports.in, ...p.ports.out]) x.about = 'ZQX-about';
  }
  for (const c of marked.layout.cables) c.label = c.note = 'ZQX-cord';
  marked.layout.view = { anything: 'ZQX-view' };
  const list = w.desk.list;
  w.desk.list = () => [marked];
  const kept = w.made.card;
  w.made.card = (...a) => ({
    ...kept(...a),
    outs: { video: 'ZQX-out' },
    problem: 'ZQX-problem',
    called: 'ZQX-called',
  });
  t.after(() => Object.assign(w.desk, { list }));
  const r = await w.look({ cards: w.all });
  assert.equal(r.hold, undefined);
  await w.site.online(E, r.chosen, 'lab', r.hash);
  assert.deepEqual(w.site.page('lab').page.match(/ZQX.{0,30}/g), null);
  assert.deepEqual(EVERY, ['name', 'x', 'y', 'w', 'h', 'colour']);
  assert.deepEqual(KINDS, { made: ['code', 'saved'], note: ['words'], button: [], slider: ['value'] });
});

test('the server decides: what can’t go is refused at the look and at the press, whatever the browser ticks', async (t) => {
  const w = await boot(t),
    r = await w.look({ cards: ['cam', w.tube.card] });
  assert.deepEqual(r.chosen.cards, [w.tube.card]);
  w.made.tool(E, 'artifact_update', { artifact: w.tube.artifact, from_version: 1, code: CODE('/* new */') });
  const after = await w.site.online(E, r.chosen, 'lab', r.hash);
  assert.equal(after.status, 409, 'code that hasn’t run here');
  assert.equal((await w.look({ cards: ['cam'] })).hold, 'Tick at least one card.');
  assert.equal((await w.look({ title: ' ' })).hold, 'Give the page a name.');
  assert.match((await w.site.look(E, { board: 'nope', title: 'x' }, 'lab')).no, /isn’t saved/);
  w.desk.locks.set(E, [w.letters.card], true);
  assert.match(by(await w.look(), 'Letters').why, /sensitive/);
});

test('an id or the owner’s address in what a card saved holds the page back, and says which card', async (t) => {
  const w = await boot(t);
  for (const bad of [w.tube.card, w.board().id, NOTE2, w.letters.artifact, E]) {
    if (bad.length < 10) continue;
    w.made.keep(E, w.letters.card, { state: JSON.stringify({ of: `x${bad}y` }) });
    const r = await w.look({ cards: w.all });
    assert.match(r.hold || '', /“Letters” holds an address or an id/, bad);
    assert.equal(r.hash, undefined);
    assert.equal((await w.look({ cards: w.all, saved: { [w.letters.card]: false } })).hold, undefined);
  }
});

test('an id is found where two cards’ code begins to differ, and an address in any spelling, in a name too', async (t) => {
  const w = await boot(t),
    id = w.letters.artifact,
    other = id.slice(0, -4) + (id.endsWith('0000') ? '1111' : '0000');
  for (const [card, holds] of [
    [w.letters, id],
    [w.tube, other],
  ]) {
    const r = w.made.tool(E, 'artifact_update', {
      artifact: card.artifact,
      from_version: 1,
      code: CODE(`/* ${holds} */`),
    });
    w.made.went(E, card.artifact, r.version ?? 2, 'ran');
  }
  assert.match((await w.look()).hold || '', /“Letters” holds an address or an id/);

  const v = await boot(t),
    [user, host] = E.split('@');
  for (const bad of [E.toUpperCase(), `${user}%40${host}`, `mailto:${encodeURIComponent(E).toLowerCase()}?x`]) {
    v.made.keep(E, v.letters.card, { state: JSON.stringify({ of: bad }) });
    assert.match((await v.look({ cards: v.all })).hold || '', /“Letters” holds an address or an id/, bad);
  }
  v.made.keep(E, v.letters.card, { state: null });
  assert.match((await v.look({ by: E.toUpperCase() })).hold, /The page’s name or “By” holds/);
  assert.match((await v.look({ title: `by ${v.tube.card}` })).hold, /The page’s name or “By” holds/);
  assert.ok(finds(['fran.x+y@example.com']).test('to=Fran%2Ex%2by%40example.com'));
  assert.ok(!finds(['fran.x@example.com', 'desk']).test('franQx@example.com desk'));
  assert.ok(!finds([]).test('anything'));
});

test('cards that are too large together: it stops at the limit, rather than holding them all', async (t) => {
  const w = await boot(t);
  w.change((l) => {
    const one = l.panes.find((p) => p.id === w.tube.card);
    for (let i = 0; i < 30; i++) l.panes.push({ ...one, id: `p-${String(i).padStart(16, '0')}`, y: 3000 + 400 * i });
  });
  let read = 0;
  const page = w.made.page;
  w.made.page = async (...a) => {
    read++;
    return (await page(...a)) + 'x'.repeat(1 << 20);
  };
  const r = await w.look();
  assert.ok(r.cards.filter((c) => c.on).length > 30);
  assert.equal(r.hold, 'These cards are too large together. Tick fewer cards.');
  assert.equal(r.hash, undefined);
  assert.ok(read <= 12, `no page after that is read: ${read}`);
});

test('what the next update changes on a board: names, cords, places, words, and one card in place of a board', async (t) => {
  const w = await boot(t),
    r = await w.look({ cards: w.all, by: 'fran', spread: false });
  await w.site.online(E, r.chosen, 'lab', r.hash);
  assert.equal((await w.look({ cards: w.all, by: 'fran', spread: false })).hash, r.hash);
  w.notes[NOTE].body = 'NEW WORDS';
  w.change((l) => {
    l.panes.find((p) => p.id === 'button').name = 'Again';
    l.panes.find((p) => p.id === w.tube.card).x += 4800;
    l.cables = l.cables.filter((c) => c.out !== 'video');
  });
  const { changes: c } = await w.look({ cards: w.all, spread: false });
  assert.deepEqual(c.by, { was: 'fran', now: '' });
  assert.deepEqual(c.named, [{ was: 'Go', now: 'Again' }]);
  assert.deepEqual(c.cords, { plugged: [], unplugged: [['Letters', 'Tube']] });
  assert.ok(c.moved.includes('Tube'));
  assert.equal(c.cards.length, 1);
  assert.deepEqual([c.cards[0].texts[0].was, c.cards[0].texts[0].now], ['NEO LAB', 'NEW WORDS']);
  assert.deepEqual((await w.site.look(E, w.letters.card, 'lab')).changes, { board: false, cards: [] });
  // In the story of the website a board is told by where its cards stood.
  const seen = w.site.story.one(E, 'lab', 1);
  assert.ok(seen.places.some((p) => p.name === 'Tube' && p.at.length === 4));
  assert.equal(w.site.story.list(E, { card: `board:${r.chosen.board}` }).name, 'lab');
});

test('the page: no text ends its script, cards’ frames get the sandbox and nothing more, and their start is written once', () => {
  const frame = (body) => `<!doctype html><head><meta charset="utf-8">${'S'.repeat(5000)}</head>${body}</html>`,
    bad = '</script><script>alert(1)</script><!--$&',
    card = (id, body) => ({
      id,
      kind: 'made',
      name: bad,
      x: 0,
      y: 0,
      w: 240,
      h: 240,
      colour: '',
      in: [],
      out: [],
      saved: { bad },
      framed: { kind: 'part', page: frame(body) },
    });
  const page = buildBoard({ title: bad, by: bad, cards: [card('c1', bad), card('c2', 'two')], cords: [] });
  assert.equal(page.match(/<script/g).length, 1);
  assert.equal(page.match(/<\/script/g).length, 1);
  assert.ok(!page.includes('<!--'));
  assert.equal(page.match(/S{5000}/g).length, 1);
  assert.doesNotMatch(page, /%[A-Z]+%/);
  new vm.Script(scriptOf(page));
  const framed = ['a1b', 'a2b', 'ab', 'aab'].map((x) => ({ kind: 'part', page: `HEAD${x}TAIL` })),
    { starts, pages } = shareStarts([...framed, { kind: 'page', page: 'x' }]);
  pages.forEach(([i, middle], n) =>
    assert.equal(starts[i][0] + middle + starts[i][1], [...framed, { page: 'x' }][n].page),
  );
  const player = fs.readFileSync(new URL('../../src/site/board.js', import.meta.url), 'utf8');
  assert.match(player, /setAttribute\('sandbox', 'allow-scripts'\)/);
  assert.equal(player.match(/sandbox'/g).length, 1);
  assert.doesNotMatch(player, /innerHTML|\.allow\b|setAttribute\('allow'|fetch\(|localStorage/);
});

test('the page has the colours and sizes its own styles use, and every blank is filled in', () => {
  const html = fs.readFileSync(new URL('../../src/site/board.html', import.meta.url), 'utf8');
  assert.equal(
    html.match(/<style>%(LOOK|STYLE)%<\/style>/g)?.length,
    2,
    'both, and no styles written in the page itself',
  );
  assert.equal(html.match(/<style>/g).length, 2);
  const page = buildBoard({ title: 'Lab', cards: [], cords: [] }),
    css = [...page.matchAll(/<style>([\s\S]*?)<\/style>/g)].map((m) => m[1]).join('\n'),
    used = new Set([...css.matchAll(/var\((--[\w-]+)\)/g)].map((m) => m[1]));
  assert.ok(used.has('--font-body') && used.has('--bg'));
  // --line and the like are set by the player on each card.
  const set = new Set([...page.matchAll(/(--[\w-]+)['"]?\s*[:,]/g)].map((m) => m[1]));
  assert.deepEqual(
    [...used].filter((v) => !set.has(v)),
    [],
  );
});

test('a note’s words: files, pictures and private addresses stay home', () => {
  const words = (s) => openWords(s, 'hetu.home.test');
  assert.equal(words('![a cat](/desk/files/0123456789abcdef/cat.png#1x1) hi'), 'a cat hi');
  assert.equal(words('[plan](/desk/files/0123456789abcdef/plan.pdf)'), 'plan');
  assert.equal(
    words('[box](https://invento.home.test/box/1) and https://garden.home.test/t/1.'),
    'box and (a private address)',
  );
  assert.equal(words('[site](https://neotype.hetu.home.test/)'), '[site](https://neotype.hetu.home.test/)');
  assert.equal(words('[a](https://a.example/x) https://b.example'), '[a](https://a.example/x) https://b.example');
});

test('over the web: the look takes ticks, and the press needs a check for exactly this page', async (t) => {
  const w = await boot(t),
    post = (p, body) => w.call(p, { method: 'POST', body, headers: { origin: w.base } }),
    ask = { board: w.board().id, title: 'Neotype Lab', cards: w.all, saved: { [w.tube.card]: false } };
  w.made.keep(E, w.tube.card, { state: JSON.stringify({ last: 'KEPT' }) });
  let r = await post('/desk/api/site/board', { ...ask, name: 'lab' });
  assert.equal(r.status, 200);
  const seen = await r.json();
  assert.equal(seen.cards.find((c) => c.id === w.tube.card).keeps, false);
  assert.match(seen.hash, /^[0-9a-f]{64}$/);
  assert.equal((await post('/desk/api/site/board', { name: 'lab' })).status, 400);
  assert.equal(
    (await w.call('/desk/api/site/board', { method: 'POST', body: ask })).status,
    403,
    'not from another page',
  );

  await w.call('/login?check=add&rd=/');
  const d = device(w.base);
  const { options } = await (await post('/desk/api/passkeys/new')).json();
  assert.equal((await post('/desk/api/passkeys', d.make(options))).status, 200);
  const pass = async (of) => {
    const { options } = await (await post('/desk/api/passkeys/ask', { step: 'publish', of })).json();
    assert.equal((await post('/desk/api/passkeys/check', d.sign(options))).status, 200);
  };
  const press = { ...seen.chosen, name: 'lab', hash: seen.hash };
  r = await post('/desk/api/site/online', press);
  assert.equal(r.status, 428);
  assert.deepEqual((await r.json()).check, { way: 'passkey', step: 'publish', of: seen.hash });
  await pass(seen.hash);
  assert.notEqual(
    (await post('/desk/api/site/online', { ...press, saved: { [w.tube.card]: true } })).status,
    200,
    'a tick changed after the look makes another page',
  );
  assert.equal((await w.call('/site/lab')).status, 404);
  await pass(seen.hash);
  assert.equal((await post('/desk/api/site/online', press)).status, 200);
  r = await w.call('/site/lab');
  assert.equal(r.status, 200);
  assert.equal(r.headers.get('content-security-policy'), SITES_HEADERS['Content-Security-Policy']);
  assert.equal(r.headers.get('set-cookie'), null);
  assert.match(await r.text(), /Neotype Lab/);
});
