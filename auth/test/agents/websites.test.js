// What an AI is told of a published website and of how a card is set (src/agents/websites.js, settings-told.js): Fran's own question about Neotype Lab.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { boot, E } from './agent-boot.js';
import { chatOf } from '../../src/agents/board-chat.js';
import { closedTo, makeXray } from '../../src/agents/xray.js';
import { settingsOf, simple } from '../../src/agents/settings-told.js';
import { makeWebsites, tapOf } from '../../src/agents/websites.js';
import { makeSite } from '../../src/cards/site.js';

const V = { name: 'video', type: 'video' },
  T = (name) => ({ name, type: 'text' }),
  NEXT = { name: 'next', type: 'trigger' };
const PART = (js = '') => `<main id="view"></main><script>${js}</script>`;
const PAGE = JSON.stringify({ kind: 'page', label: 'by fran', links: [], buttons: false });
/** A small Neotype Lab: Button into Palette, Palette into Letters, Letters into Camera, a Page card into Camera. Camera is online as "lab". */
async function lab(t) {
  const box = {};
  const d = await boot(t, {
    webs: ({ db, desk, made }) => {
      box.site = makeSite({ db, desk, made, host: 'hetu.example.com', aliases: ['lab.example.com'] });
      return (box.webs = makeWebsites({
        site: () => box.site,
        desk,
        made,
        closedTo: (e) => closedTo(desk, made, e),
      }));
    },
  });
  await d.join();
  await d.offers();
  const { made, desk } = d.site,
    board = made.tool(E, 'board_make', { name: 'Neotype Lab', author: 'claude' }).board.id,
    make = (name, inlets, outlets, cords = [], code = PART()) => {
      const r = made.tool(E, 'artifact_make', { name, code, inlets, outlets, cords, board });
      assert.ok(r.card, JSON.stringify(r));
      made.went(E, r.artifact, 1, 'ran');
      return r.card;
    },
    keep = (card, state, out) =>
      assert.equal(
        made.keep(E, card, {
          state: JSON.stringify(state),
          version: 1,
          by: 'you',
          turn: made.turns(E)[card],
          ...(out ? { out } : {}),
        }).status,
        200,
      ),
    palette = make('Palette', [NEXT], [T('colors')], [], PART("hetu.on('next', () => turn());")),
    letters = make('Letters', [T('colors')], [V], [{ from: palette, out: 'colors', to: 'this', in: 'colors' }]),
    camera = make('Camera', [V, T('page')], [V], [{ from: letters, out: 'video', to: 'this', in: 'video' }]),
    page = make('Page', [], [T('page')], [{ from: 'this', out: 'page', to: camera, in: 'page' }]);
  keep(palette, { mood: 'mix', count: 3, past: [1, 2, 3], apiKey: 'abc' });
  keep(page, { buttons: false }, { name: 'page', text: PAGE });
  const b = () => desk.list(E).find((x) => x.id === board),
    change = (fn) => {
      const is = b(),
        layout = structuredClone(is.layout);
      fn(layout);
      const r = desk.put(E, board, { name: is.name, version: is.version, layout });
      assert.equal(r.status, 200, r.error);
    };
  change((l) => {
    l.panes.push({ id: 'press', app: 'button', x: 0, y: 1200, w: 240, h: 160 });
    l.cables.push({ from: 'press', out: 'press', to: palette, in: 'next' });
  });
  const look = await box.site.look(E, camera, 'lab');
  assert.equal(look.no, undefined);
  assert.equal((await box.site.online(E, camera, 'lab', look.hash)).status, 200);
  const ask = async (words, card = chatOf(board), n = 0) => {
    assert.equal((await d.api('/desk/api/talks', 'POST', { card, words })).error, undefined);
    const job = await d.next(n);
    await d.say(job, { took: true });
    return job;
  };
  return {
    ...d,
    websites: box.site,
    webs: box.webs,
    made,
    desk,
    board,
    b,
    change,
    keep,
    ask,
    palette,
    letters,
    camera,
    page,
  };
}
const dataOf = (job) =>
  JSON.parse(job.request.words.slice(job.request.words.indexOf('Data (JSON')).replace(/^.*\n/, ''));

test('how does the click work on the published site?', async (t) => {
  const d = await lab(t),
    job = await d.ask('how does the click to change color work on the published site?');
  assert.deepEqual(dataOf(job).websites, [
    { website: 'lab', address: 'https://lab.hetu.example.com', made_from: d.camera },
  ]);
  const got = await d.use(job, 'card_read', { website: 'lab' });
  assert.deepEqual(got.a_click.sets_off, [{ card: d.palette, into: d.letters, inlet: 'colors' }]);
  assert.match(got.buttons, /nobody sees them/);
  assert.equal(got.label, 'by fran');
  assert.deepEqual(
    got.cords_that_stay_on_the_board.map((c) => [c.from, c.to]),
    [['press', d.palette]],
  );
  assert.deepEqual(got.runs_there.find((c) => c.card === d.palette).set_to, {
    mood: 'mix',
    count: 3,
    past: '[a list of 3 things]',
    apiKey: '[a text of 3 characters]',
  });
  assert.match(got.differs_from_the_board, /Nothing/);
  assert.ok(d.trail.some((e) => e.do === 'agent-website' && e.website === 'lab'));
  // How the Page card is set now, and Palette's code.
  assert.deepEqual((await d.use(job, 'card_read', { card: d.page })).set_to, { buttons: false });
  assert.match((await d.use(job, 'card_read', { card: d.palette })).code, /turn\(\)/);
  assert.match((await d.use(job, 'card_read', { website: 'other' })).problem, /No website by that name/);
});

test('what differs from the board now is told by name', async (t) => {
  const d = await lab(t);
  d.keep(d.palette, { mood: 'dusk', count: 3, past: [1], apiKey: 'new' });
  const { facts } = await d.webs.full(E, d.b(), 'lab');
  assert.deepEqual(facts.differs_from_the_board.cards, [{ card: d.palette, settings: ['mood', 'past', 'apiKey'] }]);
  assert.doesNotMatch(JSON.stringify(facts), /dusk/, 'a value of now isn’t public');
  // Once it's updated, the AI is told when, and which card it was about.
  const look = await d.websites.look(E, facts.made_from, 'lab');
  assert.equal((await d.websites.online(E, facts.made_from, 'lab', look.hash)).status, 200);
  const { updates } = (await d.webs.full(E, d.b(), 'lab')).facts;
  assert.deepEqual(
    updates.map((x) => [x.what, x.cards_changed]),
    [
      ['update', [d.palette]],
      ['put online', undefined],
    ],
  );
});

test('a card that’s closed by now is told by its kind alone, and nobody else’s website is told of', async (t) => {
  const d = await lab(t);
  let shut = [d.palette];
  const closed = makeWebsites({
    site: () => d.websites,
    desk: d.desk,
    made: d.made,
    closedTo: () => (p) => shut.includes(p.id),
  });
  const { facts } = await closed.full(E, d.b(), 'lab');
  assert.deepEqual(facts.runs_there[0], { card: d.palette, closed: true });
  assert.doesNotMatch(JSON.stringify(facts), /mix|Palette/);
  assert.ok(!JSON.stringify(facts.updates).includes(d.palette), 'nor when it changed');
  assert.deepEqual(facts.cords_that_stay_on_the_board, [{ from: 'press', to: d.palette }]);
  shut = [d.camera];
  const none = await closed.full(E, d.b(), 'lab');
  assert.match(none.facts.closed, /closed to you/);
  assert.equal(none.facts.runs_there, undefined);
  assert.equal(await closed.full('friend@example.com', d.b(), 'lab'), null);
  assert.deepEqual(closed.brief(E, { id: 'another', layout: { panes: [], cables: [] } }), []);
});

test('a second address is told while it shows the website', async (t) => {
  const d = await lab(t),
    A = 'lab.example.com',
    look = await d.websites.look(E, d.camera, 'lab', A);
  assert.equal((await d.websites.online(E, d.camera, 'lab', look.hash, '', A)).status, 200);
  assert.equal(d.webs.brief(E, d.b())[0].also_at, `https://${A}`);
  const { facts } = await d.webs.full(E, d.b(), 'lab');
  assert.equal(facts.also_at, `https://${A}`);
  assert.equal(facts.differs_from_the_board, 'Nothing: the page has what the board has now.');
  const none = await d.websites.look(E, d.camera, 'lab', '');
  assert.equal((await d.websites.online(E, d.camera, 'lab', none.hash, '', '')).status, 200);
  assert.equal(d.webs.brief(E, d.b())[0].also_at, undefined);
});

test('a setting is told when it’s simple, and never a key, an address, a place or something written', () => {
  const told = settingsOf({
    ...{ on: true, speed: 0.5, look: 'stripes', id: 'x1', 'hetu:kept': 1, latency: 3, plate: 'red', gap: 0.123456 },
    ...{ token: 'a', homeCity: 'Rome', last_name: 'Li', lat: 52.1, to: 'a@example.com', at: '52.12345, 4.98765' },
    ...{ call: '+31 6 1234 5678', site: 'example.com/x', code: 'a1b2c3d4e5f6a7' },
  });
  assert.deepEqual(told, {
    ...{ on: true, speed: 0.5, look: 'stripes', latency: 3, plate: 'red', gap: 0.123456 },
    ...{ token: '[a text of 1 characters]', homeCity: '[a text of 4 characters]' },
    ...{ last_name: '[a text of 2 characters]', lat: '[a number]', to: '[a text of 13 characters]' },
    ...{ at: '[a text of 17 characters]', call: '[a text of 15 characters]' },
    ...{ site: '[a text of 13 characters]', code: '[a text of 14 characters]' },
  });
  assert.equal(simple('text', 'x'.repeat(61)), '[a text of 61 characters]');
  assert.equal(simple('rows', { a: 1 }), '[a group of 1 values]');
  assert.equal(settingsOf('a text'), null);
  assert.equal(settingsOf(null), null);
});

test('no settings of a card that asks a site or leads to one, and none in the trail; a page taken offline is gone', async (t) => {
  const d = await lab(t),
    at = (id) => ({ p: d.b().layout.panes.find((p) => p.id === id), b: d.b() });
  assert.deepEqual(d.webs.setOf(E, at(d.page)), { set_to: { buttons: false } });
  const job = await d.ask('How is it set?');
  await d.use(job, 'card_read', { card: d.palette });
  await d.use(job, 'card_read', { website: 'lab' });
  assert.doesNotMatch(JSON.stringify(d.trail), /mix/);
  d.made.tool(E, 'artifact_make', {
    ...{ name: 'Weather', code: PART(), board: d.board, inlets: [T('in')], outlets: [], hosts: ['api.example.com'] },
    cords: [{ from: d.palette, out: 'colors', to: 'this', in: 'in' }],
  });
  assert.equal(d.webs.setOf(E, at(d.palette)), null, 'it leads to a card that asks a site');
  assert.deepEqual(d.webs.setOf(E, at(d.page)), { set_to: { buttons: false } });
  d.websites.offline('lab');
  assert.equal(await d.webs.full(E, d.b(), 'lab'), null);
  assert.deepEqual(d.webs.brief(E, d.b()), []);
});

test('of a board that came from someone else, only the address of its website', async (t) => {
  const d = await lab(t);
  d.made.foreign = () => true;
  const { facts, cards, strange } = await d.webs.full(E, d.b(), 'lab');
  assert.deepEqual([Object.keys(facts).sort(), cards, strange], [['address', 'note', 'website'], [], true]);
});

test('a click on each kind of page', () => {
  const c = (more) => ({ card: 'a', gives: 'video', code: '', ...more });
  assert.match(tapOf({ board: true, cards: [] }).does, /the cards themselves/);
  assert.match(tapOf({ cards: [c({ gives: '' })] }).does, /in the code of that card/);
  assert.deepEqual(tapOf({ cards: [c({ code: '<select id="colors">' }), c({ card: 'b' })] }).sets_off, [{ card: 'a' }]);
  assert.match(tapOf({ cards: [c({})] }).does, /does nothing/);
});

test('an AI in X-ray, which has no tools, gets it with the question, and how a card is set only when that card is pointed at', async (t) => {
  const d = await lab(t),
    sent = [];
  const ai = {
    minds: () => [{ id: 'claude', name: 'Claude', ready: true, models: ['m'] }],
    left: () => 5,
    asks: () => new Map(),
    state: () => ({}),
    aside: async (_, x) => {
      sent.push(x);
      return { cost: 0 };
    },
  };
  const { ask } = makeXray({ desk: d.desk, made: d.made, ai, isOwner: (e) => e === E, webs: d.webs }),
    say = async (more = {}) => {
      const r = await ask(
        E,
        { board: d.board, say: 'How does the click work?', who: 'claude', model: 'm', ...more },
        { signal: new AbortController().signal, begin() {}, tell() {} },
      );
      assert.equal(r.status, 200, r.error);
      return sent.at(-1).prompt;
    };
  d.keep(d.page, { buttons: true, note: 'x'.repeat(80) });
  const plain = await say(),
    web = /<website name="lab">\n([^]*?)\n<\/website>/.exec(plain)[1],
    k = (id) => /^(k\d+): .*$/m.exec(plain.split('\n').find((l) => l.includes(`"${id}"`)))[1];
  assert.match(web, new RegExp(`"sets_off":\\[\\{"card":"${k('Palette')}","into":"${k('Letters')}"`));
  assert.doesNotMatch(web, /p-[0-9a-f]{16}/, 'short names only');
  assert.doesNotMatch(plain, /How it's set now/);
  const pointed = await say({ cards: [d.page] });
  assert.match(pointed, /How it's set now:\n\{"buttons":true,"note":"\[a text of 80 characters\]"\}/);
});
