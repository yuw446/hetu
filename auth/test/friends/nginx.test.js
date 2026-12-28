// The address friends open (deploy/nginx-friends.conf) passes on just what the page needs, with no cookie but its own, and Hetu's address answers nothing of it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const REPO = path.join(import.meta.dirname, '../../..'),
  read = (name) => fs.readFileSync(path.join(REPO, name), 'utf8'),
  OURS = read('deploy/nginx-friends.conf'),
  HETU = read('deploy/nginx-hetu.conf'),
  plain = OURS.replace(/^\s*#.*$/gm, '');

test('only the page’s own addresses are passed on, each to its own place', () => {
  const passed = [...plain.matchAll(/proxy_pass (\S+);/g)].map((m) => m[1]);
  assert.ok(passed.length && passed.every((x) => x.startsWith('http://127.0.0.1:8794/friends/')), passed.join());
  const gates = [...plain.matchAll(/location ~ "(.+)" \{/g)].map((m) => new RegExp(m[1].replaceAll('/', '\\/')));
  const goes = (p) => gates.some((g) => g.test(p));
  for (const p of [
    '/',
    '/enter.js',
    '/follow.js',
    '/page.css',
    '/board.js',
    '/me',
    '/knock',
    '/enter',
    '/point',
    '/wish',
    '/card/c12',
    '/with',
    '/room',
    '/desk/v/0123456789ab/desk.js',
    '/desk/v/0123456789ab/friends/visiting.js',
    '/desk/writer/4/engine.js',
  ])
    assert.ok(goes(p), p);
  for (const p of [
    '/desk/api/state',
    '/login',
    '/admin/desk',
    '/card/../../desk',
    '/card/c1/x',
    '/me/',
    '/enterXjs',
    '/desk/v/0123456789ab/../../api/state',
    '/desk/v/0123456789ab/a/b/c.js',
    '/desk/writer/5/engine.js',
    '/with/x',
  ])
    assert.ok(!goes(p), p);
  const hand = plain.split('location = /hand {')[1].split('proxy_pass')[0];
  assert.match(hand, /limit_req zone=hetufriendshand/);
  assert.match(hand, /limit_except POST \{ deny all; \}/);
  assert.match(plain, /location \/ \{ return 404; \}/);
});

test('only what a friend writes and does may be long, and only as a POST', () => {
  assert.deepEqual(plain.match(/client_max_body_size \S+;/g), [
    'client_max_body_size 1k;',
    'client_max_body_size 64k;',
    'client_max_body_size 64k;',
  ]);
  const step = plain.split('location = /do {')[1].split('\n    }')[0];
  assert.match(step, /limit_except POST \{ deny all; \}/);
  assert.match(step, /proxy_pass http:\/\/127\.0\.0\.1:8794\/friends\/do;/);
  const write = plain.split('location = /write {')[1].split('\n    }')[0];
  assert.match(write, /client_max_body_size 64k;/);
  assert.match(write, /limit_except POST \{ deny all; \}/);
  assert.match(write, /limit_req zone=hetufriends /);
  assert.match(write, /proxy_pass http:\/\/127\.0\.0\.1:8794\/friends\/write;/);
});

test('no cookie but the one of what’s shown reaches Hetu, and nobody is written down', () => {
  assert.deepEqual(plain.match(/proxy_set_header Cookie .*/g), [
    'proxy_set_header Cookie "hetu_show=$cookie_hetu_show";',
  ]);
  assert.match(plain, /proxy_set_header Authorization "";/);
  // One proxy_set_header in a location would drop all of these there.
  assert.ok(!/^ {8}proxy_set_header/m.test(plain));
  assert.ok(!/add_header|proxy_hide_header/.test(plain));
  assert.equal(plain.match(/access_log off;/g).length, 2);
});

test('Hetu’s own address answers nothing of it, and the updates of its owner’s page fit and aren’t logged', () => {
  assert.match(HETU, /location = \/friends \{ return 404; \}/);
  assert.match(HETU, /location \^~ \/friends\/ \{ return 404; \}/);
  const live = HETU.split('location = /desk/api/friends/live {')[1].split('}')[0];
  assert.match(live, /client_max_body_size 256k;/);
  assert.match(live, /access_log off;/);
  assert.match(read('auth/src/routes/api/friends.js'), /MOST = 256 \* 1024/);
});
