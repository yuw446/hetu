import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { makeDesk } from '../../src/boards/desk.js';
import { bare } from '../../src/cards/bare.js';
import { makeFlyers } from '../../src/cards/flyers.js';
import { LOOKS, outline, rowGuests, toHtml, typedGuests } from '../../desk/cards/flyer-look.js';
import { portsOf } from '../../desk/cords/patch.js';
import { POLICY_ENV, bootAuth } from '../helpers.js';

const E = 'fran@example.com',
  PIC = 'a'.repeat(32),
  PAGE = {
    look: 'comic',
    title: 'Koi night',
    words: 'Come over',
    when: 'Saturday at seven',
    where: '',
    bring: '',
    reply: 'luna@example.com',
  };
const named = (...names) => typedGuests(names.join('\n'));
const layout = (more = []) => ({
  panes: [
    { id: 'page', app: 'flyer', x: 0, y: 0, w: 600, h: 500 },
    { id: 'poster', app: 'paint', x: 700, y: 0, w: 400, h: 400 },
    ...more,
  ],
  cables: [{ from: 'poster', out: 'image', to: 'page', in: 'image' }],
});
const part = (name, data = '') => {
  const d = Buffer.from(data, 'latin1'),
    b = Buffer.alloc(12 + d.length);
  b.writeUInt32BE(d.length);
  b.write(name, 4, 'latin1');
  d.copy(b, 8);
  return b;
};
/** A PNG as far as Hetu looks at one, with a prompt in it. */
const png = (dot, ...more) =>
  Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    part('IHDR', '\0'.repeat(13)),
    part('tEXt', 'prompt\0a party for Bao'),
    ...more,
    part('IDAT', dot.repeat(80)),
    part('IEND'),
  ]);
const tokenOf = (g) => g.link.split('/').at(-1);

function boot(t, more = {}) {
  const db = new DatabaseSync(':memory:'),
    desk = makeDesk({ db }),
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'flyers-')),
    last = { id: '' },
    ok = { in: true },
    clock = { t: 1000 };
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const source = path.join(dir, 'made.png');
  fs.writeFileSync(source, png('1'));
  const put = (l) => {
    const b = desk.list(E)[0];
    assert.equal(desk.put(E, b.id, { name: 'Desk', version: b.version, layout: l }).status, 200);
  };
  put(layout());
  const flyers = makeFlyers({
    db,
    desk,
    dir: path.join(dir, 'kept'),
    base: 'https://hetu.example',
    lastOf: () => last.id,
    drawn: (e, id) => (e === E && id === PIC ? { path: source, kind: 'image/png' } : null),
    may: () => ok.in,
    now: () => clock.t,
    ...more,
  });
  const kept = () => (fs.existsSync(path.join(dir, 'kept')) ? fs.readdirSync(path.join(dir, 'kept')) : []);
  return {
    db,
    desk,
    flyers,
    put,
    last,
    ok,
    clock,
    source,
    kept,
    on: (seen = {}) => flyers.online(E, 'page', { page: PAGE, picture: last.id, guests: [], ...seen }),
  };
}

test('every guest has an address of their own, and the page says their name', (t) => {
  const g = boot(t),
    r = g.on({ guests: named('Bao', 'Ines') });
  assert.equal(r.status, 200);
  const [bao, ines] = r.live.guests;
  assert.match(bao.link, /^https:\/\/hetu\.example\/i\/[0-9a-f]{32}$/);
  assert.notEqual(bao.link, ines.link);
  const page = g.flyers.page(tokenOf(bao));
  assert.match(page, /Bao/);
  assert.doesNotMatch(page, /Ines/);
  assert.match(page, /Koi night/);
  assert.match(page, /mailto:luna@example\.com\?subject=[^"]*Bao/);
  assert.equal(g.flyers.page('0'.repeat(32)), null);
  assert.equal(g.flyers.page('nope'), null);
  assert.deepEqual(
    JSON.parse(g.flyers.textOf(E, 'page')).map((x) => [x.Name, x.Link]),
    [
      ['Bao', bao.link],
      ['Ines', ines.link],
    ],
  );
});

test('an update keeps the links, ends those of guests taken off, and nothing shows before it', (t) => {
  const g = boot(t),
    [bao, ines] = g.on({ guests: named('Bao', 'Ines') }).live.guests;
  assert.equal(g.flyers.save(E, 'page', { page: { ...PAGE, title: 'Moon night' }, guests: 'Bao\nMarek' }).status, 200);
  assert.match(g.flyers.page(tokenOf(bao)), /Koi night/, 'typing changes nothing for guests');
  assert.ok(g.flyers.page(tokenOf(ines)));
  const next = g.on({ page: { ...PAGE, title: 'Moon night' }, guests: named('Bao', 'Marek') }).live.guests;
  assert.equal(next[0].link, bao.link);
  assert.match(g.flyers.page(tokenOf(bao)), /Moon night/);
  assert.equal(g.flyers.page(tokenOf(ines)), null);
  assert.match(g.flyers.page(tokenOf(next[1])), /Marek/);
  const again = g.on({ guests: named('Ines') }).live.guests;
  assert.notEqual(again[0].link, ines.link, 'an ended link never comes back');
});

test('rows keep a guest’s link through a new name, and only the Name column is read', (t) => {
  const rows = (name) =>
    rowGuests(
      JSON.stringify([
        { id: 'r-1', Email: 'bao@example.com', Name: name },
        { id: 'r-2', Email: 'x@example.com', Name: '' },
      ]),
    );
  assert.deepEqual(rows('Bao'), [{ key: 'row:r-1', name: 'Bao' }]);
  assert.deepEqual(
    typedGuests('Bao\n bao \n\nInes').map((x) => x.name),
    ['Bao', 'Ines'],
  );
  assert.deepEqual(rowGuests('[]'), []);
  assert.deepEqual(rowGuests('[null, 3]'), []);
  const g = boot(t),
    [a] = g.on({ guests: rows('Bao') }).live.guests,
    [b] = g.on({ guests: rows('Bảo') }).live.guests;
  assert.equal(a.link, b.link);
  assert.match(g.flyers.page(tokenOf(b)), /Bảo/);
});

test('with no guests there is one link for everyone', (t) => {
  const g = boot(t),
    { live } = g.on();
  assert.equal(live.guests.length, 1);
  assert.equal(live.guests[0].name, '');
  assert.match(g.flyers.page(tokenOf(live.guests[0])), /I’m coming|I%E2%80%99m%20coming/);
});

test('nothing typed can become part of the page’s code', () => {
  const bad = '"><script>alert(1)</script><img src=x onerror=1>';
  for (const [look] of LOOKS) {
    const html = toHtml(
      outline(
        { look, title: bad, words: bad, when: bad, where: bad, bring: bad, reply: `a@b.co?cc=x${bad}` },
        { guest: bad, picture: '/i/x/picture' },
      ),
    );
    assert.doesNotMatch(html, /<script|<img src=x|javascript:/i);
    assert.match(html, /&#60;script/);
    assert.doesNotMatch(html, /mailto:/, 'only a plain address gets a link');
  }
});

test('the picture online is a copy, and a different one than the card showed is turned down', (t) => {
  const g = boot(t);
  g.last.id = PIC;
  assert.equal(g.on({ picture: '' }).status, 409);
  const [one] = g.on().live.guests,
    token = tokenOf(one);
  fs.writeFileSync(g.source, png('2'));
  const shows = () => fs.readFileSync(g.flyers.picture(token).path, 'latin1');
  assert.match(shows(), /IDAT1+/);
  assert.doesNotMatch(shows(), /Bao|tEXt/);
  assert.equal(g.kept().length, 1);
  g.on();
  assert.equal(g.kept().length, 1, 'the old copy goes');
  assert.match(shows(), /IDAT2+/);
  fs.writeFileSync(g.source, 'no picture');
  assert.equal(g.on().status, 409);
  assert.match(shows(), /IDAT2+/);
  g.last.id = '';
  g.on();
  assert.equal(g.kept().length, 0);
  assert.equal(g.flyers.picture(token), null);
});

test('it goes offline by the button, with its card, and with its owner', (t) => {
  const g = boot(t);
  g.last.id = PIC;
  const token = tokenOf(g.on({ guests: named('Bao') }).live.guests[0]);
  g.ok.in = false;
  assert.equal(g.flyers.page(token), null);
  assert.equal(g.on().status, 403);
  g.ok.in = true;
  assert.ok(g.flyers.page(token));
  g.put({ panes: [], cables: [] });
  assert.equal(g.flyers.page(token), null);
  assert.equal(g.flyers.picture(token), null);
  g.put(layout());
  assert.ok(g.flyers.page(token), 'undo brings the card and its page back');
  assert.equal(g.flyers.offline(E, 'page').live, null);
  assert.equal(g.flyers.page(token), null);
  assert.equal(g.kept().length, 0);
  assert.notEqual(tokenOf(g.on({ guests: named('Bao') }).live.guests[0]), token);
  g.put({ panes: [{ id: 'other', app: 'flyer', x: 0, y: 0, w: 600, h: 500 }], cables: [] });
  g.clock.t += 8 * 24 * 3600_000;
  g.flyers.tidy();
  assert.equal(g.db.prepare('SELECT count(*) n FROM desk_flyers').get().n, 0);
  assert.equal(g.db.prepare('SELECT count(*) n FROM desk_flyer_guests').get().n, 0);
  assert.equal(g.kept().length, 0);
});

test('what can’t go online says why', (t) => {
  const g = boot(t);
  assert.match(g.on({ page: { ...PAGE, title: ' ' } }).error, /title/);
  assert.match(g.on({ page: { ...PAGE, reply: 'luna' } }).error, /email/);
  assert.equal(
    g.on({
      guests: [
        { key: 'a', name: 'A' },
        { key: 'a', name: 'B' },
      ],
    }).status,
    400,
  );
  assert.equal(g.on({ guests: [{ name: 'A' }] }).status, 400);
  assert.equal(g.on({ guests: Array.from({ length: 201 }, (_, i) => ({ key: `k${i}`, name: 'A' })) }).status, 400);
  assert.equal(g.flyers.online(E, 'elsewhere', { page: PAGE }).status, 404);
  assert.equal(g.flyers.state('someone@example.com', 'page').status, 404);
});

test('a guest opens it with no sign-in and no scripts; only its owner’s own page can put it there', async (t) => {
  const s = await bootAuth(t, {
    env: { ...POLICY_ENV, OWNER_EMAILS: E },
    flyers: ({ db, desk, base }) => makeFlyers({ db, desk, dir: os.tmpdir(), base }),
  });
  await s.call('/login?rd=/');
  const [b] = s.desk.list(E);
  s.desk.put(E, b.id, {
    name: 'Desk',
    version: b.version,
    layout: { panes: [{ id: 'page', app: 'flyer', x: 0, y: 0, w: 600, h: 500 }], cables: [] },
  });
  const at = '/desk/api/flyers/page/online',
    body = { page: PAGE, picture: '', guests: named('Bao') };
  assert.equal((await fetch(s.base + at, { method: 'POST', body: '{}' })).status >= 400, true);
  assert.equal(
    (await s.call(at, { method: 'POST', body, headers: { origin: 'https://elsewhere.example' } })).status,
    403,
  );
  const r = await s.call(at, { method: 'POST', body, headers: { origin: s.base } });
  assert.equal(r.status, 200);
  const { link } = (await r.json()).live.guests[0],
    page = await fetch(link);
  assert.equal(page.status, 200);
  const policy = page.headers.get('content-security-policy');
  assert.match(policy, /default-src 'none'/);
  assert.doesNotMatch(policy, /script-src|unsafe/);
  assert.equal(page.headers.get('referrer-policy'), 'no-referrer');
  assert.match(page.headers.get('x-robots-tag'), /noindex/);
  assert.equal(page.headers.getSetCookie().length, 0);
  const html = await page.text();
  assert.match(html, /Bao/);
  assert.doesNotMatch(html, /<script|fran@/i);
  assert.equal((await fetch(link, { method: 'POST' })).status, 405);
  assert.equal((await fetch(`${s.base}/i/fonts/outfit.woff2`)).headers.get('content-type'), 'font/woff2');
  assert.equal((await fetch(`${s.base}/i/fonts/constructor.woff2`)).status, 404);
  assert.equal((await s.call(at, { method: 'DELETE', headers: { origin: s.base } })).status, 200);
  assert.equal((await fetch(link)).status, 404);
});

test('the card takes words, guests and a picture, and gives links', () => {
  const { in: ins, out } = portsOf({ app: 'flyer' });
  assert.deepEqual([ins.map((x) => x.name), out.map((x) => x.name)], [['text', 'guests', 'image'], ['links']]);
});

test('a week after its card went, a page doesn’t come back with an old board', (t) => {
  for (const how of ['tidy', 'guest', 'nobody']) {
    const g = boot(t);
    g.last.id = PIC;
    const token = tokenOf(g.on({ guests: named('Bao') }).live.guests[0]);
    g.put({ panes: [], cables: [] });
    g.clock.t += 400 * 24 * 3600_000;
    if (how === 'tidy') g.flyers.tidy();
    if (how === 'guest') assert.equal(g.flyers.page(token), null);
    if (how !== 'nobody') assert.equal(g.kept().length, 0);
    g.put(layout());
    assert.equal(g.flyers.page(token), null, how);
    assert.equal(g.kept().length, 0);
    assert.equal(g.flyers.state(E, 'page').live, null);
  }
});

test('an emoji where a text is cut doesn’t break the page', (t) => {
  for (const title of ['x'.repeat(79) + '🐟', '\ud83d alone', 'x'.repeat(77) + '👩‍👩‍👧']) {
    const g = boot(t),
      r = g.on({ page: { ...PAGE, title }, guests: named('B'.repeat(59) + '🐟') });
    assert.equal(r.status, 200);
    const page = g.flyers.page(tokenOf(r.live.guests[0]));
    assert.match(page, /mailto:/);
    assert.ok(page.isWellFormed());
  }
});

test('a picture for guests has only the picture in it', () => {
  const chunk = (name, data) => {
    const d = Buffer.from(data, 'latin1'),
      h = Buffer.alloc(8);
    h.write(name, 'latin1');
    h.writeUInt32LE(d.length, 4);
    return Buffer.concat([h, d, Buffer.alloc(d.length % 2)]);
  };
  const riff = (...c) => {
    const body = Buffer.concat(c),
      h = Buffer.from('RIFF\0\0\0\0WEBP', 'latin1');
    h.writeUInt32LE(body.length + 4, 4);
    return Buffer.concat([h, body]);
  };
  const webp = bare(
    riff(
      chunk('VP8X', '\x2c\0\0\0' + '\0'.repeat(6)),
      chunk('ICCP', 'colour'),
      chunk('VP8L', 'p'.repeat(91)),
      chunk('EXIF', 'Bao'),
      chunk('XMP ', 'Bao'),
    ),
  );
  assert.equal(webp.readUInt32LE(4), webp.length - 8);
  assert.equal(webp[20], 0x20);
  assert.doesNotMatch(webp.toString('latin1'), /Bao|EXIF|XMP/);
  assert.match(webp.toString('latin1'), /ICCP.*p{91}/s);
  const seg = (mark, data) => {
      const d = Buffer.from(data, 'latin1'),
        h = Buffer.from([0xff, mark, 0, 0]);
      h.writeUInt16BE(d.length + 2, 2);
      return Buffer.concat([h, d]);
    },
    scan = Buffer.concat([seg(0xda, 'scan'), Buffer.from([1, 0xff, 0, 2, 0xff, 0xd0, 3]), Buffer.alloc(90, 5)]);
  const jpg = bare(
    Buffer.concat([
      Buffer.from([0xff, 0xd8]),
      seg(0xe0, 'JFIF'),
      seg(0xe1, 'Exif\0\0Bao'),
      seg(0xe2, 'ICC_PROFILE\0abc'),
      seg(0xee, 'Adobe12'),
      seg(0xc0, 'size'),
      scan,
      seg(0xfe, 'Bao'),
      scan,
      Buffer.from([0xff, 0xd9]),
      Buffer.from('Bao'),
    ]),
  );
  assert.doesNotMatch(jpg.toString('latin1'), /Bao|Exif/);
  assert.equal(jpg.toString('latin1').split('scan').length, 3);
  assert.match(jpg.toString('latin1'), /ICC_PROFILE.*Adobe.*size/s);
  assert.deepEqual([...jpg.subarray(-2)], [0xff, 0xd9]);
  const p = bare(
    Buffer.concat([png('1', part('eXIf', 'Bao'), part('iTXt', 'Bao'), part('sRGB', '0')), Buffer.from('Bao')]),
  ).toString('latin1');
  assert.doesNotMatch(p, /Bao/);
  assert.match(p, /sRGB/);
  assert.ok(p.endsWith('IEND\0\0\0\0'));
  // A phone's photo keeps the way up it goes, and nothing else that stood beside it.
  const tiff = (way) =>
      'MM\0*\0\0\0\x08\0\x02' +
      '\x01\x0f\0\x02\0\0\0\x04Bao\0' +
      `\x01\x12\0\x03\0\0\0\x01\0${String.fromCharCode(way)}\0\0` +
      '\0\0\0\0',
    photo = (way) =>
      bare(
        Buffer.concat([Buffer.from([0xff, 0xd8]), seg(0xe1, `Exif\0\0${tiff(way)}`), scan, Buffer.from([0xff, 0xd9])]),
      ).toString('latin1');
  assert.match(photo(6), /\x12\x01\x03\0\x01\0\0\0\x06/);
  assert.doesNotMatch(photo(6), /Bao/);
  assert.doesNotMatch(photo(1) + photo(9), /Exif/);
  assert.match(bare(png('1', part('eXIf', tiff(8)))).toString('latin1'), /eXIfII\*\0.*\x12\x01\x03\0\x01\0\0\0\x08/s);
  for (const bad of [png('1').subarray(0, 150), Buffer.alloc(300), Buffer.alloc(0)]) assert.equal(bare(bad), null);
});

test('on a closed board a page is offline and kept, and deleted with the board it goes', (t) => {
  const DAY = 24 * 3600_000,
    g = boot(t);
  g.last.id = PIC;
  const token = tokenOf(g.on({ guests: named('Bao') }).live.guests[0]);
  g.desk.put(E, 'b-2', { name: 'Other', position: 2, layout: {} });
  g.desk.close(E, 'desk');
  assert.equal(g.flyers.page(token), null);
  g.clock.t += 40 * DAY;
  g.flyers.tidy();
  assert.equal(g.flyers.page(token), null);
  assert.equal(g.kept().length, 1);
  g.desk.openAgain(E, 'desk');
  assert.match(g.flyers.page(token), /Bao/);
  g.desk.close(E, 'desk');
  g.desk.forget(E, 'desk');
  g.clock.t += 8 * DAY;
  g.flyers.tidy();
  assert.equal(g.kept().length, 0);
});
