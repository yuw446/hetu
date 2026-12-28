// Charts people write themselves (desk/custom/shapes.js, src/custom/components.js): what comes out of one, and who may put which code to use, until when.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import vm from 'node:vm';
import {
  askFor,
  cleanShapes,
  componentIn,
  isChartName,
  MAX_ANSWER,
  MAX_NUMBERS,
  MAX_SHAPES,
  MAX_VALUES,
  plainShapes,
} from '../../desk/custom/shapes.js';
import { DRAW_HEADERS, drawPage, makeComponents, MAX_IN_USE } from '../../src/custom/components.js';
import { makeDesk } from '../../src/boards/desk.js';
import { makeMade } from '../../src/custom/made.js';
import { PAGES } from '../../src/system/docs.js';
import { bootAuth } from '../helpers.js';

const E = 'fran@example.com',
  card = (name = 'petals', body = 'return [{ is: "circle", cx: 1, cy: 1, r: 1, fill: "accent" }];') =>
    `<div class="card-chart"></div>\n<script type="hetu/chart" data-name="${name}">function draw({ values }) { ${body} }</script>`;
const shapes = (list) => cleanShapes(JSON.stringify(plainShapes(list)));

test('a chart is found in a card’s code by its type, with a name it may have', () => {
  assert.deepEqual(
    componentIn(
      '<script>x</script><script data-name="a-1" type=\'hetu/chart\'>one</script><script type="hetu/chart" data-name="b">two</script>',
    ),
    { name: 'a-1', code: 'one' },
  );
  for (const no of [
    '',
    'plain',
    card('chart'),
    card('button'),
    card('text-box'),
    card('Big'),
    card('-x'),
    card('a'.repeat(33)),
    '<script type="hetu/chart">x</script>',
    '<script type="hetu/chart" data-name="a">x',
    '<script type="hetu/charts" data-name="a">x</script>',
    '<script type="hetu/data" data-name="a">x</script>',
  ])
    assert.equal(componentIn(no), null, no.slice(0, 60));
  for (const no of [undefined, null, 3, ['a'], 'a b', 'a/b', '__proto__', 'a"']) assert.equal(isChartName(no), false);
  const from = performance.now();
  componentIn('<script '.repeat(30_000));
  componentIn('<script type="hetu/chart" data-name='.repeat(7000));
  assert.ok(performance.now() - from < 500, 'however odd the code');
});

test('what a chart is given is the numbers, cleaned, and nothing else a card sent', () => {
  const a = askFor(
    {
      values: [3, 'x', NaN, 5, '4'],
      names: ['a', 'b', 'c', 'd'],
      from: 'no',
      to: Infinity,
      marks: [1, [2, 'two'], ['x', 'y'], null],
      bars: 1,
      wide: 1e9,
      card: 'p-1',
      evil: 1,
    },
    { look: { fill: 20 }, dark: 1 },
  );
  assert.deepEqual(a, {
    values: [3, 5, 4],
    names: ['a', 'd', ''],
    from: 0,
    to: 5,
    marks: [
      [1, ''],
      [2, 'two'],
    ],
    bars: true,
    wide: 2000,
    dark: true,
    still: false,
    style: { kind: 0, line: 2, fill: 20, dots: 0, dot: 6, wide: 70, grid: 0 },
  });
  assert.deepEqual([askFor({ values: [2, 2] }).from, askFor({ values: [2, 2] }).to], [2, 3], 'to is always larger');
  for (const no of [null, {}, { values: 'abc' }, { values: Array(MAX_VALUES + 1).fill(1) }])
    assert.equal(askFor(no), null);
});

test('only checked shapes come out, made anew', () => {
  assert.deepEqual(
    shapes([
      {
        is: 'path',
        d: 'M0 0L1.5-2e1,3 4a1 1 0 01 5 5z',
        fill: 'accent',
        line: 'none',
        width: 900,
        see: -2,
        onclick: 'x',
        href: '//x',
      },
    ]).why,
    'Shape 1: a in d takes 7 numbers.',
    'flags have to be apart',
  );
  assert.deepEqual(
    shapes([
      {
        is: 'path',
        d: 'M0 0L1.5-2e1,3 4a1 1 0 0 1 5 5z',
        fill: 'accent',
        line: 'none',
        width: 900,
        see: -2,
        onclick: 'x',
        href: '//x',
      },
    ]).shapes,
    [
      {
        is: 'path',
        d: ['M', 0, 0, 'L', 1.5, -20, 3, 4, 'a', 1, 1, 0, 0, 1, 5, 5, 'z'],
        fill: 'accent',
        width: 50,
        see: 0,
      },
    ],
  );
  assert.deepEqual(
    shapes([{ is: 'text', x: 1, y: 2, size: 3, says: `<b>${'x'.repeat(60)}\u202e`, at: 'evil' }]).shapes,
    [{ is: 'text', x: 1, y: 2, size: 3, says: `<b>${'x'.repeat(37)}`, at: 'middle', width: 1, see: 1 }],
  );
  const dot = { is: 'circle', cx: 1, cy: 1, r: 1 };
  for (const no of [
    null,
    {},
    [],
    'x',
    [null],
    [{ is: 'image' }],
    [{ is: 'constructor' }],
    [{ is: '__proto__' }],
    [{ ...dot, cx: '1' }],
    [{ ...dot, r: -1 }],
    [{ ...dot, cy: 10_001 }],
    [{ ...dot, fill: 'url(#x)' }],
    [{ ...dot, fill: 'red' }],
    [{ ...dot, line: { a: 1 } }],
    [{ is: 'path' }],
    [{ is: 'path', d: 'L1 1' }],
    [{ is: 'path', d: ['M', 1] }],
    [{ is: 'path', d: ['M', 1, 1, 'url(x)', 2] }],
    [{ is: 'path', d: ['M', 1, 1, 'Z', 2] }],
    [{ is: 'path', d: ['M', 1, null] }],
    Array(MAX_SHAPES + 1).fill(dot),
    [{ is: 'path', d: ['M', ...Array(MAX_NUMBERS + 2).fill(1)] }],
  ])
    assert.ok(cleanShapes(JSON.stringify(plainShapes(no))).why, JSON.stringify(no).slice(0, 60));
  for (const no of [undefined, null, {}, 3, '', '[', `[${' '.repeat(MAX_ANSWER)}]`]) assert.ok(cleanShapes(no).why);
});

function boot() {
  const db = new DatabaseSync(':memory:'),
    desk = makeDesk({ db }),
    made = makeMade({ db, desk }),
    asleep = new Set(),
    charts = makeComponents({ db, desk, made, paused: (e, conn) => asleep.has(conn) });
  desk.list(E);
  let n = 0;
  const add = async (code = card(), conn = 'c1') => {
    const r = await made.use(E, 'artifact_make', { name: `Chart ${++n}`, about: 'x', code }, 'claude', conn);
    assert.equal(r.status, 200, r.message);
    return { made: r.artifact, card: r.card, key: charts.chartIn(made.get(E, r.artifact))?.key };
  };
  return { db, desk, made, charts, asleep, add };
}

test('put to use from its card, for that very code, and back again', async () => {
  const { made, charts, add } = boot(),
    a = await add();
  assert.equal(charts.use(E, { ...a, as: 'button' }).status, 400);
  assert.equal(charts.use(E, { ...a, as: 'beads' }).status, 400);
  assert.equal(charts.use(E, { ...a, as: 'chart', key: 'x' }).status, 409);
  assert.equal(charts.use(E, { ...a, as: 'chart', card: 'p-none' }).status, 404);
  assert.equal(charts.use('other@example.com', { ...a, as: 'chart' }).status, 404);
  assert.deepEqual(charts.list(E), []);
  assert.deepEqual(
    charts.use(E, { ...a, as: 'petals' }).draws.map((d) => [d.as, d.made, d.key]),
    [['petals', a.made, a.key]],
  );
  assert.deepEqual(
    charts.use(E, { ...a, as: 'chart' }).draws.map((d) => d.as),
    ['chart', 'petals'],
  );
  assert.deepEqual(charts.list('other@example.com'), []);
  assert.equal(charts.page('other@example.com', a.key), null);
  // A new version isn't in use before another press.
  assert.equal(
    (
      await made.use(
        E,
        'artifact_update',
        { artifact: a.made, from_version: 1, code: card('petals', 'return 2;') },
        'claude',
        'c1',
      )
    ).status,
    200,
  );
  assert.ok(charts.page(E, a.key).includes('return [{ is:'));
  assert.notEqual(charts.chartIn(made.get(E, a.made)).key, a.key);
  assert.deepEqual(
    charts.stop(E, 'chart').draws.map((d) => d.as),
    ['petals'],
  );
  assert.deepEqual(charts.stop(E).draws, []);
  assert.equal(charts.page(E, a.key), null);
});

test('it ends when its yes is taken back, its agent is paused or it’s deleted', async () => {
  const { made, charts, asleep, add } = boot(),
    a = await add(),
    b = await add(card('beads', 'return [];'), 'c2');
  charts.use(E, { ...a, as: 'chart' });
  charts.use(E, { ...b, as: 'beads' });
  assert.equal(charts.list(E).length, 2);
  asleep.add('c1');
  assert.deepEqual(
    charts.list(E).map((d) => d.as),
    ['beads'],
  );
  assert.equal(charts.page(E, a.key), null);
  assert.equal(charts.use(E, { ...a, as: 'chart' }).status, 409);
  asleep.clear();
  assert.equal(charts.list(E).length, 2);
  const stamp = made.get(E, a.made).stamp;
  assert.equal(made.takeBack(E, a.made, stamp).status, 200);
  assert.deepEqual(
    charts.list(E).map((d) => d.as),
    ['beads'],
    'and a later yes doesn’t bring it back by itself',
  );
  assert.equal(made.remove(E, b.made).status, 200);
  assert.deepEqual(charts.list(E), []);
  assert.equal(charts.stamp(E), '');
});

test('so many at once, and none that waits for a yes', async () => {
  const { db, charts, add } = boot();
  for (let i = 0; i < MAX_IN_USE; i++)
    assert.equal(charts.use(E, { ...(await add(card(`c${i}`))), as: `c${i}` }).status, 200);
  assert.equal(charts.use(E, { ...(await add(card('more'))), as: 'more' }).status, 400);
  const held = await add(card('held'));
  charts.stop(E, 'c0');
  db.prepare('UPDATE desk_made_versions SET held = 1 WHERE id = ?').run(held.made);
  assert.equal(charts.use(E, { ...held, as: 'held' }).status, 403);
});

test('the page it runs in is Hetu’s own, and reaches nothing', () => {
  const odd = '</script><img src=x onerror=alert(1)><!--<script>',
    html = drawPage(odd);
  assert.equal(html.match(/<\/script/g).length, 1);
  assert.ok(!html.includes('<img'));
  assert.ok(!html.includes('<!--'));
  const policy = DRAW_HEADERS['Content-Security-Policy'];
  for (const has of [
    'sandbox allow-scripts;',
    "default-src 'none'",
    "connect-src 'none'",
    'worker-src blob:',
    "frame-src 'none'",
    "frame-ancestors 'self'",
  ])
    assert.ok(policy.includes(has), has);
  assert.doesNotMatch(policy, /allow-same-origin|allow-forms|https?:/);
  const script = /<script>([^]*)<\/script>/.exec(html)[1];
  new vm.Script(script);
  new vm.Script(new Function(`${/PART = ("(?:[^"\\]|\\.)*")/.exec(script)[0].replace('PART =', 'return')}`)());
});

test('only a signed-in person puts one to use, from Hetu’s own page, and only its page is served', async (t) => {
  const w = await bootAuth(t, { env: { SIGNIN_EMAILS: E, OWNER_EMAILS: E }, dev: E });
  assert.equal((await w.call('/desk/made/draws/0123456789abcdef')).status, 401);
  await w.call('/login?rd=/');
  const r = await w.made.use(E, 'artifact_make', { name: 'Petals', about: 'x', code: card() }, 'claude'),
    a = await (await w.call(`/desk/api/made/${r.artifact}`)).json(),
    body = { as: 'chart', made: r.artifact, card: r.card, key: a.chart.key },
    origin = { origin: w.base };
  assert.equal(a.chart.name, 'petals');
  assert.equal((await w.call('/desk/api/draws', { method: 'PUT', body })).status, 403, 'not from elsewhere');
  assert.equal((await w.call(`/desk/made/draws/${body.key}`)).status, 404, 'not in use yet');
  assert.equal((await w.call('/desk/api/draws', { method: 'PUT', body, headers: origin })).status, 200);
  const page = await w.call(`/desk/made/draws/${body.key}`);
  assert.equal(page.status, 200);
  assert.equal(page.headers.get('content-security-policy'), DRAW_HEADERS['Content-Security-Policy']);
  assert.equal(page.headers.get('cache-control'), 'no-store');
  assert.deepEqual(
    [
      (await (await w.call('/desk/api/state')).json()).draws.length,
      (await (await w.call('/desk/api/changes')).json()).draws,
    ],
    [1, `chart ${body.key}`],
  );
  assert.deepEqual(
    (await (await w.call('/desk/api/draws', { method: 'DELETE', body: { as: 'chart' }, headers: origin })).json())
      .draws,
    [],
  );
  assert.equal((await w.call(`/desk/made/draws/${body.key}`)).status, 404);
});

test('the example in the docs draws', () => {
  const x = PAGES.find((p) => p.id === 'charts').examples[0],
    c = componentIn(x.code);
  assert.equal(c.name, 'petals');
  const draw = new Function(`${c.code}\n;return draw;`)();
  for (const values of [[3, 5, 4], [1], [2, 2], Array(80).fill(4)]) {
    const r = shapes(draw(askFor({ values, wide: 150 })));
    assert.ok(r.shapes?.length > values.length, r.why);
  }
});
