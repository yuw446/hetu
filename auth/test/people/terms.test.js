import { test } from 'node:test';
import assert from 'node:assert/strict';
import { bootAuth } from '../helpers.js';
import { ICONS } from '../../desk/shared/icons.js';
import { DETAILS, detailsFrom, htmlOf, TEXTS } from '../../src/people/terms.js';

const details = {
  who: 'Test Owner, Test Lab',
  contact: 'hi@example.com',
  place: 'Testland',
  age: '18',
  server: 'Testland',
  host: 'Testhost',
  backups: 'Backups are kept in Testland.',
  law: 'Testland',
};
const NEW = 'friend@example.com';
const env = { OWNER_EMAILS: 'fran@example.com', SIGNIN_EMAILS: `fran@example.com,${NEW}` };
const boot = (t, more = {}) =>
  bootAuth(t, { dev: NEW, env, records: true, welcome: true, terms: { details }, ...more });
const at = (r) => {
  const u = new URL(r.headers.get('location'), 'http://x');
  return u.pathname + u.search;
};

test('every blank in the texts is a detail, and every detail is used', () => {
  const used = new Set(Object.values(TEXTS).flatMap((t) => [...t.text.matchAll(/\{(\w+)\}/g)].map((m) => m[1])));
  assert.ok(used.delete('name'), 'the short form of who');
  assert.deepEqual([...used].sort(), Object.keys(DETAILS).sort());
});
test('the details come from .env, and a missing one stays blank', () => {
  assert.deepEqual(detailsFrom({ TERMS_WHO: ' Test Owner ', TERMS_AGE: 18 }), {
    who: 'Test Owner',
    contact: '',
    place: '',
    age: '18',
    server: '',
    host: '',
    backups: '',
    law: '',
    source: '',
  });
});
test('every point in short is a bold sentence and one more, with an icon that exists', () => {
  for (const t of Object.values(TEXTS)) {
    const lines = t.text
      .split(/^## /m)[1]
      .split('\n')
      .filter((l) => l.startsWith('- '));
    assert.equal(lines.length, t.points.length);
    for (const l of lines) assert.match(l, /^- \*\*[^*]+[.]\*\* [^*]+[.]$/);
    for (const i of [t.icon, ...t.points]) assert.ok(Object.hasOwn(ICONS, i), i);
  }
});
test('while a detail is blank nothing shows and nobody is asked', async (t) => {
  const a = await boot(t, { terms: { details: { ...details, contact: ' ' } } });
  assert.equal(at(await a.call('/login?rd=/')), '/');
  for (const p of ['/privacy', '/terms', '/agree']) assert.equal((await a.call(p)).status, 404, p);
  assert.equal((await a.call('/')).status, 200);
  const s = await (await a.call('/desk/api/state')).json();
  assert.equal(s.terms, undefined);
  assert.ok(!s.boards[0].layout.panes.some((p) => p.app === 'terms'));
});
test('anyone can read both texts, with the details in them and no blanks left', async (t) => {
  const a = await boot(t);
  for (const [p, title] of [
    ['/privacy', 'Privacy notice'],
    ['/terms', 'User agreement'],
  ]) {
    const r = await a.call(p),
      body = await r.text();
    assert.equal(r.status, 200);
    assert.match(body, new RegExp(`<h1>${title}</h1>`));
    assert.match(body, /Test Owner/);
    assert.match(body, /hi@example\.com/);
    assert.doesNotMatch(body.replace(/<style>[^]*?<\/style>/g, ''), /[{}]|\*\*/);
  }
  const notice = await (await a.call('/privacy')).text();
  assert.match(notice, /is run by Test Owner, Test Lab, based in/);
  assert.match(notice, /<b>Test Owner runs this Hetu\.<\/b>/);
  assert.match(await (await a.call('/')).text(), /href="\/privacy"/);
});
test('someone new agrees once, then goes where they were going', async (t) => {
  const a = await boot(t),
    r = await a.call('/login?rd=/account');
  assert.match(at(r), /^\/agree\?rd=/);
  assert.match(at(await a.call('/')), /^\/agree/, 'the desk waits');
  assert.match(at(await a.call('/account')), /^\/agree/);
  const ask = await (await a.call(at(r))).text(),
    rd = ask.match(/name="rd" value="([^"]*)"/)[1].replace(/&#(\d+);/g, (_, n) => String.fromCharCode(n));
  assert.match(ask, /at least 18/);
  assert.equal(
    (await a.call('/agree', { method: 'POST', form: { version: 1, rd }, headers: { origin: 'https://evil.example' } }))
      .status,
    403,
  );
  const old = await a.call('/agree', { method: 'POST', form: { version: 0, rd } });
  assert.equal(old.status, 200, 'the page of an older version doesn’t count');
  assert.match(await old.text(), /I agree/);
  assert.equal(at(await a.call('/agree', { method: 'POST', form: { version: 1, rd } })), '/account');
  assert.equal((await a.call('/')).status, 200);
  const s = await (await a.call('/desk/api/state')).json();
  assert.ok(s.terms.agreed > 0);
  assert.equal(s.terms.owner, undefined);
  assert.ok(s.terms.short.privacy.length > 3);
  assert.ok(s.boards[0].layout.panes.some((p) => p.app === 'terms'));
  assert.deepEqual(
    a.db
      .prepare('SELECT email, version FROM agreed')
      .all()
      .map((x) => ({ ...x })),
    [{ email: NEW, version: 1 }],
  );
  assert.equal(at(await a.call('/login?rd=/')), '/', 'not asked again');
});
test('where it goes on to is one of Hetu’s own places', async (t) => {
  const a = await boot(t);
  await a.call('/login?rd=/');
  for (const rd of ['https://evil.example/', '//evil.example', 'javascript:alert(1)'])
    assert.equal(at(await a.call('/agree', { method: 'POST', form: { version: 1, rd } })), '/');
  const b = await boot(t);
  await b.call('/login?rd=/');
  assert.doesNotMatch(await (await b.call('/agree?rd=%22%3E%3Cscript%3E')).text(), /"><script/);
});
test('a new version asks again and says what changed; the owner is never asked', async (t) => {
  const a = await boot(t, { terms: { details, version: 2, changed: 'Backups are kept longer.' } });
  a.db.prepare('INSERT INTO agreed VALUES (?, 1, 1)').run(NEW);
  const ask = await (await a.call(at(await a.call('/login?rd=/')))).text();
  assert.match(ask, /Something changed/);
  assert.match(ask, /Backups are kept longer\./);
  const o = await boot(t, { dev: 'fran@example.com' });
  assert.equal(at(await o.call('/login?rd=/')), '/');
  assert.equal((await o.call('/')).status, 200);
  const { terms } = await (await o.call('/desk/api/state')).json();
  assert.equal(terms.agreed, null);
  assert.equal(terms.owner, true, 'Settings says why there’s no date');
});
test('signed out, the page that asks sends them to sign in', async (t) => {
  const a = await boot(t);
  assert.match(at(await a.call('/agree?rd=/')), /^\/login\?rd=/);
});
test('the texts’ Markdown', () => {
  assert.equal(
    htmlOf('## A <b>\n\n- **x** y\n- [z](/privacy)\n\n| h | i |\n| --- | --- |\n| 1 | 2 |'),
    '<h2>A &#60;b&#62;</h2>\n<ul><li><b>x</b> y</li><li><a href="/privacy">z</a></li></ul>\n<table><thead><tr><th scope="col">h</th><th scope="col">i</th></tr></thead><tbody><tr><td>1</td><td>2</td></tr></tbody></table>',
  );
});
