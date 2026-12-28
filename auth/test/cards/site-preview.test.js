// A website's preview (src/cards/site-preview.js): the very page a press would publish, only for its owner, sealed like a website, and gone in time.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeSite, SITES_HEADERS } from '../../src/cards/site.js';
import {
  forPreviews,
  inWindow,
  LASTS,
  makePreviews,
  MOST,
  noStore,
  PREVIEW_KEY,
} from '../../src/cards/site-preview.js';
import { No } from '../../src/site/text.js';
import { bootAuth, POLICY_ENV } from '../helpers.js';

const E = 'fran@example.com',
  FRAMED = { 'sec-fetch-dest': 'iframe', 'sec-fetch-site': 'same-origin' };

async function boot(t, more = {}) {
  let site;
  const at = { now: Date.now(), owner: true };
  const w = await bootAuth(t, {
    env: { ...POLICY_ENV, OWNER_EMAILS: E },
    site: ({ db, desk, made, auth }) =>
      (site = makeSite({
        db,
        desk,
        made,
        host: 'hetu.example.com',
        preview: true,
        may: (e) => at.owner && auth.isOwner(e),
        now: () => at.now,
        ...more,
      })),
  });
  await w.call('/login?rd=/');
  const { card, artifact } = w.made.tool(E, 'artifact_make', {
    name: 'Tube',
    code: "<main id='view'></main><script>hetu.send('video', 1);</script>",
    inlets: [],
    outlets: [{ name: 'video', type: 'video', label: 'Picture' }],
  });
  w.made.went(E, artifact, 1, 'ran');
  const post = async (path, body) => {
      const r = await w.call(`/desk/api/site/${path}`, { method: 'POST', body, headers: { origin: w.base } });
      return { status: r.status, ...(await r.json()) };
    },
    outside = (key) => fetch(`${w.base}/site/preview/${key}`),
    look = await site.look(E, card, 'tube');
  return {
    ...w,
    site,
    at,
    card,
    artifact,
    post,
    outside,
    look,
    ask: { card, name: 'tube', hash: look.hash, also: '' },
  };
}

test('the owner sees the very page the press would publish, and nothing goes online', async (t) => {
  const w = await boot(t),
    r = await w.post('preview', w.ask);
  assert.equal(r.status, 200, r.error);
  assert.match(r.frame, /^\/desk\/site\/preview\/[a-z0-9]{32}$/);
  const got = await w.call(r.frame, { headers: FRAMED });
  assert.equal(got.status, 200);
  assert.equal(w.site.page('tube'), null, 'not online');
  assert.equal((await w.site.online(E, w.card, 'tube', w.look.hash)).status, 200);
  assert.equal(await got.text(), w.site.page('tube').page, 'the same, to the letter');
  assert.ok(![...w.db.prepare('SELECT * FROM desk_site').all()].some((x) => JSON.stringify(x).includes(r.key)));
});

test('its headers are the websites’ own, and only who may show it differs', async (t) => {
  const w = await boot(t),
    r = await w.post('preview', w.ask),
    got = await w.call(r.frame, { headers: FRAMED }),
    { link } = await w.post('preview/link', { key: r.key }),
    out = await w.outside(link.split('/').at(-1));
  const { 'Cache-Control': _, ...same } = SITES_HEADERS;
  for (const [k, v] of Object.entries(same)) {
    assert.equal(out.headers.get(k), v, k);
    assert.equal(got.headers.get(k), inWindow(SITES_HEADERS)[k], k);
  }
  for (const h of [got.headers, out.headers]) {
    assert.equal(h.get('cache-control'), 'no-store');
    assert.equal(h.get('x-robots-tag'), 'noindex');
    assert.equal(h.get('set-cookie'), null);
  }
  assert.deepEqual(Object.keys(inWindow(SITES_HEADERS)), Object.keys(noStore(SITES_HEADERS)));
  assert.match(
    inWindow(SITES_HEADERS)['Content-Security-Policy'],
    /^sandbox allow-scripts; default-src 'none'; .*; frame-ancestors 'self'$/,
  );
});

test('two keys: the window’s opens nothing from outside, and there’s no link until it’s asked for', async (t) => {
  const w = await boot(t),
    r = await w.post('preview', w.ask);
  assert.equal('link' in r, false);
  assert.equal((await w.outside(r.key)).status, 404);
  const one = await w.post('preview/link', { key: r.key }),
    key = one.link.split('/').at(-1);
  assert.match(one.link, /^https:\/\/preview\.hetu\.example\.com\/[a-z0-9]{32}$/);
  assert.notEqual(key, r.key);
  assert.equal((await w.outside(key)).status, 200);
  assert.equal((await w.call(`/desk/site/preview/${key}`, { headers: FRAMED })).status, 404, 'nor the other way');
  assert.equal((await w.post('preview/link', { key: r.key })).link, one.link, 'one link for a preview');
  assert.equal((await w.post('preview/link', { key: 'x' })).status, 404);
  assert.equal((await w.outside(`${key}/more`)).status, 404);
  assert.equal((await fetch(`${w.base}/site/preview/${key}`, { method: 'POST' })).status, 404);
});

test('the window’s frame: only signed in, and only in a frame of the desk', async (t) => {
  const w = await boot(t),
    r = await w.post('preview', w.ask);
  assert.equal((await fetch(w.base + r.frame, { headers: FRAMED })).status, 401);
  assert.equal((await w.call(r.frame, { headers: { ...FRAMED, 'sec-fetch-dest': 'document' } })).status, 404);
  assert.equal((await w.call(r.frame, { headers: { ...FRAMED, 'sec-fetch-site': 'cross-site' } })).status, 404);
});

test('it ends: after half an hour, when it was taken offline, and when its card or its owner may no longer publish', async (t) => {
  const w = await boot(t);
  const start = async () => {
    const r = await w.post('preview', w.ask),
      { link } = await w.post('preview/link', { key: r.key });
    return async () => [
      (await w.call(r.frame, { headers: FRAMED })).status,
      (await w.outside(link.split('/').at(-1))).status,
    ];
  };
  let both = await start();
  w.at.now += LASTS - 1000;
  assert.deepEqual(await both(), [200, 200]);
  w.at.now += 1000;
  assert.deepEqual(await both(), [404, 404]);
  both = await start();
  w.site.offline('tube');
  assert.deepEqual(await both(), [404, 404]);
  both = await start();
  w.at.owner = false;
  assert.deepEqual(await both(), [404, 404]);
  w.at.owner = true;
  assert.deepEqual(await both(), [404, 404], 'it doesn’t come back');
  both = await start();
  const b = w.desk.list(E).find((x) => x.layout.panes.some((p) => p.id === w.card)),
    layout = structuredClone(b.layout);
  layout.panes = layout.panes.filter((p) => p.id !== w.card);
  assert.equal(w.desk.put(E, b.id, { name: b.name, version: b.version, layout }).status, 200);
  assert.deepEqual(await both(), [404, 404], 'its card is gone');
});

/** A preview of a whole board with two cards that saved something, or of a chain. change(w, second card): what happens on the board meanwhile. */
const later = async (t, change, { chain = false } = {}) => {
  const w = await boot(t),
    text = { name: 'words', type: 'text', label: 'Words' },
    second = w.made.tool(E, 'artifact_make', {
      name: 'Words',
      code: "<main id='view'></main><script>hetu.send('words', 'SECOND');</script>",
      inlets: [],
      outlets: [text],
    }),
    tube = w.made.tool(E, 'artifact_make', {
      name: 'Letters',
      code: "<main id='view'></main><script>hetu.on('page', () => {}); hetu.send('video', 1);</script>",
      inlets: [{ ...text, name: 'page' }],
      outlets: [{ name: 'video', type: 'video', label: 'Picture' }],
      cords: chain ? [{ from: second.card, out: 'words', to: 'this', in: 'page' }] : [], // on a board alone, or what's private would close both
    });
  for (const x of [second, tube]) {
    assert.ok(x.card, JSON.stringify(x));
    w.made.went(E, x.artifact, 1, 'ran');
  }
  w.made.keep(E, second.card, {
    state: JSON.stringify({ mine: 'WORDS OF THE SECOND' }),
    out: { name: 'words', text: JSON.stringify({ kind: 'page', label: 'LABEL OF THE SECOND', links: [] }) },
  });
  const board = w.desk.list(E).find((b) => b.layout.panes.some((p) => p.id === tube.card)),
    what = chain
      ? tube.card
      : { board: board.id, title: 'Lab', cards: [second.card, tube.card], saved: { [second.card]: true } },
    look = await w.site.look(E, what, 'lab');
  assert.ok(look.hash, JSON.stringify(look).slice(0, 400));
  const r = await w.site.show(E, chain ? what : look.chosen, 'lab', look.hash),
    { link } = await w.site.previews.link(E, r.key),
    both = async () => [await w.site.previews.mine(E, r.key), await w.site.previews.at(link.split('/').at(-1))];
  assert.ok(
    (await both()).every((page) => page?.includes('OF THE SECOND')),
    'both show it at first',
  );
  await change(w, second, tube, board);
  return both();
};
const NONE = [null, null];

test('a board’s preview ends when a card in it is marked as sensitive', async (t) => {
  assert.deepEqual(await later(t, (w, x) => w.desk.locks.set(E, [x.card], true)), NONE);
});
test('a board’s preview ends when private data reaches a card in it', async (t) => {
  assert.deepEqual(await later(t, (w, x) => w.desk.reached(E, x.card)), NONE);
});
test('a preview ends when what gave it its label was unplugged, and so isn’t looked at any more', async (t) => {
  const pull = (w, x, tube, b) => {
    const now = w.desk.list(E).find((y) => y.id === b.id),
      layout = structuredClone(now.layout);
    layout.cables = layout.cables.filter((c) => c.from !== x.card);
    assert.equal(w.desk.put(E, b.id, { name: now.name, version: now.version, layout }).status, 200);
    w.desk.locks.set(E, [x.card], true);
  };
  assert.deepEqual(await later(t, pull, { chain: true }), NONE);
});
test('a preview goes on when only what a card shows has changed', async (t) => {
  const pages = await later(t, (w, x) => w.made.keep(E, x.card, { state: '{"mine":"NEW"}' }));
  assert.ok(
    pages.every((p) => p.includes('WORDS OF THE SECOND')),
    'as it was when it was made',
  );
});

test('a page that couldn’t go online has no preview, nor one that changed since the look', async (t) => {
  const w = await boot(t);
  assert.equal((await w.post('preview', { ...w.ask, hash: '0'.repeat(64) })).changed, true);
  assert.equal((await w.post('preview', { ...w.ask, hash: 'x' })).status, 400);
  assert.equal((await w.post('preview', { ...w.ask, card: 'nothing' })).status, 409);
  assert.equal((await w.post('preview', { ...w.ask, name: 'preview-tube' })).status, 409);
});

test('no website gets a name that’s kept for previews', async (t) => {
  const w = await boot(t);
  for (const n of ['preview', 'preview-tube']) {
    assert.ok(forPreviews(n));
    assert.match((await w.site.look(E, w.card, n)).wrong, /kept for Hetu/);
  }
  assert.ok(!forPreviews('previews'));
});

test('without nginx’s part there’s no link', async (t) => {
  const w = await boot(t, { preview: false }),
    r = await w.post('preview', w.ask);
  assert.equal(r.links, false);
  assert.equal((await w.post('preview/link', { key: r.key })).status, 404);
});

test('how many are kept: a few, and not too much in all; the oldest goes first', async () => {
  const p = makePreviews({ may: () => true, gather: async () => ({ chain: [] }) }),
    keys = Array.from({ length: MOST + 1 }, (_, i) => p.keep(E, `s${i}`, 'c', { page: `page ${i}`, chain: [] }).key);
  assert.ok(keys.every((k) => PREVIEW_KEY.test(k)));
  assert.equal(await p.mine(E, keys[0]), null);
  assert.equal(await p.mine(E, keys[1]), 'page 1');
  assert.equal(await p.mine('other@example.com', keys[1]), null);
  const big = 'x'.repeat(6 << 20),
    large = [1, 2, 3].map((i) => p.keep(E, `b${i}`, 'c', { page: big, chain: [] }).key);
  assert.deepEqual(await Promise.all(large.map(async (k) => !!(await p.mine(E, k)))), [false, true, true]);
  const shut = makePreviews({
    may: () => true,
    gather: async () => {
      throw new No('held');
    },
  });
  assert.equal(await shut.mine(E, shut.keep(E, 's', 'c', { page: 'page', chain: [] }).key), null);
});

test('a page in a Website card is kept beside the window’s, and asking whether it’s still the same keeps none', async (t) => {
  const w = await boot(t),
    get = (r) => w.call(r.frame, { headers: FRAMED }).then((x) => x.status);
  const inWindow = await w.post('preview', w.ask),
    one = await w.post('preview', { ...w.ask, on: 'card' }),
    two = await w.post('preview', { ...w.ask, on: 'card' });
  assert.equal(await get(inWindow), 200, 'a link made in the window goes on');
  assert.notEqual(await get(one), 200, 'the card has one at a time');
  assert.equal(await get(two), 200);
  const same = await w.post('preview', { ...w.ask, check: true });
  assert.deepEqual(same, { status: 200 });
  const other = await w.post('preview', { ...w.ask, hash: 'b'.repeat(64), check: true });
  assert.equal(other.status, 409);
  assert.equal(other.changed, true);
});
