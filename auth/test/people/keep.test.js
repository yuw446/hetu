// A browser that's kept in Work (src/people/keep.js): it gets nothing of Personal, by any address, until a passkey opens it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { device, GRAPH } from '../helpers.js';
import { isSpace } from '../../src/people/profiles.js';
import { FRAN, FRIEND, WORD, layout, open, stateOf, whole } from './whole.js';

const PROFILE = '/desk/api/profile',
  put = (call, body) => call(PROFILE, { method: 'PUT', body }),
  post = (call, p, body = {}) => call(`/desk/api/passkeys/${p}`, { method: 'POST', body });

/** A passkey of the one who's signed in: pass(call, asked) answers what a 428 asked for. */
async function passkey(s) {
  const d = device(s.auth.baseOrigin);
  assert.equal((await post(s.call, 'new')).status, 428);
  await s.call('/login?rd=/&check=add');
  const { options } = await (await post(s.call, 'new')).json(),
    r = await s.call('/desk/api/passkeys', { method: 'POST', body: d.make(options) });
  assert.equal(r.status, 200, await r.clone().text());
  const pass = async (call, r428) => {
    assert.equal(r428.status, 428, await r428.clone().text());
    const { check } = await r428.json();
    assert.equal(check.way, 'passkey');
    const a = await (await post(call, 'ask', check)).json(),
      ok = await post(call, 'check', d.sign(a.options));
    assert.equal(ok.status, 200, await ok.clone().text());
    return check;
  };
  return { pass, key: d };
}
/** All of Hetu with a board in Personal, a passkey, and this browser kept in Work. */
async function kept(t, how) {
  const s = await whole(t, how),
    mine = await passkey(s);
  assert.equal(s.desk.put(FRAN, 'secret', { name: `${WORD} board`, layout, version: 0 }).status, 200);
  await stateOf(s.call);
  const r = await put(s.call, { keep: true });
  assert.equal(r.status, 200, await r.clone().text());
  await stateOf(s.call); // the page loads again
  return { ...s, ...mine };
}

test('it takes a passkey to be there, and Work is all there is from then on', async (t) => {
  const s = await whole(t);
  await stateOf(s.call);
  const no = await put(s.call, { keep: true });
  assert.equal(no.status, 409);
  assert.match(await no.text(), /Add a passkey first/);
  assert.equal((await stateOf(s.call)).profile, 'personal');
  await passkey(s);
  const r = await put(s.call, { keep: true });
  assert.match(
    r.headers.get('set-cookie'),
    /^(__Host-)?hetu_keep=[\w-]{43}; Path=\/; HttpOnly; SameSite=Lax; Max-Age=34560000/,
  );
  assert.equal(r.headers.get('clear-site-data'), '"cache"');
  const state = await stateOf(s.call);
  assert.deepEqual([state.profile, state.kept, state.visit], ['work', true, undefined]);
  assert.ok(isSpace(state.email));
});

test('no address gives it anything of Personal, whichever it asks', async (t) => {
  const s = await kept(t),
    { call } = s;
  for (const app of ['hetu', 'invento']) assert.equal((await call(`/verify?app=${app}`)).status, 403, app);
  const at = new URL('../../src/routes/', import.meta.url),
    text = fs
      .readdirSync(at, { recursive: true })
      .filter((f) => f.endsWith('.js'))
      .map((f) => fs.readFileSync(new URL(f, at), 'utf8'))
      .join('\n'),
    pages = [
      ...new Set([
        '/invite',
        '/unblock',
        ...[...text.matchAll(/'(?:GET |POST )?(\/(?!desk\/)[a-z][\w./-]*)'/g)].map((m) => m[1]),
      ]),
    ].filter((p) => !['/login', '/logout', '/auth/google/callback'].includes(p));
  assert.ok(pages.includes('/account') && pages.includes('/app/allow'), pages.join(' '));
  for (const p of pages)
    for (const method of ['GET', 'POST']) {
      const r = await call(p, { method, ...(method === 'POST' ? { form: { app: 'invento', email: FRIEND } } : {}) }),
        said = await r.text();
      assert.ok(r.status < 500, `${method} ${p}: ${r.status}`);
      for (const word of [WORD, FRAN, 'invento.example.com'])
        assert.ok(!said.includes(word), `${method} ${p} says ${word}: ${said.slice(0, 300)}`);
    }
  assert.match(await (await call('/account')).text(), /kept in Work/);
  // A program that asks for a pass, and an AI for Personal, are turned away here and not sent round by Google.
  const ask = new URLSearchParams({
      client_id: s.auth.register({ redirect_uris: ['https://claude.ai/api/mcp/auth_callback'] }).client_id,
      redirect_uri: 'https://claude.ai/api/mcp/auth_callback',
      response_type: 'code',
      code_challenge: 'a'.repeat(43),
      code_challenge_method: 'S256',
      resource: GRAPH,
    }),
    r = await call(`/oauth/authorize?${ask}`);
  assert.ok([400, 403].includes(r.status), `${r.status}`);
  // Work goes on: its boards, and an AI of its own.
  assert.equal(
    (await call('/desk/api/boards/plans', { method: 'PUT', body: { name: 'Plans', layout, version: 0 } })).status,
    200,
  );
  ask.set('resource', `${s.auth.baseOrigin}/boards/mcp`);
  const page = await (await call(`/oauth/authorize?${ask}`)).text(),
    id = /action="\/confirm\/([\w-]{24})"/.exec(page)[1],
    a = await (await post(call, 'ask', { step: 'connect', of: id })).json();
  assert.equal((await post(call, 'check', s.key.sign(a.options))).status, 200);
  assert.match(await (await call(`/confirm/${id}`, { method: 'POST', form: {} })).text(), /Connect an AI to Work\?/);
});

test('signing in again in that browser, or as before in another, changes nothing for either', async (t) => {
  const s = await kept(t),
    other = s.browser();
  await s.call('/login?rd=/account');
  assert.equal((await stateOf(s.call)).profile, 'work');
  assert.equal((await s.call('/verify?app=invento')).status, 403, 'at another app’s address, which gets no mark');
  await s.call('/logout', { method: 'POST', form: {} });
  assert.equal((await s.call('/desk/api/state')).status, 401);
  await s.call('/login?rd=/');
  assert.equal((await stateOf(s.call)).profile, 'work');
  assert.equal((await s.call('/verify?app=invento')).status, 403);
  await other('/login?rd=/');
  assert.equal((await stateOf(other)).profile, 'personal');
  assert.equal((await other('/verify?app=invento')).status, 200);
});

test('the limit is the session’s, also without the mark or Work', async (t) => {
  const s = await kept(t);
  s.db.prepare('DELETE FROM kept_browsers').run();
  s.db.prepare('DELETE FROM session_profiles').run();
  assert.equal((await stateOf(s.call)).profile, 'work');
  // Work is gone: it's refused, and never Personal instead.
  s.db.prepare('DELETE FROM profiles').run();
  assert.equal((await s.call('/desk/api/state')).status, 401);
  const page = await s.call('/');
  assert.equal(page.status, 403);
  assert.match(await page.text(), /no Work for you now/);
});

test('a passkey opens Personal for an hour, once', async (t) => {
  const s = await kept(t),
    { call } = s,
    until = () => s.db.prepare('SELECT until FROM kept_sessions').get().until;
  const first = await put(call, { open: 'personal' });
  assert.equal((await s.pass(call, first)).step, 'visit');
  assert.equal((await put(call, { open: 'personal' })).status, 200);
  let state = await stateOf(call);
  assert.equal(state.profile, 'personal');
  assert.ok(state.kept && state.visit > 59 * 60_000 && state.visit <= 60 * 60_000, `${state.visit}`);
  assert.ok(state.boards.some((b) => b.id === 'secret'));
  assert.equal((await call('/verify?app=invento')).status, 200);
  // The hour is over.
  assert.ok(until() > Date.now());
  s.db.prepare('UPDATE kept_sessions SET until = ?').run(Date.now() - 1);
  assert.equal((await call('/desk/api/boards/secret')).status, 409, 'the page that’s still open');
  assert.equal((await call('/verify?app=invento')).status, 403);
  const back = await call('/desk/api/state');
  assert.equal(back.headers.get('clear-site-data'), '"cache"');
  state = await back.json();
  assert.equal(state.profile, 'work');
  assert.equal((await call('/desk/api/state')).headers.get('clear-site-data'), null, 'said once');
  // It asks again, also for someone whose checks count for 10 minutes, and going back early ends it at once.
  s.db.prepare('INSERT OR REPLACE INTO check_waits (email, minutes) VALUES (?, 10)').run(FRAN);
  await s.pass(call, await put(call, { open: 'personal' }));
  assert.equal((await put(call, { open: 'personal' })).status, 200);
  await stateOf(call);
  await open(call, 'work');
  assert.equal((await put(call, { open: 'personal' })).status, 428);
  assert.equal((await call('/verify?app=invento')).status, 403);
});

test('ending it takes a check of its own, and leaves Work open', async (t) => {
  const s = await kept(t),
    { call } = s;
  await s.pass(call, await put(call, { open: 'personal' }));
  const no = await put(call, { keep: false });
  assert.equal(no.status, 428, 'the check was for the hour');
  assert.equal((await s.pass(call, no)).step, 'unkeep');
  assert.equal((await put(call, { keep: false })).status, 200);
  const state = await stateOf(call);
  assert.deepEqual([state.profile, state.kept], ['work', undefined]);
  await open(call, 'personal');
  assert.equal((await stateOf(call)).kept, undefined);
  await call('/login?rd=/');
  assert.equal((await stateOf(call)).profile, 'personal', 'nor in a new session');
  assert.equal((await put(call, { keep: false })).status, 409);
});

test('what still told of Personal ends when it begins', async (t) => {
  const s = await whole(t),
    { call } = s;
  await passkey(s);
  await stateOf(call);
  const live = await call('/desk/api/ai/watch?board=desk');
  assert.match(live.headers.get('content-type'), /event-stream/);
  const ended = live.text().then(
    () => 'ended',
    () => 'ended',
  );
  assert.equal((await put(call, { keep: true })).status, 200);
  assert.equal(await Promise.race([ended, new Promise((go) => setTimeout(go, 2000, 'still there').unref())]), 'ended');
});
