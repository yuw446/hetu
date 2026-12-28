// Web page cards (src/cards/web-page.js, page-text.js): which addresses there are, whose yes counts, where the server goes, and what's made of a page.
import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { makeDesk } from '../../src/boards/desk.js';
import { makeMade } from '../../src/custom/made.js';
import { makeAi } from '../../src/agents/ai.js';
import { makeSources } from '../../src/cards/sources.js';
import { newsOf, robotsAllow, robotsRules, webPages } from '../../src/cards/web-page.js';
import { pageText } from '../../src/cards/page-text.js';
import { closedKind } from '../../src/agents/own-gate.js';
import { keepLook, migrate, LAYOUT_VERSION } from '../../desk/boards/layout.js';
import { pageIn } from '../../desk/cards/source-rules.js';

const E = 'friend@example.com',
  PAGE = 'https://news.example.com/today';
const pane = (id, app, more = {}) => ({ id, app, x: 0, y: 0, w: 408, h: 312, ...more });
const html = (...lines) => `<title>News</title><body>${lines.map((l) => `<p>${l}</p>`).join('')}</body>`;
const LONG = 'A line that stands on the page every day and is long enough to count as text of its own, more or less.';

/** Hetu for someone who doesn't own it, with one Web page card, and a web of its own: web.pages[address] = what it answers. */
function boot({ url = PAGE, limits = {}, panes, way } = {}) {
  const db = new DatabaseSync(':memory:'),
    desk = makeDesk({ db }),
    made = makeMade({ db, desk, chains: () => ai }),
    clock = { at: Date.UTC(2026, 11, 28, 2) },
    now = () => clock.at++,
    web = { pages: { [PAGE]: html(LONG, 'One') }, asked: [], before: async () => {} };
  const get = async (at) => {
    web.asked.push(at);
    await web.before(at);
    const is = web.pages[at];
    const r = { status: is === undefined ? 404 : 200, type: 'text/html', packed: false, to: '', body: '' };
    Object.assign(r, typeof is === 'object' ? is : { body: is ?? '' });
    return { ...r, body: Buffer.from(r.body) };
  };
  desk.list(E);
  const put = (layout) => {
    const b = desk.list(E)[0],
      r = desk.put(E, 'desk', { name: 'Desk', version: b.version, layout: { v: LAYOUT_VERSION, ...layout } }, 'you');
    assert.equal(r.status, 200, r.error);
  };
  put({ panes: panes || [pane('w', 'source', { from: 'web', url })], cables: [] });
  const cardAt = (e, id) =>
      desk
        .list(e)
        .flatMap((b) => b.layout.panes)
        .find((p) => p.id === id),
    pages = webPages({ db, cardAt, get, now, limits, way, home: 'hetu.example.org', site: 'example.org' }),
    ai = makeAi({
      db,
      desk,
      sources: makeSources({ db, now, kinds: { web: pages } }),
      isOwner: () => false,
      keyFor: () => 'k',
      pause: async () => {},
      now,
      readNote: async () => null,
      outsOf: made.outsOf,
    });
  const b = { db, desk, made, ai, web, clock, put, pages };
  b.card = (id = 'w') => ai.state(E, 'desk').cards.find((c) => c.card === id);
  b.run = async (id = 'w') => {
    const r = ai.run(E, 'desk', id);
    for (let i = 0; i < 400; i++) {
      await new Promise((ok) => {
        setTimeout(ok, 2);
      });
      if (ai.state(E, 'desk').cards.every((c) => c.state === 'idle')) return r;
    }
    throw new Error('never settled');
  };
  return b;
}
const MINUTE = 60_000;

test('someone who doesn’t own this Hetu follows a page, and hears only what changed', async () => {
  const b = boot();
  assert.equal(b.pages.allow(E, 'w', PAGE).status, 200);
  await b.run();
  assert.equal(b.card().problem || '', '');
  assert.match(b.card().answer, /One/);
  assert.equal(b.card().news, '');
  b.clock.at += MINUTE;
  b.web.pages[PAGE] = html(LONG, 'Two *now*');
  await b.run();
  assert.equal(b.card().news, '- New: Two \\*now\\*\n- Gone: One');
  const changed = b.card().answeredAt;
  b.clock.at += MINUTE;
  await b.run();
  assert.equal(b.card().answeredAt, changed, 'nothing new, so nothing goes on');
  assert.ok(b.card().checkedAt > changed);
});

test('an address needs its own yes, also on a site that has one', async () => {
  const b = boot();
  await b.run();
  assert.match(b.card().problem, /Press Allow/);
  assert.equal(b.card().allowed, false);
  assert.deepEqual(b.web.asked, []);
  assert.equal(b.pages.allow(E, 'w', `${PAGE}?x=1`).status, 409, 'not the one on the card');
  assert.equal(b.pages.allow('other@example.com', 'w', PAGE).status, 404, 'not theirs');
  assert.equal(b.pages.allow(E, 'w', PAGE).status, 200);
  assert.equal(b.card().allowed, true);
  b.put({ panes: [pane('w', 'source', { from: 'web', url: `${PAGE}?told=secret` })], cables: [] });
  assert.equal(b.card().allowed, false);
  await b.run();
  assert.deepEqual(b.web.asked, []);
});

test('an agent places one, which waits, and never reads it', async () => {
  const b = boot({ panes: [] }),
    tool = (n, a) => b.made.tool(E, n, a);
  const r = tool('board_add_card', { board: 'desk', kind: 'web_page', page: 'news.example.com/today?key=hidden' }),
    p = b.desk.list(E)[0].layout.panes[0];
  assert.equal(p?.url, `${PAGE}?key=hidden`, JSON.stringify(r));
  assert.deepEqual([p.app, p.from, p.wait], ['source', 'web', true]);
  const set = (a) => tool('board_set_card', { board: 'desk', card: p.id, ...a });
  assert.match(set({ repo: 'me/app' }).message, /page, not repo/);
  assert.match(set({ page: 'http://127.0.0.1/' }).message, /public page/);
  assert.equal(set({ page: PAGE }).status, 200);
  assert.match(tool('board_add_card', { board: 'desk', kind: 'source', page: PAGE }).message, /repo, not page/);
  set({ page: `${PAGE}?key=hidden` });
  const seen = JSON.stringify(tool('board_get', { board: 'desk' }));
  assert.match(seen, /"kind":"web_page"/);
  assert.ok(seen.includes('today?…') && !seen.includes('hidden'));
  assert.equal(closedKind('board_set_card', { card: 'w' }, { panes: [p] }), '');
  assert.notEqual(
    closedKind('board_set_card', { card: 'g' }, { panes: [{ id: 'g', app: 'source', from: 'github' }] }),
    '',
  );
  assert.match(tool('card_howto', { kind: 'web_page' }).howto, /public web page/);
});

test('it goes where a page leads on the same site, and nowhere else', async () => {
  const b = boot({ limits: { again: 0 } }),
    said = async (to, status = 302) => {
      b.web.asked.length = 0;
      b.web.pages[PAGE] = { status, to };
      await b.run();
      return b.card().problem;
    };
  b.pages.allow(E, 'w', PAGE);
  b.web.pages['https://www.news.example.com/b'] = html(LONG);
  assert.equal(await said('https://www.news.example.com/b'), '');
  assert.match(await said('https://evil.example.net/'), /leads on to evil\.example\.net/);
  assert.ok(!b.web.asked.some((x) => x.includes('evil')));
  assert.match(await said('http://10.0.0.1/'), /can’t read/);
  assert.match(await said(PAGE), /keeps leading on/);
  assert.match(await said('', 403), /\(403\), so checking again won’t help/);
  const ours = boot({ url: 'https://pieces.example.org/x' });
  assert.equal(ours.pages.allow(E, 'w', 'https://pieces.example.org/x').status, 400, 'this Hetu’s own domain');
});

test('robots.txt is asked first, and a no is a no', async () => {
  const b = boot({ limits: { again: 0 } });
  b.pages.allow(E, 'w', PAGE);
  b.web.pages['https://news.example.com/robots.txt'] = 'User-agent: *\nDisallow: /today';
  await b.run();
  assert.match(b.card().problem, /robots\.txt/);
  assert.ok(!b.web.asked.includes(PAGE));
  const c = boot();
  c.pages.allow(E, 'w', PAGE);
  c.web.pages['https://news.example.com/robots.txt'] = { status: 503 };
  await c.run();
  assert.match(c.card().problem, /503/);
  assert.ok(!c.web.asked.includes(PAGE));
  for (const [text, path, is] of [
    ['', '/a', true],
    ['User-agent: *\nDisallow:', '/a', true],
    ['User-agent: *\nDisallow: /', '/a', false],
    ['User-agent: *\nDisallow: /\nAllow: /a', '/a/b', true],
    ['User-agent: other\nDisallow: /', '/a', true],
    ['User-agent: *\nDisallow: /\n\nUser-agent: Hetu\nDisallow: /b', '/a', true],
    ['User-agent: *\nDisallow: /*.pdf$', '/x/y.pdf', false],
    ['User-agent: *\nDisallow: /*.pdf$', '/x/y.pdf?a', true],
    ['User-agent: *\nDisallow: /a*b*c', '/a1b2c3', false],
    ['User-agent: *\nDisallow: /a$', '/a', false],
    ['User-agent: *\nDisallow: /a$', '/ab', true],
  ])
    assert.equal(robotsAllow(robotsRules(text), path), is, `${JSON.stringify(text)} ${path}`);
});

test('there’s an end to how many pages, how often, and how much', async () => {
  const two = [1, 2].map((n) => pane(`w${n}`, 'source', { from: 'web', url: `${PAGE}/${n}` }));
  const b = boot({ panes: two, limits: { pages: 1, perDay: 1, again: 0 } });
  b.web.pages[`${PAGE}/1`] = html(LONG);
  assert.equal(b.pages.allow(E, 'w1', `${PAGE}/1`).status, 200);
  assert.equal(b.pages.allow(E, 'w1', `${PAGE}/1`).status, 200, 'the same one again');
  assert.equal(b.pages.allow(E, 'w2', `${PAGE}/2`).status, 409);
  b.put({ panes: [two[1]], cables: [] });
  assert.equal(b.pages.allow(E, 'w2', `${PAGE}/2`).status, 200, 'the other one is closed');
  await b.run('w2');
  assert.match(b.card('w2').problem, /404/);
  await b.run('w2');
  assert.match(b.card('w2').problem, /1 looks in 24 hours/);
  const site = boot({ limits: { perSite: 1, again: 0 } });
  site.pages.allow(E, 'w', PAGE);
  await site.run();
  await site.run();
  assert.match(site.card().problem, /often enough/);
  const big = boot();
  big.pages.allow(E, 'w', PAGE);
  big.web.before = async (at) => {
    if (at === PAGE) throw new Error('too long');
  };
  await big.run();
  assert.match(big.card().problem, /over 2 MB/);
});

test('an address, from what someone types', () => {
  for (const [said, is] of [
    ['example.com/a#b', 'https://example.com/a'],
    [' http://Example.com ', 'https://example.com/'],
    ['https://example.com/a?b=c', 'https://example.com/a?b=c'],
    ...['', 'example', 'localhost', '127.0.0.1', 'https://[::1]/', 'https://a:b@example.com/', 'example.com:8080'].map(
      (x) => [x, ''],
    ),
    ...['ftp://example.com', 'javascript:alert(1)', 'x.internal', '2130706433', '0x7f.1', 'a b.com'].map((x) => [
      x,
      '',
    ]),
  ])
    assert.equal(pageIn(said), is, said);
});

test('the words of a page, without what stands round them or can’t be seen', () => {
  const lines = (t, type) => pageText(t, type)?.lines;
  const page = `<!doctype html><title>A &amp; B</title><nav>Menu</nav><main><h1>Hi&nbsp;<b>there</b></h1><p title="a>b">${LONG}${LONG}</p>
    <script>if (a < b) "</p>"</script><!-- no --><table><tr><td>Tea<td>£2</tr></table>1 < 2</main><footer>Foot</footer>`;
  assert.deepEqual(lines(page), ['Hi there', LONG + LONG, 'Tea £2', '1 < 2']);
  assert.equal(pageText(page).title, 'A & B');
  assert.deepEqual(lines('<nav>Only this</nav>'), ['Only this']);
  assert.deepEqual(lines('a\u202Eb\u0007'), ['a b']);
  assert.deepEqual(
    lines(
      '<rss><channel><title>F</title><item><title><![CDATA[<b>One</b>]]></title><pubDate>Mon</pubDate></item></channel></rss>',
      'application/rss+xml',
    ),
    ['One, Mon'],
  );
  assert.deepEqual(lines('{"a":1,"b":{"c":["x, \\"y\\" \\u00e9",true]},"d":[],"e":null}', 'application/json'), [
    'a: 1',
    'x, "y" é',
    'true',
    'e: null',
  ]);
  assert.equal(pageText('x', 'image/png'), null);
  assert.equal(pageText('Sorry', 'application/json'), null);
  assert.equal(pageText(html(...Array.from({ length: 900 }, (_, i) => `${i} ${LONG}`))).cut, true);
  // Whatever a stranger's page is made of, it's read in about its length.
  for (const s of ['<', '<a "', '<a x="', '<!--', '<script>', '<p', '&#', '</', '<title>', '<nav>', '<item>', '<td>']) {
    const began = performance.now();
    pageText(s.repeat(Math.floor(2e6 / s.length)));
    pageText(s.repeat(Math.floor(2e6 / s.length)), 'text/xml');
    pageText(`[${s}`.repeat(Math.floor(2e6 / (s.length + 1))), 'application/json');
    assert.ok(performance.now() - began < 6000, `${s}: ${performance.now() - began} ms`);
  }
});

test('JSON costs no more than its length, however deep it goes', () => {
  const deep = (n) => `${'['.repeat(n)}1${']'.repeat(n)}`,
    many = [
      deep(1e6),
      `[${Array.from({ length: 5000 }, () => deep(200)).join()}]`,
      `{"a":${'['.repeat(1e6)}`,
      `["${'\\u0041'.repeat(3e5)}`,
    ];
  for (const text of many) {
    const before = process.memoryUsage(),
      began = performance.now(),
      { lines } = pageText(text, 'application/json');
    const now = process.memoryUsage(),
      more = now.heapUsed + now.external - before.heapUsed - before.external;
    assert.ok(performance.now() - began < 2000, `${performance.now() - began} ms`);
    assert.ok(more < 60e6, `${more} bytes`);
    assert.ok(lines.join('').length <= 40_000);
  }
});

test('an owner turns it off for everyone, also what’s being read', async () => {
  const b = boot({ limits: { again: 0 } });
  b.pages.allow(E, 'w', PAGE);
  await b.run();
  b.web.before = async () => void b.pages.setAll('owner@example.com', false);
  await b.run();
  assert.match(b.card().problem, /turned off/);
  const n = b.web.asked.length;
  await b.run();
  assert.equal(b.web.asked.length, n, 'nothing is asked for');
  b.web.before = async () => {};
  b.pages.setAll('owner@example.com', true);
  await b.run();
  assert.equal(b.card().problem, '');
});

test('what’s no news', () => {
  const at = (...lines) => ({ lines });
  assert.deepEqual(newsOf(at('Tea, 3 minutes ago'), at('Tea, 2 hours ago')), []);
  assert.deepEqual(newsOf(at('a', 'b'), at('b', 'a')), []);
  assert.deepEqual(newsOf(at('a'), at('a', 'c', 'c')), ['New: c']);
});

test('a page from before Web page cards leaves one as it is', () => {
  const stored = migrate({ v: LAYOUT_VERSION, panes: [pane('w', 'source', { from: 'web', url: PAGE })] }),
    sent = { ...stored, v: 79, panes: stored.panes.map(({ url, ...p }) => ({ ...p, from: 'github' })) };
  assert.equal(stored.panes[0].url, PAGE);
  assert.deepEqual([keepLook(sent, stored).panes[0].from, keepLook(sent, stored).panes[0].url], ['web', PAGE]);
});

test('the one gate is asked before each request, for whoever has the card', async () => {
  const shut = { why: '' },
    asked = [],
    b = boot({ way: { no: (e, host) => asked.push([e, host]) && shut.why } });
  assert.equal(b.pages.allow(E, 'w', PAGE).status, 200);
  await b.run();
  assert.equal(b.web.asked.length, 2, 'robots.txt and the page');
  assert.deepEqual(asked, [
    [E, 'news.example.com'],
    [E, 'news.example.com'],
  ]);
  shut.why = 'Paused for a test.';
  b.clock.at += 3600_000;
  await b.run();
  assert.equal(b.web.asked.length, 2, 'nothing more went out');
  assert.match(b.card().problem, /Paused for a test/);
  // Paused while the first of its requests is out: the next one stays.
  shut.why = '';
  b.clock.at += 25 * 3600_000;
  b.web.before = async () => {
    shut.why = 'Paused for a test.';
  };
  await b.run();
  assert.equal(b.web.asked.length, 3);
});
