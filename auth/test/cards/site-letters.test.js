// Messages from visitors of a website (src/cards/site-letters.js): who may write and when, what's kept, and that nobody but the owner's own page has the words.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeSite } from '../../src/cards/site.js';
import { answerOf, neighbour, plainWords } from '../../src/cards/site-letters.js';
import { bootAuth, POLICY_ENV } from '../helpers.js';

const E = 'fran@example.com',
  HOUR = 3600_000,
  DAY = 24 * HOUR,
  SECRET = 'xylophone-marmalade';
const V = { name: 'video', type: 'video', label: 'Picture' };
const CODE = `<main id="view"></main><script>hetu.send('video', 1);</script>`;

/** A Website card with a picture in it, online as "tube", and a clock. on: its box is on and on the page. */
async function boot(t, on = true) {
  const w = { t: Date.now(), mails: [] };
  let db0;
  const a = await bootAuth(t, {
    ai: true,
    env: { ...POLICY_ENV, OWNER_EMAILS: E },
    site: ({ db, desk, made, auth }) => {
      db0 = db;
      return (w.site = makeSite({
        db,
        desk,
        made,
        host: 'hetu.example.com',
        aliases: ['tube.example.com'],
        to: 'Fran <b>',
        may: (e) => auth.isOwner(e) && !w.barred,
        now: () => w.t,
        mail: () => ({ reaches: (e) => e === E, letters: (...m) => w.mails.push(m) }),
      }));
    },
  });
  await a.call('/login?rd=/');
  const pic = a.made.tool(E, 'artifact_make', { name: 'Tube', code: CODE, inlets: [], outlets: [V] });
  a.made.went(E, pic.artifact, 1, 'ran');
  const b = a.desk.list(E).find((x) => x.layout.panes.some((p) => p.id === pic.card)),
    layout = structuredClone(b.layout);
  layout.panes.push({ id: 'web', app: 'site', x: 0, y: 900, w: 480, h: 360 });
  layout.cables.push({ from: pic.card, out: 'video', to: 'web', in: 'video' });
  assert.equal((await a.desk.put(E, b.id, { name: b.name, version: b.version, layout })).status, 200);
  Object.assign(w, a, {
    db: db0,
    pic,
    letters: w.site.letters,
    async update() {
      const l = await w.site.look(E, 'web', 'tube', 'tube.example.com');
      assert.equal(l.no, undefined, l.no);
      const r = await w.site.online(E, 'web', 'tube', l.hash, '', 'tube.example.com');
      assert.equal(r.status, 200, r.error);
      return l;
    },
    stamp: () => /data-stamp="([^"]+)"/.exec(w.letters.page('tube'))[1],
    /** One written as a person does: some seconds after the box opened. */
    write(more = {}, ip = '203.0.113.1') {
      const stamp = w.stamp();
      w.t += 5000;
      return w.letters.take('tube', JSON.stringify({ words: 'Hello', stamp, ...more }), ip);
    },
    list: () => w.letters.list(E, 'tube').letters,
    post: (p, body = {}) => a.call(p, { method: 'POST', body, headers: { origin: a.base } }),
  });
  await w.update();
  if (on) {
    w.letters.change(E, 'tube', 'on');
    await w.update();
  }
  return w;
}

test('off at first, on the page only from the next Update, and off at once', async (t) => {
  const w = await boot(t, false);
  assert.equal(w.letters.page('tube'), null);
  assert.doesNotMatch(w.site.page('tube').page, /data-letter|frame-src/);
  w.letters.change(E, 'tube', 'on');
  assert.equal(w.letters.page('tube'), null, 'not before the page has it');
  const l = await w.update();
  assert.deepEqual(l.changes, { letters: true, cards: [] }, 'the window names it');
  const { page } = w.site.page('tube');
  assert.match(page, /<main data-letter="Fran &lt;b&gt;">/);
  assert.match(page, /connect-src 'none'; form-action 'none'; base-uri 'none'; frame-src https:\/\/\*\/letter"/);
  assert.match(w.letters.page('tube'), /Write to Fran &lt;b&gt;/);
  assert.equal(w.write().status, 204);
  const stamp = w.stamp();
  w.t += 5000;
  w.letters.change(E, 'tube', 'off');
  assert.equal(w.letters.page('tube'), null);
  assert.equal(w.letters.take('tube', JSON.stringify({ words: 'Late', stamp }), '203.0.113.9').status, 404);
  assert.equal(w.list().length, 1, 'what came stays');
  assert.equal((await w.site.look(E, 'web', 'tube', 'tube.example.com')).changes.letters, false);
  w.letters.change(E, 'tube', 'on');
  w.barred = true;
  assert.equal(w.letters.page('tube'), null, 'whoever may have no website gets no messages');
});

test('offline stops it and keeps what came, where the card still finds it; a cut-off deletes it', async (t) => {
  const w = await boot(t);
  w.write();
  w.site.offline('tube');
  assert.equal(w.letters.page('tube'), null);
  assert.deepEqual(w.site.names(E).boxes, [{ site: 'tube', card: 'web', on: true, count: 1, fresh: 1 }]);
  assert.deepEqual(w.site.names('friend@example.com').boxes, [], 'only its owner’s');
  assert.deepEqual(w.letters.list('friend@example.com', 'tube').letters, []);
  w.letters.forget('Fran@example.com');
  assert.deepEqual(w.site.names(E).boxes, []);
  assert.equal(w.db.prepare('SELECT COUNT(*) AS n FROM site_letters').get().n, 0);
});

test('going back to an earlier page: visitors can write if that page has the box, and never while it’s off', async (t) => {
  const w = await boot(t),
    back = (n) => {
      const r = w.site.story.back(E, 'tube', n, w.site.story.one(E, 'tube', n).hash);
      assert.equal(r.status, 200, r.error);
    };
  assert.ok(w.letters.page('tube'));
  back(1); // from before the switch was on
  assert.equal(w.letters.page('tube'), null);
  assert.doesNotMatch(w.site.page('tube').page, /data-letter=/);
  back(2);
  assert.ok(w.letters.page('tube'));
  w.letters.change(E, 'tube', 'off');
  back(1);
  back(2);
  assert.equal(w.letters.page('tube'), null, 'the switch is over the page');
});

test('what’s kept: plain words, one plain address, when, and nothing of where from', async (t) => {
  const w = await boot(t);
  assert.equal(
    w.write({ words: ' \u202eHi\u0007\r\n\r\n\r\n\r\nthere 👩‍🚀\u200b ', answer: 'ana+x@example.com' }).status,
    204,
  );
  const [x] = w.list();
  assert.deepEqual([x.words, x.answer, x.at, x.seen], ['Hi\n\nthere 👩‍🚀', 'ana+x@example.com', w.t, false]);
  const all = JSON.stringify(w.db.prepare('SELECT * FROM site_letters').all());
  assert.doesNotMatch(all, /203\.0/);
  assert.equal([...plainWords('é'.repeat(3000), 1000)].length, 1000);
  for (const bad of [
    'a@b.co?subject=x',
    'a@b.co&cc=c@d.co',
    'a@b.co,c@d.co',
    'a b@c.co',
    'a@b.co\nBcc: c@d.co',
    'a',
    'a@b',
    '"a"@b.co',
    '%0a@b.co',
  ])
    assert.equal(answerOf(bad), null, bad);
  assert.equal(w.write({ answer: 'a@b.co?body=x' }, '203.0.113.2').status, 422);
  for (const body of ['', '[]', 'null', '{"words":7}', '{"words":"  "}'])
    assert.equal(w.letters.take('tube', body, '203.0.113.3').status, 400, body);
  w.t += 366 * DAY;
  w.letters.tidy();
  assert.equal(w.list().length, 0, 'a year at most');
});

test('limits: each address and its neighbours, the website, a full box, and what no person fills in or sends', async (t) => {
  const w = await boot(t);
  assert.equal(w.write().status, 204);
  assert.equal(w.write().status, 429, 'one a minute');
  for (let i = 0; i < 4; i++) {
    w.t += 61_000;
    assert.equal(w.write().status, 204);
  }
  w.t += 61_000;
  assert.equal(w.write().status, 429, 'five a day');
  assert.equal(neighbour('2001:db8:1:2:3::4'), neighbour('2001:0db8:1:2:ffff:1:2:3'));
  assert.notEqual(neighbour('2001:db8:1:2::4'), neighbour('2001:db8:1:3::4'));
  assert.equal(neighbour('::ffff:203.0.113.7'), '203.0.113.7');
  w.t += 2 * HOUR;
  let took = 0;
  for (let i = 0; i < 40; i++) if (w.write({}, `198.51.100.${i}`).status === 204) took++;
  assert.equal(took, 30, 'thirty an hour for the website');
  assert.equal(w.write({ site: 'http://spam.example' }, '192.0.2.1').status, 204, 'a program is told it went well');
  assert.equal(w.list().length, 35);
  w.t += DAY;
  const quick = w.stamp();
  assert.equal(w.letters.take('tube', JSON.stringify({ words: 'x', stamp: quick }), '192.0.2.2').status, 409);
  w.t += DAY + 1;
  const late = w.letters.take('tube', JSON.stringify({ words: 'x', stamp: quick }), '192.0.2.2');
  assert.equal(late.status, 409);
  w.t += 4000;
  assert.equal(w.letters.take('tube', JSON.stringify({ words: 'x', stamp: late.stamp }), '192.0.2.2').status, 204);
  const add = w.db.prepare("INSERT INTO site_letters (email, site, words, answer, at) VALUES (?, 'tube', 'x', '', ?)");
  while (w.list().length < 200) add.run(E, w.t);
  assert.equal(w.write({}, '192.0.2.3').status, 507);
  assert.equal(w.letters.list(E, 'tube').full, true);
});

test('an email only when it’s asked for, one an hour, with no words in it', async (t) => {
  const w = await boot(t);
  w.write({ words: SECRET });
  assert.deepEqual(w.mails, []);
  w.letters.change(E, 'tube', 'mail');
  w.write({ words: SECRET }, '192.0.2.1');
  assert.equal(w.mails.length, 1);
  w.write({}, '192.0.2.2');
  w.write({}, '192.0.2.3');
  w.letters.tidy();
  assert.equal(w.mails.length, 1);
  w.t += HOUR;
  w.letters.tidy();
  assert.deepEqual(w.mails.at(-1), [E, 'tube', 2]);
  assert.doesNotMatch(JSON.stringify(w.mails), new RegExp(SECRET));
  w.t += HOUR;
  w.letters.tidy();
  assert.equal(w.mails.length, 2, 'nothing new, no email');
});

test('refused on a page with code from somebody else’s file, with why', async (t) => {
  const w = await boot(t);
  w.db.prepare('UPDATE desk_made SET given = 1 WHERE id = ?').run(w.pic.artifact);
  const l = await w.site.look(E, 'web', 'tube');
  assert.match(l.no, /“Tube” came in a file.*Visitors can write to me/);
});

test('its addresses: the box is sealed and only at its own, with no "?", and a preview has none', async (t) => {
  const w = await boot(t),
    at = (p, o = {}) => w.call(p, { cookie: '', ...o });
  for (const [path, host] of [
    ['/site/letter/tube', 'tube.hetu.example.com'],
    ['/site/letter/at/tube.example.com', 'tube.example.com'],
  ]) {
    const r = await at(path);
    assert.equal(r.status, 200, path);
    const csp = r.headers.get('content-security-policy');
    assert.match(csp, /^sandbox allow-scripts; default-src 'none';/);
    assert.ok(csp.includes(`connect-src https://${host}/letter; form-action 'none'`), csp);
    assert.equal(r.headers.get('cache-control'), 'no-store');
    assert.equal(r.headers.get('set-cookie'), null);
    assert.equal(r.headers.get('access-control-allow-origin'), null);
    assert.match(await r.text(), /content="script-src 'sha256-[\w+/=]+'"/);
  }
  for (const none of ['tube?a=1', 'other', 'at/other.example.com', 'preview', ''])
    assert.equal((await at(`/site/letter/${none}`)).status, 404, none);
  const stamp = w.stamp();
  w.t += 5000;
  const send = (path, words = 'Hi') =>
    fetch(`${w.base}${path}`, {
      method: 'POST',
      headers: { 'content-type': 'text/plain', origin: 'null' },
      body: JSON.stringify({ words, stamp }),
    });
  assert.equal((await send('/site/letter/tube?words=x')).status, 404);
  const r = await send('/site/letter/tube');
  assert.equal(r.status, 204);
  assert.equal(r.headers.get('access-control-allow-origin'), '*');
  assert.equal((await send('/site/letter/tube', 'x'.repeat(9000))).status, 413);
  assert.equal(w.list().length, 1);
  const l = await w.site.look(E, 'web', 'tube', ''),
    shown = await w.site.show(E, 'web', 'tube', l.hash, '');
  assert.match(await w.site.previews.mine(E, shown.key), /<main data-preview data-letter=/);
});

test('only the owner’s own desk page has the words: no tool, search, look at the board or list of websites', async (t) => {
  const w = await boot(t);
  w.write({ words: SECRET });
  const got = await (await w.call('/desk/api/site/letters?name=tube')).json();
  assert.equal(got.letters[0].words, SECRET);
  assert.equal((await fetch(`${w.base}/desk/api/site/letters?name=tube`)).status, 401);
  assert.equal(
    (await w.call('/desk/api/site/letters', { method: 'POST', body: { name: 'tube', do: 'empty', id: 9 } })).status,
    403,
    'not from another page',
  );
  assert.equal((await w.post('/desk/api/site/letters', { name: 'tube', do: 'sing' })).status, 400);
  const b = w.desk.list(E).find((x) => x.layout.panes.some((p) => p.id === 'web'));
  for (const said of [
    await (await w.call('/desk/api/site/names')).text(),
    await (await w.call('/desk/api/state')).text(),
    JSON.stringify(await w.site.look(E, 'web', 'tube')),
    JSON.stringify([w.site.sitesOf(E), w.site.keptOf('tube'), b]),
  ])
    assert.ok(!said.includes(SECRET));
  const { letters } = await (
    await w.post('/desk/api/site/letters', { name: 'tube', do: 'delete', id: got.letters[0].id })
  ).json();
  assert.deepEqual(letters, []);
});
