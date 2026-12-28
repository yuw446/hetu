// A Hetu at home (selfhost/home.sh): on one's own computer, with a code from the terminal in place of Google.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { problemWith, newSecrets, envFor, homeOf, nginxFrom, theirs, AT_HOME } from '../selfhost/settings.js';
import { newCode, useCode, makeDoor, LASTS } from '../selfhost/door.js';
import { makeAuthVerifier } from '../src/authjwt.js';

const HOME = {
    HETU_DOMAIN: 'localhost',
    HETU_HOME_PORT: '8800',
    HETU_OWNER: 'me@hetu.home',
    HETU_OWNER_NAME: 'Ada',
  },
  BASE = 'http://localhost:8800';
const read = (f) => fs.readFileSync(new URL(`../${f}`, import.meta.url), 'utf8');
const folder = (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hetu-home-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
};

test('at home there’s no Google to set up, and the address is always this computer’s own', () => {
  assert.equal(problemWith(HOME), '');
  assert.equal(homeOf(HOME), BASE);
  assert.equal(homeOf({ HETU_DOMAIN: 'hetu.example.com' }), '');
  for (const more of [
    { HETU_DOMAIN: 'hetu.example.com' },
    { HETU_DOMAIN: '0.0.0.0' },
    { HETU_HOME_PORT: '80' },
    { HETU_HOME_PORT: '99999' },
    { HETU_HOME_PORT: '8800@evil.example' },
  ])
    assert.match(problemWith({ ...HOME, ...more }), /At home/, JSON.stringify(more));
  assert.match(problemWith({ ...HOME, HETU_HOME_PORT: '' }), /HETU_DOMAIN/, 'localhost is only for a Hetu at home');
  const e = envFor({ ...HOME, GOOGLE_CLIENT_ID: 'real' }, newSecrets(), '/data');
  assert.equal(e.auth.BASE_URL, BASE);
  assert.equal(e.auth.GOOGLE_AUTH_URL, `${BASE}/door/in`);
  assert.equal(e.auth.GOOGLE_CLIENT_ID, 'hetu-door');
  assert.match(e.auth.GOOGLE_CLIENT_SECRET, /^[0-9a-f]{64}$/);
  assert.equal(e.auth.APP_HETU_RESOURCES, `${BASE}/mcp`);
  assert.equal(e.graph.PUBLIC_HOSTS, 'localhost:8800');
  const online = envFor(
    { ...HOME, HETU_HOME_PORT: '', HETU_DOMAIN: 'hetu.example.com', GOOGLE_CLIENT_SECRET: 'theirs' },
    newSecrets(),
    '/data',
  );
  assert.ok(!('GOOGLE_AUTH_URL' in online.auth) && online.auth.GOOGLE_CLIENT_SECRET === 'theirs');
});

test('only this computer reaches it, and other names that lead here are sent to its one address', () => {
  assert.deepEqual(
    [...read('selfhost/home.yaml').matchAll(/^\s+- "(.*:8080)"$/gm)].map((m) => m[1].replace(/:\?[^}]*/, '')),
    ['127.0.0.1:${HETU_HOME_PORT}:8080'],
  );
  const site = read('deploy/nginx-hetu.conf'),
    proxy = read('deploy/nginx-hetu-proxy.snippet.conf'),
    home = nginxFrom(site, proxy, 'localhost', BASE);
  assert.match(home.main, /listen 8080 default_server;[\s\S]+return 302 http:\/\/localhost:8800\/;/);
  assert.match(home.main, /location \/door\/ \{ limit_req [^}]+127\.0\.0\.1:8793;/);
  assert.ok(!/8793\/token|location[^{]*\/token/.test(home.main));
  assert.ok(!/real_ip/.test(home.main), 'nobody may say where a visitor is from');
  assert.match(
    nginxFrom(site, proxy, 'hetu.example.com').main,
    /set_real_ip_from 10\.0\.0\.0\/8;[\s\S]+real_ip_header/,
  );
  assert.match(home.proxy, /X-Forwarded-Proto http;/);
  assert.ok(!/8793|default_server/.test(nginxFrom(site, proxy, 'hetu.example.com').main), 'a server has no such door');
});

test('a code works once, for 15 minutes, and a new one ends the one before', (t) => {
  const file = path.join(folder(t), 'door/code'),
    first = newCode(file, 0),
    code = newCode(file, 0);
  assert.match(code, /^[a-z2-9]{24}$/);
  assert.ok(!fs.readFileSync(file, 'utf8').includes(code), 'only its hash is kept');
  assert.equal(fs.statSync(file).mode & 0o777, 0o600);
  assert.ok(!useCode(file, first, 1) && !useCode(file, '', 1) && !useCode(file, code, LASTS));
  assert.ok(useCode(file, ` ${code.slice(0, 5).toUpperCase()}-${code.slice(5)} `, 1), 'after wrong ones, and as typed');
  assert.ok(!useCode(file, code, 1));
});

test('the door says who it is only for a code, only to the sign-in, and only once', async (t) => {
  const file = path.join(folder(t), 'code'),
    door = makeDoor({ base: BASE, owner: 'me@hetu.home', id: 'hetu-door', secret: 's3', file });
  await new Promise((r) => door.listen(0, '127.0.0.1', r));
  t.after(() => door.close());
  const at = `http://127.0.0.1:${door.address().port}`,
    state = 'a'.repeat(32),
    back = `${BASE}/auth/google/callback`;
  const go = (o) =>
    fetch(`${at}/door/in?${new URLSearchParams({ client_id: 'hetu-door', redirect_uri: back, state, ...o })}`);
  assert.equal((await go({})).status, 200);
  for (const o of [{ redirect_uri: 'https://evil.example/' }, { client_id: 'x' }, { state: '"><script>' }])
    assert.equal((await go(o)).status, 400, JSON.stringify(o));
  const send = (code, origin = BASE) =>
    fetch(`${at}/door/in`, {
      method: 'POST',
      redirect: 'manual',
      headers: origin ? { origin } : {},
      body: new URLSearchParams({ state, code }),
    });
  const code = newCode(file);
  for (const from of ['http://localhost:3000', 'null', '']) assert.equal((await send(code, from)).status, 403, from);
  assert.equal((await send('wrong')).status, 400);
  const r = await send(code),
    to = new URL(r.headers.get('location'));
  assert.equal(r.status, 303);
  assert.equal(to.origin + to.pathname, back);
  assert.equal(to.searchParams.get('state'), state);
  assert.equal((await send(code)).status, 400);
  const trade = (o) =>
    fetch(`${at}/token`, {
      method: 'POST',
      body: new URLSearchParams({
        client_id: 'hetu-door',
        client_secret: 's3',
        redirect_uri: back,
        code: to.searchParams.get('code'),
        ...o,
      }),
    });
  assert.equal((await trade({ client_secret: 'no' })).status, 401);
  assert.equal((await trade({ code: 'no' })).status, 400);
  const { id_token } = await (await trade({})).json(),
    who = JSON.parse(Buffer.from(id_token.split('.')[1], 'base64url'));
  assert.equal(who.email, 'me@hetu.home');
  assert.equal(who.aud, 'hetu-door');
  assert.equal((await trade({})).status, 400);
});

test('the pages don’t speak of Google at home, and each of those texts is still in the code', () => {
  const files = ['auth/src', 'auth/desk/settings'].flatMap((d) =>
    fs
      .readdirSync(new URL(`../${d}`, import.meta.url), { recursive: true })
      .filter((f) => f.endsWith('.js'))
      .map((f) => read(`${d}/${f}`)),
  );
  for (const [from] of AT_HOME)
    assert.ok(
      files.some((x) => x.includes(from)),
      from,
    );
  assert.equal(theirs('Sign in with Google', 'Ada', 'localhost:8800', true), 'Sign in');
  assert.equal(theirs('Sign in with Google', 'Ada', 'hetu.example.com'), 'Sign in with Google');
});

test('an AI on this computer is told the address without https, and any other host still with it', () => {
  const on = (issuer, host) =>
    makeAuthVerifier({ issuer, jwksUrl: 'x', hosts: [host], allowed: [] }).resourceMeta(host).resource;
  assert.equal(on(BASE, 'localhost:8800'), `${BASE}/mcp`);
  assert.equal(on('https://hetu.example.com', 'hetu.example.com'), 'https://hetu.example.com/mcp');
  assert.equal(on('http://localhost.evil.example:80', 'a.example'), 'https://a.example/mcp');
});

test('home.sh is a script any shell reads, and says what’s missing', (t) => {
  const file = new URL('../selfhost/home.sh', import.meta.url).pathname;
  assert.equal(spawnSync('sh', ['-n', file]).status, 0);
  const bin = folder(t);
  fs.symlinkSync(spawnSync('sh', ['-c', 'command -v dirname']).stdout.toString().trim(), path.join(bin, 'dirname'));
  const run = spawnSync('/bin/sh', [file], { env: { PATH: bin }, encoding: 'utf8' });
  assert.equal(run.status, 1);
  assert.match(run.stderr, /Docker isn't here/);
});
