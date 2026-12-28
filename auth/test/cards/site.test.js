// The public website (src/cards/site.js): what may go out, that it's exactly what was shown, and the sandbox it always has.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import vm from 'node:vm';
import {
  NAME,
  SITES_HEADERS,
  buildPage,
  footOf,
  makeSite,
  nameFrom,
  notices,
  takeApart,
} from '../../src/cards/site.js';
import { readBack, siteChanges } from '../../src/cards/site-changes.js';
import { BODY, letterFrame, letterRules } from '../../src/cards/site-letters.js';
import { parkingPage } from '../../src/site/parking.js';
import { bootAuth, device, POLICY_ENV } from '../helpers.js';

const E = 'fran@example.com',
  NOTE = 'a'.repeat(16),
  env = { ...POLICY_ENV, OWNER_EMAILS: E };
const CODE = (more = '') =>
  `<style>main { color: red }</style><main id="view"></main><script>hetu.on('words', () => {}); hetu.send('video', 1);${more}</script>`;

const V = { name: 'video', type: 'video', label: 'Picture' },
  T = { name: 'words', type: 'text', label: 'Words' };
/** A desk with a note into Letters into Tube, both of which ran. */
async function boot(t) {
  let site;
  const notes = { [NOTE]: { title: 'My private title', body: 'NEO LAB' } };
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
  const make = (name, inlets, cords = [], code = CODE(), run = true, more = {}) => {
    const r = w.made.tool(E, 'artifact_make', { name, code, inlets, outlets: [V], cords, ...more });
    assert.ok(r.card, JSON.stringify(r));
    if (run) w.made.went(E, r.artifact, 1, 'ran');
    return r;
  };
  const letters = make('Letters', [T]),
    tube = make('Tube', [V], [{ from: letters.card, out: 'video', to: 'this', in: 'video' }]);
  const change = (fn) => {
    const b = w.desk.list(E).find((x) => x.layout.panes.some((p) => p.id === tube.card)),
      layout = structuredClone(b.layout);
    fn(layout);
    const r = w.desk.put(E, b.id, { name: b.name, version: b.version, layout });
    assert.equal(r.status, 200, r.error);
  };
  change((l) => {
    l.panes.push({ id: 'words', app: 'note', piece: NOTE, title: 'Note', x: 0, y: 900, w: 360, h: 288 });
    l.cables.push({ from: 'words', out: 'text', to: letters.card, in: 'words' });
  });
  return Object.assign(w, {
    notes,
    site,
    make,
    change,
    letters,
    tube,
    post: (p, body = {}, method = 'POST') => w.call(p, { method, body, headers: { origin: w.base } }),
    look: () => site.look(E, tube.card),
  });
}

test('the page: a text can’t end its script, the script has its own hash, and every card reads', () => {
  const page = buildPage(
    [
      {
        name: 'Letters',
        code: CODE(),
        saved: { a: '</script><script>alert(1)</script>' },
        texts: { words: [{ title: '', text: 'NEO <b> & </script><!-- LAB' }] },
        takes: '',
        gives: 'video',
      },
    ],
    ['/* Copyright A */'],
  );
  assert.equal(page.match(/<script/g).length, 1);
  assert.equal(page.match(/<\/script/g).length, 1);
  assert.ok(!page.includes('<!--'));
  const script = page.match(/<script>([\s\S]*)<\/script>/)[1],
    hash = crypto.createHash('sha256').update(script).digest('base64');
  assert.ok(page.includes(`script-src 'sha256-${hash}'`));
  assert.ok(page.indexOf('http-equiv') < page.indexOf('<style'));
  new vm.Script(script);
  assert.match(script, /\/\* Copyright A \*\//);
  assert.match(page, /<h1>NEO &lt;b&gt; &amp; /);
});

test('a Page card’s label and links: only words and https addresses, on the page and not in its script', () => {
  const give = (v) => [{ title: 'Page', text: JSON.stringify({ kind: 'page', ...v }) }],
    links = (...url) => give({ links: url.map((u) => ({ text: 'projects', url: u })) }),
    of = (texts) =>
      buildPage([{ name: 'Tube', code: CODE(), saved: null, texts, takes: 'video', gives: 'video' }], [], []);
  assert.equal(footOf(undefined), '');
  assert.doesNotMatch(of({}), /<footer|FOOT/);
  const page = of({
    page: give({
      label: 'by <b>fran</b> $& \u202e',
      links: [
        { text: 'projects"', url: 'https://a.example/?a=1&b="><script>' },
        { text: 'soon', url: '' },
      ],
    }),
  });
  assert.ok(page.includes('<footer class="alone"><span>by &lt;b&gt;fran&lt;/b&gt; $&amp;</span>'));
  assert.equal(page.match(/<a /g).length, 1, 'one without an address is left out');
  assert.match(page, /<a href="https:\/\/a\.example\/\?a=1&amp;b=%22%3E%3Cscript%3E">projects&quot;<\/a>/);
  assert.equal(page.match(/<script/g).length, 1);
  const script = page.match(/<script>([\s\S]*)<\/script>/)[1];
  assert.ok(!script.includes('a.example'), 'the card itself doesn’t get it');
  assert.ok(page.includes(`script-src 'sha256-${crypto.createHash('sha256').update(script).digest('base64')}'`));
  assert.match(footOf(give({ label: 'x', buttons: true })), /^<footer>/);
  for (const bad of [
    'http://a.example',
    'javascript:alert(1)',
    'data:text/html,x',
    'home.test',
    '//a.example',
    'https://me:secret@a.example',
    `https://a.example/${'x'.repeat(600)}`,
  ])
    assert.throws(() => footOf(links(bad)), /starts with https/, bad);
  assert.equal(footOf(links(...Array(9).fill('https://a.example'))).match(/<a /g).length, 6);
  assert.throws(() => footOf([...give({}), ...give({})]), /Only one Page card/);
  for (const text of ['hello', 'null', '[]', '{"kind":"layer"}'])
    assert.throws(() => footOf([{ title: '', text }]), /Only one Page card|isn’t from a Page card/, text);
});

test('code that would load or break something is refused', () => {
  for (const bad of [
    '<script src="https://a.example/x.js"></script>',
    '<iframe></iframe>',
    '<script>let a = "<!--"</script>',
    '<script>}</script>',
    '<link rel="stylesheet" href="x">',
    '<meta http-equiv="refresh" content="0">',
    '<SCRIPT>1</SCRIPT>',
  ])
    assert.throws(() => takeApart(`<main></main>${bad}`, 'X'), /can’t go on the website/, bad);
});

test('code with starts that never end is read in no time, and what ends is found', () => {
  const full = (s) => s.repeat(Math.floor(256_000 / s.length)),
    fast = (what, fn) => {
      const t = performance.now();
      fn();
      const ms = performance.now() - t;
      assert.ok(ms < 250, `${what}: ${Math.round(ms)} ms`);
    };
  for (const s of ['/* ', '/*/', '/* */', '/* copyright <']) fast(s, () => notices(full(s)));
  for (const s of [
    '<style>',
    '<script>',
    '<style></style>',
    '<script></script>',
    '<style><script>',
    '</style><style>',
    '\r',
    '<',
  ])
    fast(s, () => {
      try {
        takeApart(full(s), 'X');
      } catch (e) {
        assert.match(e.message, /can’t go on the website/);
      }
    });
  assert.deepEqual(notices('a /* one */ /* Copyright A */ b /* License B */ /* copyright, open'), [
    '/* Copyright A */',
    '/* License B */',
  ]);
  assert.deepEqual(takeApart('<style>a</style><p>1</p><script>let b</script><script>let c</script><p>2</p>', 'X'), {
    css: 'a',
    html: '<p>1</p><p>2</p>',
    run: 'let b\nlet c',
  });
});

test('what goes out: the whole chain, its saves and texts as shown, and nothing that names a person or a board', async (t) => {
  const w = await boot(t);
  w.made.keep(E, w.letters.card, { state: JSON.stringify({ colors: 'blue' }) });
  const r = await w.look();
  assert.equal(r.no, undefined);
  assert.deepEqual(
    r.cards.map((c) => [c.name, c.code]),
    [
      ['Letters', 'new'],
      ['Tube', 'new'],
    ],
  );
  assert.deepEqual(r.cards[0].saved, { colors: 'blue' });
  assert.deepEqual(r.cards[0].texts, [{ inlet: 'words', text: 'NEO LAB' }]);
  assert.equal(r.cards[0].by, 'agent');
  assert.deepEqual(r.notices, []);
  const font = w.make('Font', [], [], `/* Copyright of the font */${CODE()}`, true, { outlets: [T] });
  w.made.keep(E, font.card, { out: { name: 'words', text: 'LETTERS' } });
  w.change((l) => {
    l.cables.push({ from: font.card, out: 'words', to: w.letters.card, in: 'words' });
  });
  const f = await w.look();
  assert.deepEqual(f.notices, ['/* Copyright of the font */'], f.no);
  w.change((l) => {
    l.cables = l.cables.filter((c) => c.from !== font.card);
  });
  assert.equal((await w.site.online(E, w.tube.card, 'tube', r.hash)).status, 200);
  const { page, hash } = w.site.page('tube');
  assert.equal(hash, r.hash);
  assert.match(page, /NEO LAB/);
  for (const secret of [
    E,
    'My private title',
    w.letters.card,
    w.tube.card,
    w.letters.artifact,
    NOTE,
    w.desk.list(E)[0].id === 'desk' ? '"desk"' : w.desk.list(E)[0].id,
  ])
    assert.ok(!page.includes(secret), secret);
  w.made.keep(E, w.letters.card, { state: JSON.stringify({ colors: 'red' }) });
  assert.equal(w.site.page('tube').hash, r.hash, 'the board changes nothing by itself');
  assert.equal((await w.site.online(E, w.tube.card, 'tube', r.hash)).status, 409, 'not what was shown');
  assert.deepEqual(
    (await w.look()).cards.map((c) => c.code),
    ['same', 'same'],
  );
});

test('a music card, which has a `play` trigger, runs beside the chain, and the page has a button for it', async (t) => {
  const w = await boot(t),
    M = { name: 'music', type: 'text', label: 'Music' };
  const song = w.make(
    'Song',
    [{ name: 'play', type: 'trigger', label: 'Play' }],
    [{ from: 'this', out: 'music', to: w.letters.card, in: 'words' }],
    CODE('/* its own tune */'),
    true,
    { outlets: [M] },
  );
  w.change((l) => {
    l.cables = l.cables.filter((c) => c.to !== w.letters.card || c.from === song.card);
  });
  const r = await w.look();
  assert.equal(r.no, undefined);
  assert.deepEqual(
    r.cards.filter((c) => c.side).map((c) => c.name),
    ['Song'],
  );
  await w.site.online(E, w.tube.card, 'tube', r.hash);
  const { page } = w.site.page('tube');
  assert.match(page, /its own tune/);
  // Hidden until a card asks for it, and nothing plays before a press
  assert.match(page, /<button type="button" id="sound" aria-pressed="false" hidden>/);
  new vm.Script(page.match(/<script>([\s\S]*)<\/script>/)[1]);
});

test('a card with a `next` trigger runs beside the chain, and says so; one without gives only its text', async (t) => {
  const w = await boot(t),
    next = { name: 'next', type: 'trigger', label: 'Next' },
    C = { name: 'colors', type: 'text', label: 'Colors' };
  const pal = w.make(
    'Palette',
    [next, { name: 'step', type: 'text', label: 'Step' }],
    [],
    CODE('/* its own code */'),
    true,
    { outlets: [C] },
  );
  w.made.keep(E, pal.card, { state: JSON.stringify({ mood: 'pastel' }), out: { name: 'colors', text: 'LAST' } });
  w.change((l) => {
    l.cables = l.cables.filter((c) => c.to !== w.letters.card);
    l.cables.push(
      { from: pal.card, out: 'colors', to: w.letters.card, in: 'words' },
      { from: 'words', out: 'text', to: pal.card, in: 'step' },
    );
  });
  let r = await w.look();
  assert.equal(r.no, undefined);
  assert.deepEqual(
    r.cards.map((c) => [c.name, !!c.side]),
    [
      ['Palette', true],
      ['Letters', false],
      ['Tube', false],
    ],
  );
  assert.deepEqual(r.cards[0].saved, { mood: 'pastel' });
  assert.deepEqual(r.stays, ['Note into Palette']);
  await w.site.online(E, w.tube.card, 'tube', r.hash);
  const { page } = w.site.page('tube');
  assert.match(page, /to: 0, takes: "words", gives: "colors"/);
  assert.match(page, /its own code/);
  assert.ok(!page.includes('LAST'));
  new vm.Script(page.match(/<script>([\s\S]*)<\/script>/)[1]);
  // Into a card that is a page of its own it's a text like any other, since nothing there would set it off.
  const sign = w.make('Sign', [T], [], '<p>Hi</p>', true, { outlets: [] });
  w.change((l) => l.cables.push({ from: pal.card, out: 'colors', to: sign.card, in: 'words' }));
  const alone = await w.site.look(E, sign.card, 'sign');
  assert.deepEqual(
    alone.cards.map((c) => c.name),
    ['Sign'],
    alone.no,
  );
  assert.deepEqual(alone.cards[0].texts, [{ inlet: 'words', text: 'LAST' }]);
  w.desk.reached(E, pal.card);
  assert.match((await w.look()).no, /Private data/);
});

test('refused: code that never ran, a key or a site, a picture that isn’t a custom card’s, and private data', async (t) => {
  const w = await boot(t),
    no = async (card, why) => {
      const r = await w.site.look(E, card);
      assert.match(r.no || '', why);
      assert.equal(r.hash, undefined);
      assert.equal((await w.site.online(E, card, 'tube', 'a'.repeat(64))).status, 409);
    };
  await no(w.make('New', [V], [], CODE(), false).card, /hasn’t run here/);
  await no(w.make('Asks', [V], [], CODE(), true, { hosts: ['api.example.com'] }).card, /another site|uses a key/);
  await no(
    w.make('Loads', [V], [], `${CODE()}<script src="https://cdnjs.cloudflare.com/x.js"></script>`).card,
    /loads something/,
  );
  await no('words', /isn’t a custom card/);
  await no('nope', /saved board/);
  w.change((l) => {
    l.panes.push({ id: 'cam', app: 'camera', x: 0, y: 2000, w: 360, h: 288 });
    l.cables.push({ from: 'cam', out: 'video', to: w.tube.card, in: 'video' });
  });
  await no(w.tube.card, /More than one picture/);
  w.change((l) => {
    l.cables = l.cables.filter((c) => c.from !== w.letters.card);
  });
  await no(w.tube.card, /isn’t a custom card/);
  w.change((l) => {
    l.cables = l.cables.filter((c) => c.from !== 'cam');
    l.cables.push({ from: w.letters.card, out: 'video', to: w.tube.card, in: 'video' });
  });
  assert.equal((await w.look()).no, undefined);
  w.desk.reached(E, w.letters.card);
  await no(w.tube.card, /Private data/);
});

test('over the web: only the owner, from the desk, with a check for exactly this page; and it always comes in its sandbox', async (t) => {
  const w = await boot(t),
    url = `/desk/api/site?card=${w.tube.card}`,
    get = () => w.call('/site/tube');
  assert.equal((await get()).status, 404);
  assert.match(
    (await get()).headers.get('content-security-policy'),
    /^sandbox allow-scripts allow-popups allow-popups-to-escape-sandbox;/,
  );
  await w.call('/login?check=add&rd=/');
  const d = device(w.base);
  assert.equal(
    (await w.post('/desk/api/passkeys', d.make((await (await w.post('/desk/api/passkeys/new')).json()).options)))
      .status,
    200,
  );
  const pass = async (step, of) => {
    const { options } = await (await w.post('/desk/api/passkeys/ask', { step, of })).json();
    assert.equal((await w.post('/desk/api/passkeys/check', d.sign(options))).status, 200);
  };
  const { hash } = await (await w.call(url)).json(),
    body = { card: w.tube.card, name: 'tube', hash },
    put = () => w.post('/desk/api/site/online', body);
  assert.equal((await w.call('/desk/api/site/online', { method: 'POST', body })).status, 403, 'not from another page');
  let r = await put();
  assert.equal(r.status, 428);
  assert.deepEqual((await r.json()).check, { way: 'passkey', step: 'publish', of: hash });
  await pass('key', '');
  assert.equal((await put()).status, 428, 'not with the check for other steps');
  await pass('publish', 'b'.repeat(64));
  assert.equal((await put()).status, 428, 'nor for another page');
  await pass('publish', hash);
  assert.equal((await put()).status, 200);
  assert.equal((await put()).status, 428, 'once');
  r = await get();
  assert.equal(r.status, 200);
  assert.equal(r.headers.get('content-security-policy'), SITES_HEADERS['Content-Security-Policy']);
  assert.equal(r.headers.get('set-cookie'), null);
  assert.match(await r.text(), /NEO LAB/);
  assert.equal((await w.call('/site/tube', { headers: { 'if-none-match': `"${hash}"` } })).status, 304);
  assert.equal(
    (await w.call('/site/tube', { headers: { 'if-none-match': `W/"${hash}"` } })).status,
    304,
    'as nginx’s gzip sends it',
  );
  assert.equal((await w.call('/site/tube', { method: 'POST', body: {} })).status, 405);
  assert.equal(
    (await w.post('/desk/api/site/online?name=tube', undefined, 'DELETE')).status,
    200,
    'taking it off never waits',
  );
  assert.equal((await get()).status, 404);
  const other = await bootAuth(t, {
    env: { ...env, OWNER_EMAILS: 'someone@example.com' },
    site: ({ db, desk, made, auth }) => makeSite({ db, desk, made, may: auth.isOwner }),
  });
  await other.call('/login?rd=/');
  assert.ok([403, 404].includes((await other.call(url)).status));
});

test('an address with no page: a parking page that is still not found, in the sandbox, and the same whether or not there was one', async (t) => {
  const w = await bootAuth(t, {
      env: { APP_HOSTS: 'x' },
      site: ({ db, desk, made }) => makeSite({ db, desk, made, host: 'hetu.example.com' }),
    }),
    get = async (path) => {
      const r = await w.call(path);
      assert.equal(r.status, 404);
      return { r, text: await r.text() };
    };
  const { r, text } = await get('/site/projects');
  for (const [k, v] of Object.entries(SITES_HEADERS)) assert.equal(r.headers.get(k), v, k);
  assert.equal(r.headers.get('etag'), null);
  assert.match(text, /<h1>projects<span>\.hetu\.example\.com<\/span><\/h1>/);
  assert.match(text, /Put on a website…<\/b> and type <b>projects</);
  assert.match(text, /<a href="https:\/\/hetu\.example\.com\/">/);
  assert.match(text, /name="robots" content="noindex"/);
  assert.doesNotMatch(text, /<script|<img|@import|url\(|\son\w+=/i);
  assert.doesNotMatch((await get('/site/login')).text, /Put on a website/, 'kept for Hetu itself');
  assert.doesNotMatch((await get('/site/a--b')).text, /Put on a website/, 'no name a page can have');
  assert.doesNotMatch(
    (await get('/site/at/neotype.example.com')).text,
    /neotype|href=/,
    'no second address is open here',
  );
  assert.doesNotMatch((await get('/site/%3Cb%3Ehi')).text, /<b>hi|%3C/i, 'nothing else from the address is shown');
  assert.equal(parkingPage({ name: '<i>', host: '"x' }).match(/<i>|"x/), null);
});

test('nginx for the sites under Hetu’s address: the same sandbox, no cookie, and only a name reaches Hetu', () => {
  const conf = fs.readFileSync(new URL('../../../deploy/nginx-sites.conf', import.meta.url), 'utf8'),
    sent = Object.fromEntries(
      [...conf.matchAll(/^ {4}add_header (\S+) (?:"([^"]*)"|'([^']*)'|\$hetucsp) always;/gm)].map((m) => [
        m[1],
        m[2] ?? m[3] ?? /^ {4}set \$hetucsp "([^"]*)";/m.exec(conf)[1],
      ]),
    ),
    AT = '$hetusite.hetu.home.test';
  assert.equal(Object.keys(sent).length, 6);
  assert.equal(conf.match(/^\s*add_header/gm).length, 6, 'one in a location would drop the others');
  for (const [k, v] of Object.entries(sent)) {
    assert.equal(v, SITES_HEADERS[k] + (k === 'Content-Security-Policy' ? `; ${letterFrame(AT)}` : ''), k);
    assert.match(conf, new RegExp(`proxy_hide_header ${k};`));
  }
  assert.match(
    sent['Content-Security-Policy'],
    /^sandbox allow-scripts allow-popups allow-popups-to-escape-sandbox; default-src 'none';/,
  );
  assert.doesNotMatch(sent['Content-Security-Policy'], /allow-(same-origin|forms|modals|downloads|top)/);
  assert.match(sent['Content-Security-Policy'], /connect-src 'none'; form-action 'none'/);
  assert.match(conf, /proxy_set_header Cookie "";/);
  // The message box: rules of its own, by the same variable, and nothing after its address.
  const box = conf.split('location = /letter {')[1].split('\n    }')[0];
  assert.equal(/set \$hetucsp "([^"]*)";/.exec(box)[1], letterRules(AT));
  for (const has of [
    'if ($is_args) { return 404; }',
    'limit_except GET POST { deny all; }',
    `client_max_body_size ${BODY / 1024}k;`,
    'proxy_pass http://127.0.0.1:8794/site/letter/$hetusite;',
    'proxy_set_header Cookie "";',
    'proxy_set_header Authorization "";',
    'proxy_cache off;',
    ...Object.keys(sent).map((k) => `proxy_hide_header ${k};`),
  ])
    assert.ok(box.includes(has), has);
  // A preview has a place of its own there: no headers of its own, no sign-in, and nothing kept.
  const [, place] = conf.split('location ~ "^/(?<hetukey>[a-z0-9]{32})$" {');
  const inside = place.slice(0, place.indexOf('\n    }'));
  for (const has of [
    'if ($hetusite != preview) { return 404; }',
    'proxy_set_header Cookie "";',
    'proxy_set_header Authorization "";',
    'proxy_cache off;',
    'limit_except GET { deny all; }',
    'proxy_hide_header Set-Cookie;',
    ...Object.keys(sent).map((k) => `proxy_hide_header ${k};`),
  ])
    assert.ok(inside.includes(has), has);
  assert.match(
    fs.readFileSync(new URL('../../../deploy/nginx-hetu.conf', import.meta.url), 'utf8'),
    /location \^~ \/site\/ \{ return 404; \}/,
  );
});

test('names: what an address can have, none that looks like Hetu’s own, and one to start from', () => {
  for (const ok of ['tube', 'my-site', 'a1', 'x'.repeat(32)]) assert.match(ok, NAME);
  for (const bad of ['', 'a', '-a', 'a-', 'xn--abc', 'a.b', 'A', 'a_b', 'a/b', 'x'.repeat(33), '..', 'a\n'])
    assert.doesNotMatch(bad, NAME);
  assert.equal(nameFrom('Café of the Moon!'), 'cafe-of-the-moon');
  assert.equal(nameFrom('河图'), '');
  assert.equal(nameFrom('Login'), '');
});

test('any other custom card is a page of its own: its texts and what it saved go along, a whole page keeps its title, and its address is part of the check', async (t) => {
  const w = await boot(t),
    shop = w.make(
      'Lamp <Shop>',
      [T],
      [],
      `<h1 id="t"></h1><a href="https://example.com" target="_blank">More</a><script>hetu.on('words', (x) => { t.textContent = x; });</script>`,
      true,
      { outlets: [] },
    );
  w.change((l) => l.cables.push({ from: 'words', out: 'text', to: shop.card, in: 'words' }));
  w.made.keep(E, shop.card, { state: JSON.stringify({ a: '</script><b>' }) });
  const r = await w.site.look(E, shop.card);
  assert.equal(r.no, undefined);
  assert.equal(r.name, 'lamp-shop');
  assert.equal(r.alone, true);
  assert.equal(r.host, 'hetu.example.com');
  assert.deepEqual(r.cards[0].texts, [{ inlet: 'words', text: 'NEO LAB' }]);
  const other = await w.site.look(E, shop.card, 'lamps');
  assert.notEqual(other.hash, r.hash);
  assert.equal((await w.site.online(E, shop.card, 'lamps', r.hash)).status, 409, 'checked for another address');
  assert.equal((await w.site.look(E, shop.card, 'login')).hash, undefined);
  assert.equal((await w.site.online(E, shop.card, 'login', r.hash)).status, 409);
  assert.match((await w.site.look(E, shop.card, '')).wrong, /name/);
  assert.equal((await w.site.online(E, shop.card, 'lamp-shop', r.hash)).status, 200);
  const { page } = w.site.page('lamp-shop');
  assert.ok(page.includes('<title>Lamp &lt;Shop&gt;</title>'));
  assert.ok(page.includes('\\u003c/script>\\u003cb>'));
  assert.match(page, /NEO LAB/);
  assert.doesNotMatch(page.match(/http-equiv="Content-Security-Policy" content="([^"]*)"/)[1], /unsafe-eval|sandbox/);
  for (const secret of [E, 'My private title', shop.card, shop.artifact, NOTE])
    assert.ok(!page.includes(secret), secret);
  const whole = w.make(
      'Whole',
      [],
      [],
      '<!doctype html><html><head><title>Mine</title></head><body>Hi</body></html>',
      true,
      { outlets: [] },
    ),
    l = await w.site.look(E, whole.card, 'whole');
  await w.site.online(E, whole.card, 'whole', l.hash);
  assert.equal(w.site.page('whole').page.match(/<title/g).length, 1);
  assert.match(w.site.page('whole').page, /unsafe-eval/);
  // A notice in the code of a card plugged in, such as a font's, goes along here too, as the window says.
  const font = w.make('Font', [], [], `/* Copyright of the font */${CODE()}`, true, { outlets: [T] }),
    sign = w.make('Sign', [T], [], '<p>Hi</p>', true, { outlets: [] });
  w.made.keep(E, font.card, { out: { name: 'words', text: 'LETTERS' } });
  w.change((x) => x.cables.push({ from: font.card, out: 'words', to: sign.card, in: 'words' }));
  const f = await w.site.look(E, sign.card, 'sign');
  assert.deepEqual(f.notices, ['/* Copyright of the font */'], f.no);
  await w.site.online(E, sign.card, 'sign', f.hash);
  assert.ok(w.site.page('sign').page.includes('/* Copyright of the font */'));
  w.site.offline('sign');
  // Two sites side by side; another card may take a name over, and the window says what's there.
  const again = await w.site.look(E, w.tube.card, 'whole');
  assert.equal(again.live.title, 'Whole');
  assert.deepEqual(
    again.sites.map((x) => x.name),
    ['lamp-shop', 'whole'],
  );
  w.site.offline('whole');
  assert.equal(w.site.page('whole'), null);
  assert.ok(w.site.page('lamp-shop'));
  // Refused as before: a service, private data, code that never ran, and a data part.
  for (const [card, why] of [
    [w.make('Asks', [T], [], '<p></p>', true, { outlets: [], hosts: ['api.example.com'] }), /another site/],
    [w.make('Unrun', [T], [], '<p></p>', false, { outlets: [] }), /hasn’t run/],
    [
      w.make('Data', [T], [], '<p></p><script type="hetu/data">hetu.on("words", () => {})</script>', true, {
        outlets: [],
      }),
      /data part/,
    ],
  ]) {
    const r = await w.site.look(E, card.card);
    assert.match(r.no || '', why);
    assert.equal(r.hash, undefined);
  }
  w.desk.reached(E, shop.card);
  assert.match((await w.site.look(E, shop.card)).no, /Private data/);
});

test('what the next update changes: texts, settings, links, new code, and cards that came or went; nothing of it is on the page', async (t) => {
  const w = await boot(t),
    put = async () => {
      const seen = await w.look();
      const r = await w.site.online(E, w.tube.card, 'tube', (await w.site.look(E, w.tube.card, 'tube')).hash);
      assert.equal(r.status, 200, r.error);
      return seen;
    },
    changes = async () => (await w.site.look(E, w.tube.card, 'tube')).changes;
  assert.equal((await w.site.look(E, w.tube.card, 'tube')).changes, undefined, 'nothing is online yet');
  await put();
  assert.equal(await changes(), undefined, 'the same page');

  w.notes[NOTE].body = 'NEW LAB';
  const [text] = (await changes()).cards;
  assert.equal(text.name, 'Letters');
  assert.deepEqual(
    text.texts.map((x) => [x.from, x.label, x.was, x.now]),
    [['Note', 'Words', 'NEO LAB', 'NEW LAB']],
  );
  assert.equal(text.code, undefined);

  // The same, for a page from before its cards were kept: read back from the page itself.
  w.db.prepare("UPDATE desk_site SET parts = ''").run();
  const old = (await changes()).cards;
  assert.equal(old.length, 1);
  assert.deepEqual(
    old[0].texts.map((x) => [x.from, x.was, x.now]),
    [['Note', 'NEO LAB', 'NEW LAB']],
  );
  w.db.prepare("UPDATE desk_site SET page = 'something else'").run();
  assert.equal(await changes(), null, 'one that can’t be read');
  await put();

  const code = CODE('/* two */');
  const made = w.made.tool(E, 'artifact_update', { artifact: w.letters.artifact, from_version: 1, code });
  assert.ok(!made.error, JSON.stringify(made));
  w.made.went(E, w.letters.artifact, 2, 'ran');
  const newer = (await changes()).cards;
  assert.deepEqual(
    newer.map((c) => [c.name, c.kind, c.code?.from, c.code?.to, c.code?.now]),
    [['Letters', 'changed', 1, 2, code]],
  );
  await put();

  w.change((l) => {
    l.cables = l.cables.filter((c) => c.to !== w.tube.card);
  });
  assert.deepEqual(
    (await changes()).cards.map((c) => [c.name, c.kind]),
    [
      ['Tube', 'changed'],
      ['Letters', 'removed'],
    ],
  );
  const { page } = w.site.page('tube');
  for (const no of [w.tube.card, w.letters.card, 'Letters', 'My private title']) assert.ok(!page.includes(no), no);
});

test('telling two versions of a website apart: by their cards, whatever their order, and the links under the picture', () => {
  const card = (card, more = {}) => ({
      card,
      id: `a-${card}`,
      name: card,
      stamp: '1',
      code: '',
      saved: null,
      texts: {},
      takes: 'video',
      gives: 'video',
      ...more,
    }),
    site = (cards, more = {}) => ({ title: 'Lamps', foot: null, cards, ...more }),
    layer = (card, text) => ({ card, from: card, label: 'Layers', text });
  assert.deepEqual(siteChanges(site([card('a')]), site([card('a')])), { cards: [], page: true });
  assert.deepEqual(siteChanges(site([card('a'), card('b')]), site([card('b'), card('a')])), {
    order: ['b', 'a'],
    cards: [],
  });
  const foot = { label: 'by fran', links: [], buttons: false },
    more = siteChanges(site([card('a')]), site([card('a'), card('b')], { foot, title: 'Lights' }));
  assert.deepEqual(more, {
    title: { was: 'Lamps', now: 'Lights' },
    foot: { was: null, now: foot },
    cards: [{ name: 'b', card: 'b', kind: 'added' }],
  });
  const [c] = siteChanges(
    site([card('a', { texts: { layers: [layer('x', '1'), layer('y', '2')] } })]),
    site([card('a', { texts: { layers: [layer('y', '3'), layer('z', '4')] }, saved: { n: 1 } })]),
  ).cards;
  assert.deepEqual(
    c.texts.map((x) => [x.from, x.was, x.now]),
    [
      ['y', '2', '3'],
      ['z', null, '4'],
      ['x', '1', null],
    ],
  );
  assert.deepEqual(c.saved, { was: null, now: { n: 1 } });
});

test('a page read back: every value as it went in, whatever is written in it', () => {
  const nasty = 'a, takes: "x" } ], SIDES = [ </script> \\" {',
    chain = [
      {
        name: 'Tube',
        code: CODE('const a = { b: 1 };'),
        saved: { nasty, n: [1, { x: null }] },
        texts: {
          layers: [{ title: '', text: nasty }],
          page: [
            {
              title: '',
              text: JSON.stringify({
                kind: 'page',
                label: 'by <f> & co',
                links: [{ text: 'a', url: 'https://a.b/?x=1&y=2' }],
              }),
            },
          ],
        },
        takes: '',
        gives: 'video',
      },
    ],
    sides = [{ name: 'Palette', code: CODE(), saved: null, texts: {}, to: 0, takes: 'colors', gives: 'colors' }];
  const back = readBack(buildPage(chain, [], sides), { p: '1', t: '2' }, 'Tube', (...x) => x.join('|'));
  assert.deepEqual(
    back.cards.map((c) => [c.id, c.stamp, c.side ?? false, c.takes, c.saved]),
    [
      ['p', '1', true, 'colors', null],
      ['t', '2', false, '', chain[0].saved],
    ],
  );
  assert.equal(back.cards[1].texts.layers[0].text, nasty);
  assert.match(back.cards[1].code, /const a = \{ b: 1 \};/);
  assert.deepEqual(back.foot, {
    label: 'by <f> & co',
    links: [{ text: 'a', url: 'https://a.b/?x=1&y=2' }],
    buttons: false,
  });
  assert.equal(
    readBack(buildPage(chain, [], sides), { p: '1' }, 'Tube', String),
    null,
    'which card is which isn’t known',
  );
});

test('nothing that differs is passed over: an inlet called page of a card’s own, its colour, and where a side card goes', async (t) => {
  const w = await boot(t),
    P = { name: 'page', type: 'text', label: 'Page' },
    alone = w.make('Shop', [P], [], CODE(), true, { outlets: [] });
  const board = (fn) => {
    const b = w.desk.list(E).find((x) => x.layout.panes.some((p) => p.id === alone.card)),
      layout = structuredClone(b.layout);
    fn(layout);
    const r = w.desk.put(E, b.id, { name: b.name, version: b.version, layout });
    assert.equal(r.status, 200, r.error);
  };
  board((l) => {
    if (!l.panes.some((p) => p.id === 'words'))
      l.panes.push({ id: 'words', app: 'note', piece: NOTE, title: 'Note', x: 0, y: 1300, w: 360, h: 288 });
    l.cables.push({ from: 'words', out: 'text', to: alone.card, in: 'page' });
  });
  const look = () => w.site.look(E, alone.card, 'shop');
  const seen = await look();
  assert.equal(seen.alone, true, seen.no);
  assert.equal((await w.site.online(E, alone.card, 'shop', seen.hash)).status, 200);
  w.notes[NOTE].body = 'SECRET SALE';
  const { changes } = await look();
  assert.deepEqual(
    changes.cards[0].texts.map((x) => [x.inlet, x.now]),
    [['page', 'SECRET SALE']],
  );
  w.notes[NOTE].body = 'NEO LAB';
  board((l) => {
    l.panes.find((p) => p.id === alone.card).colour = 'red';
  });
  assert.deepEqual((await look()).changes, { colour: true, cards: [] });

  const card = (id, more = {}) => ({ card: id, id: `a-${id}`, name: id, stamp: '1', saved: null, texts: {}, ...more }),
    side = (into) => card('s', { side: true, into, intoId: `a-${into}` }),
    site = (...cards) => ({ title: 'x', foot: null, cards });
  assert.equal(
    siteChanges(site(side('a'), card('a'), card('b')), site(side('b'), card('a'), card('b'))).cards[0].cord,
    true,
  );
  const old = side('a');
  delete old.into;
  assert.deepEqual(siteChanges(site(old, card('a')), site(side('a'), card('a'))), { cards: [], page: true });
  assert.deepEqual(siteChanges({ ...site(card('a')), credits: ['A'] }, { ...site(card('a')), credits: ['B'] }), {
    notices: true,
    cards: [],
  });
});

test('a picture of the page is kept for its owner’s window, and no visitor gets it', async (t) => {
  const w = await boot(t),
    small = `data:image/jpeg;base64,/9j/${'A'.repeat(40)}`;
  let r = await w.look();
  assert.equal(r.picture, '');
  assert.ok(r.cards.every((c) => c.card && typeof c.source === 'string'));
  assert.equal((await w.site.online(E, w.tube.card, 'tube', r.hash, small)).status, 200);
  r = await w.look();
  assert.equal(r.picture, small);
  assert.ok(!('picture' in r.live) && r.sites.every((x) => !('picture' in x)));
  assert.deepEqual(Object.keys(w.site.page('tube')).sort(), ['hash', 'page']);
  assert.ok(!w.site.page('tube').page.includes(small));
  for (const bad of [
    'https://example.com/a.jpg',
    'data:image/svg+xml;base64,/9j/AAAA',
    `${small}" onerror="x`,
    `data:image/jpeg;base64,/9j/${'A'.repeat(300_000)}`,
    { length: 1 },
  ]) {
    assert.equal((await w.site.online(E, w.tube.card, 'tube', r.hash, bad)).status, 200);
    assert.equal((await w.look()).picture, '', String(bad).slice(0, 40));
  }
  w.site.offline('tube');
  assert.equal((await w.look()).picture, '');
});
