// A look of one's own (desk/custom/looks.js): what may be in it, that words stay readable whatever was picked, and who can put one to use.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {
  BAD,
  changesIn,
  chartLook,
  cleanLook,
  contrast,
  KEEPS,
  LOOK_COLOURS,
  LOOK_PARTS,
  LOOK_SIZES,
  lookCss,
  MAX_LOOK,
  MAX_NAMES,
  namesFor,
  notesLook,
  ownNames,
  partsNamed,
  readable,
  sameLook,
} from '../../desk/custom/looks.js';
import { framePage } from '../../src/custom/made.js';
import { bootAuth } from '../helpers.js';
import { wholeDesk } from '../source.js';

const E = 'fran@example.com',
  every = (v) => Object.fromEntries(Object.keys(LOOK_COLOURS).map((k) => [k, v]));
const css = fs.readFileSync(new URL('../../desk/guide/card.css', import.meta.url), 'utf8');

test('Hetu’s own values here are those of card.css', () => {
  const dark = /:root:where\(\[data-scheme="dark"\]\) \{([^}]*)\}/.exec(css)[1],
    first = css.slice(0, css.indexOf('@media')),
    of = (text, k) => new RegExp(`${k}: ([^;]+);`).exec(text)?.[1].trim();
  for (const [k, [light, night]] of Object.entries(LOOK_COLOURS)) {
    assert.equal(of(first, k), light, `${k} in light`);
    assert.equal(of(dark, k), night, `${k} in dark`);
  }
  assert.deepEqual([of(first, '--bad'), of(dark, '--bad')], BAD);
  const px = (v) => (v.endsWith('ms') ? parseFloat(v) : v === '0' ? 0 : parseFloat(v));
  for (const [k, [own, low, high]] of Object.entries(LOOK_SIZES)) {
    assert.equal(px(of(first, k)), own, k);
    assert.ok(low <= own && own <= high, k);
  }
});

test('only checked numbers, colours and names come through', () => {
  assert.equal(cleanLook(null), null);
  for (const no of [
    undefined,
    1,
    'red',
    [],
    {},
    { all: [] },
    { light: 'x', parts: 3 },
    { all: null, light: null, dark: null, parts: null },
  ])
    assert.equal(cleanLook(no), null);
  assert.deepEqual(
    cleanLook({
      light: {
        '--accent': '#ABCDEF',
        '--bad': '#000000',
        '--made-up': '#111111',
        '--fg': 'red',
        '--dim': 'url(//x.y)',
        '--bg': '#fff',
        '--well': '#123456;} *{',
      },
    }).light,
    { '--accent': '#abcdef' },
  );
  assert.equal(cleanLook({ light: { '--fg': LOOK_COLOURS['--fg'][0] } }), null, 'Hetu’s own is no change');
  const all = {
    '--t-0': '99rem',
    '--radius': '-4px',
    '--s-3': '24px',
    '--target': '1px',
    '--fade': '999ms',
    '--button': 'calc(1px)',
    '--s-1': '1e3px',
    '--s-2': 9,
    '--tick': '2rem;',
  };
  assert.deepEqual(cleanLook({ all }).all, { '--t-0': '1.375rem', '--s-3': '1.5rem', '--fade': '600ms' });
  const parts = JSON.parse(
    '{"__proto__":{"line":4},"constructor":{"line":4},"chart":{"line":999,"kind":1.4,"dots":"1","grid":null,"evil":3,"fill":1e999},"chart/mine":{"line":2},"button/other":{"height":40},"button/quiet":{"corners":8},"my-dial":{"corners":2,"kind":1},"my-dial/big":{"words":1},"Bad":{"line":2},"a/b/c":{"line":2},"a\\"]":{"line":2},"a\\\\":{"line":2},"a\\n":{"line":2},"a]{}":{"line":2},"list":[3],"-x":{"line":2}}',
  );
  assert.deepEqual(cleanLook({ parts }).parts, {
    chart: { kind: 1, line: 8 },
    'button/quiet': { corners: 8 },
    constructor: { line: 4 },
    'my-dial': { corners: 2 },
    'my-dial/big': { words: 12 },
  });
  assert.equal({}.line, undefined);
  const many = cleanLook({ parts: Object.fromEntries(Array.from({ length: 300 }, (_, i) => [`p${i}`, { line: 3 }])) });
  assert.equal(Object.keys(many.parts).length, MAX_NAMES);
  assert.deepEqual(cleanLook(cleanLook({ all, parts })), cleanLook({ all, parts }), 'cleaning again changes nothing');
  assert.ok(
    sameLook(
      cleanLook({ all: { '--s-3': '24px', '--t-0': '99rem' } }),
      cleanLook({ all: { '--t-0': '22px', '--s-3': '1.5rem' } }),
    ),
    'in whatever order it came',
  );
  assert.equal(changesIn(cleanLook({ all, parts })), 9);
});

test('nothing a card sent stands in the styles', () => {
  const odd = 'x;}body{background:url(https://bad.example)}/*',
    raw = {
      all: { '--t-0': odd, '--s-3': '2rem' },
      light: { ...every(odd), '--fg': '#000000' },
      dark: { [odd]: '#000000' },
      parts: {
        [odd]: { line: 3 },
        chart: { line: odd },
        'text-box': { edge: 1, corners: 3, [odd]: 2 },
        mine: { line: 3 },
      },
    };
  for (const how of [{}, { page: 'card', names: ['mine', odd] }]) {
    const out = lookCss(raw, how);
    assert.ok(out.includes('border-bottom-color'));
    assert.doesNotMatch(out, /bad\.example|url\(|\/\*|@import|undefined|NaN/);
    assert.equal(out.split('{').length, out.split('}').length);
  }
  assert.equal(lookCss({ all: { x: 1 } }), '');
  assert.equal(lookCss(null), '');
});

test('words can be read whatever was picked, on Hetu’s own backgrounds too', () => {
  const picks = [
    '#000000',
    '#ffffff',
    '#808080',
    '#ff0000',
    '#00ff00',
    '#0000ff',
    '#ffff00',
    '#c23a2b',
    '#ff8577',
    '#7a7a00',
  ];
  for (const back of picks)
    for (const front of picks) {
      const mix = { ...every(front), '--surface': back, '--bg': back, '--well': back },
        { look } = readable(cleanLook({ light: mix, dark: mix }));
      for (const [side, i] of [
        ['light', 0],
        ['dark', 1],
      ]) {
        const v = (k) => look[side][k] || LOOK_COLOURS[k][i],
          on = [v('--surface'), v('--bg'), v('--well'), LOOK_COLOURS['--surface'][i], LOOK_COLOURS['--bg'][i]];
        for (const [k, least] of [
          ['--fg', 7],
          ['--dim', 4.5],
          ['--theme', 4.5],
          ['--accent', 3],
        ])
          for (const u of on)
            assert.ok(contrast(v(k), u) >= least, `${side} ${k} ${v(k)} on ${u}, from ${front} on ${back}`);
        for (const u of on) assert.ok(contrast(BAD[i], u) >= 4.5, `a problem’s red on ${u} (${side})`);
      }
    }
  assert.deepEqual(readable(null), { look: null, stronger: 0 });
  const plain = cleanLook({ all: { '--radius': '0rem' }, light: { '--accent': '#2d6cc0' } });
  assert.deepEqual(readable(plain), { look: plain, stronger: 0 }, 'one that’s fine stays as it is');
});

test('where Hetu asks, its own look stays', () => {
  const out = lookCss({
    all: { '--t-0': '1.3rem' },
    light: { '--surface': '#fff0f0' },
    parts: { button: { fill: 1 }, 'text-box': { edge: 2 } },
  });
  assert.ok(out.includes(`:root ${KEEPS} { `));
  assert.match(out, /data-asks[^{]*\{[^}]*--surface: #1b1a16/);
  assert.doesNotMatch(out, /light-dark/, 'a canvas can’t read that');
  assert.match(out, /:where\(dialog/);
  for (const rule of out.split('\n').filter((l) => l.includes('.card-root'))) {
    assert.ok(rule.includes(`:not(${KEEPS} *)`), rule);
    assert.ok(/^:where\(/.test(rule), 'a style of a card’s own wins');
  }
});

test('the marks in the bar that warn keep Hetu’s own look', () => {
  const desk = wholeDesk();
  for (const name of ['safe', 'unlocked', 'trusted', 'halt', 'fixes'])
    assert.match(desk, new RegExp(`ui\\.${name} = el\\('button', \\{ class: '[^']+', 'data-own-look': ''`), name);
  const out = lookCss({ light: { '--accent': '#808080' } });
  assert.match(out, /\.trusted\[data-own-look\] \{ background: var\(--surface\)/);
  assert.match(out, /\.few-turn\[data-own-look\], \.trusted/, 'and the arrow, while the shield is folded away');
  assert.match(out, /\.bar > \[data-own-look\] \{ --accent: #d8590f; \}/);
});

test('a card’s page gets a name only when its own code has it', () => {
  const look = cleanLook({
    parts: { 'my-dial': { corners: 2 }, 'my-dial/big': { corners: 3 }, secret: { corners: 4 }, chart: { line: 5 } },
  });
  assert.deepEqual(partsNamed('<p data-part="my-dial/big"></p>'), ['my-dial/big']);
  assert.deepEqual(partsNamed('<p title="my-dial">'), []);
  assert.deepEqual(namesFor(look, ['my-dial/big']), ['my-dial', 'my-dial/big']);
  assert.deepEqual(namesFor(look, []), []);
  assert.deepEqual(ownNames(look), ['my-dial', 'my-dial/big', 'secret']);
  const out = lookCss(look, { page: 'card', names: ['my-dial'] });
  assert.match(out, /data-part="my-dial"/);
  assert.doesNotMatch(out, /secret|my-dial\/big"/);
  assert.doesNotMatch(lookCss(look), /my-dial|secret/, 'the desk itself has none');
  assert.deepEqual(chartLook(look), { line: 5 });
  assert.equal(chartLook({ parts: { secret: { line: 3 } } }), null);
  assert.deepEqual([...LOOK_PARTS.keys()], ['text-box', 'chart', 'button', 'notes']);
});

test('a look is kept clean, and only a card agents may see can set it', async (t) => {
  const w = await bootAuth(t, { env: { OWNER_EMAILS: E, SIGNIN_EMAILS: E }, dev: E });
  const put = (body, origin = w.base) => w.call('/desk/api/settings', { method: 'PUT', body, headers: { origin } }),
    now = async () => (await (await w.call('/desk/api/state')).json()).settings.look ?? null;
  await w.call('/login?rd=/');
  await w.call('/desk/api/state');
  const { db, desk, made } = w;
  const card = made.tool(E, 'artifact_make', { name: 'Looks', about: 'Offers a look', code: '<p>hi</p>' }).card;
  const look = { light: { '--accent': '#2d6cc0', '--fg': 'url(x)' }, parts: { chart: { line: 4 } } },
    clean = { all: {}, light: { '--accent': '#2d6cc0' }, dark: {}, parts: { chart: { line: 4 } } };
  assert.equal((await put({ look, card }, 'https://evil.example')).status, 403);
  assert.equal((await put({ look, card: 'p-0000000000000000' })).status, 404);
  assert.equal((await put({ look })).status, 404);
  assert.equal(await now(), null);
  const ok = await put({ look, card });
  assert.equal(ok.status, 200);
  assert.deepEqual((await ok.json()).settings.look, clean);
  assert.deepEqual(await now(), clean);
  for (const no of [{}, [], 'x', 7, { light: { '--fg': 'red' } }, { all: { '--t-0': 'x'.repeat(9000) } }])
    assert.equal((await put({ look: no, card })).status, 400);
  const long = {
      parts: Object.fromEntries(
        Array.from({ length: 24 }, (_, i) => [
          `${'n'.repeat(29)}${i}`,
          { edge: 1, line: 3, fill: 1, corners: 3, height: 40, sides: 3, words: 14, weight: 1 },
        ]),
      ),
    },
    was = await put({ look: long, card });
  assert.equal(was.status, JSON.stringify(cleanLook(long)).length > MAX_LOOK ? 400 : 200);
  await put({ look, card });
  assert.deepEqual((await (await put({ marks: false })).json()).settings.look, clean, 'other settings leave it');
  // What's stored is cleaned again when read.
  db.prepare('UPDATE desk_settings SET look = ?').run('{"light":{"--fg":"url(x)","--accent":"#2d6cc0"}}');
  assert.deepEqual(await now(), { all: {}, light: { '--accent': '#2d6cc0' }, dark: {}, parts: {} });
  db.prepare('UPDATE desk_settings SET look = ?').run('{broken');
  assert.equal(await now(), null);
  // A card that rows, items or feedback reach may not, since every other card would be told of what it sends.
  for (const shut of ['privateCards', 'rowCards']) {
    const had = desk[shut];
    desk[shut] = (...a) => new Set([...had(...a), card]);
    assert.equal((await put({ look, card })).status, 403, shut);
    desk[shut] = had;
  }
  await put({ look, card });
  assert.equal((await put({ look: null })).status, 200);
  assert.equal(await now(), null);
});

test('a custom card’s page can offer a look and wear one', () => {
  const page = framePage('<p>hi</p>');
  assert.match(page, /look\(how\)/);
  assert.match(
    page,
    /--surface: #ffffff[^<]*<\/style><script>/,
    'its styles stand right before the script that puts a look after them',
  );
  assert.match(page, /return \{ drawChart, makeSlider, wearChart, drawNotes, wearNotes \}/);
});

test('notes of music are drawn in one place, in the look in use', async () => {
  const { drawNotes, wearNotes } = await import('../../desk/shared/kit.js'),
    did = [];
  const x = {
    canvas: {},
    save() {},
    restore() {},
    beginPath() {},
    fill() {
      did.push(['fill', +x.globalAlpha.toFixed(2), x.fillStyle]);
    },
    stroke() {
      did.push(['line']);
    },
    roundRect(...a) {
      did.push(a);
    },
  };
  const list = [
    { from: 10, to: 32, at: 20, colour: 'red', strength: 0.5, now: true },
    { from: 40, to: 41, at: 20, colour: 'red' },
    { from: 0, to: 9, at: 20, colour: 'red', past: true, faint: 0.5, thick: 20 },
  ];
  drawNotes(x, list);
  assert.deepEqual(did, [
    [10, 17, 20, 6, 1],
    ['fill', 0.8, 'red'],
    [40, 17, 3, 6, 1],
    ['fill', 0.35, 'red'],
    [0, 10, 7, 20, 1],
    ['fill', 0.08, 'red'],
  ]);
  assert.deepEqual(notesLook({ parts: { notes: { corners: 90, height: 12, gap: 0, drawn: 1.4, waiting: 'x' } } }), {
    corners: 12,
    height: 12,
    gap: 0,
    drawn: 1,
  });
  assert.equal(notesLook(null), null);
  did.length = 0;
  drawNotes(x, [{ from: 5, at: 20, colour: 'red', strength: 0.5, hit: true }]);
  assert.deepEqual(
    did,
    [
      [5, 17, 5, 6, 1],
      ['fill', 0.65, 'red'],
    ],
    'a drum has no length',
  );
  did.length = 0;
  wearNotes({ corners: 12, height: 12, gap: 0, drawn: 1 });
  drawNotes(x, [list[0], list[1]]);
  wearNotes(null);
  assert.deepEqual(did, [
    [10.75, 14.75, 20.5, 10.5, 6],
    ['line'],
    ['fill', 0.8, 'red'],
    [40.75, 14.75, 1.5, 10.5, 1.5],
    ['line'],
  ]);
});
