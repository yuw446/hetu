import { test } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import zlib from 'node:zlib';
import { DatabaseSync } from 'node:sqlite';
import { makeBring, kindOf, hostsIn, waysIn, unfenced } from '../../src/custom/bring.js';
import { nameOf } from '../../src/custom/names.js';
import { lookOf } from '../../src/custom/look.js';
import { makeMade } from '../../src/custom/made.js';
import { makeDesk } from '../../src/boards/desk.js';
import { bootAuth } from '../helpers.js';

const E = 'fran@example.com',
  REACT = `import React, { useState } from "react"; import { Card } from '@/components/ui/card';\nexport default function MyTimer() { return <Card>hi</Card>; }`;
const web = (files) => {
  const asked = [];
  return {
    asked,
    fetchImpl: async (u) => {
      asked.push(String(u));
      const f = files[String(u)];
      return f === undefined
        ? new Response('', { status: 404 })
        : f.to
          ? new Response(null, { status: 302, headers: { location: f.to } })
          : new Response(f);
    },
  };
};
const boot = (files = {}) => {
  const db = new DatabaseSync(':memory:'),
    w = web(files);
  return {
    ...w,
    bring: makeBring({ db, fetchImpl: w.fetchImpl }),
    made: makeMade({ db, desk: makeDesk({ db }), fetchImpl: w.fetchImpl }),
  };
};

test('what the code is, and what its imports name', () => {
  assert.equal(kindOf(REACT), 'react');
  assert.equal(kindOf(`"use client";\nimport { x } from 'd3'\nexport default x`), 'react');
  assert.equal(kindOf('<!-- hi -->\n<!DOCTYPE html><html></html>'), 'page');
  assert.equal(kindOf('<p>import x from "y"</p>'), 'part');
  assert.equal(kindOf('just words'), 'part');
  assert.equal(unfenced('```jsx\nimport a\n```\n'), 'import a');
  for (const [at, name] of [
    ['react-dom/client', 'react-dom/client'],
    ['https://esm.sh/react-dom@18/client', 'react-dom/client'],
    ['https://unpkg.com/three@0.160.0/build/three.module.js', 'three'],
    ['three/addons/controls/OrbitControls.js', 'three/orbit'],
    ['@/components/ui/button', 'ui'],
    ['lodash-es', 'lodash'],
    ['@scope/x/y', '@scope/x/y'],
  ])
    assert.equal(nameOf(at), name, at);
  assert.deepEqual(hostsIn('await window.claude.complete("x"); fetch(`https://api.example.com/v1`)'), [
    'api.anthropic.com',
    'api.example.com',
  ]);
});

test('a React file’s page holds its libraries, and one Hetu doesn’t have is named', async () => {
  const { bring, asked } = boot();
  await bring.prepare(REACT);
  const page = await bring.reactPage(REACT);
  for (const lib of ['react', 'react-dom/client', 'ui', 'tailwind', 'run'])
    assert.ok(page.includes(`["${lib}"]=__lib`), lib);
  assert.ok(!page.includes('["recharts"]=__lib'));
  assert.equal(page.match(/<\/script>/g).length, 7, 'six libraries and the code: none ends its script early');
  await assert.rejects(
    bring.prepare('import a from "react"; import x from "left-pad"\nexport default x'),
    /left-pad.*doesn’t have/,
  );
  await assert.rejects(bring.prepare('import x from "constructor"\nexport default x'), /doesn’t have/);
  assert.deepEqual(asked, []);
  assert.ok((await bring.reactPage('export default () => "</script><b>"')).includes('\\u003c/script>\\u003cb>'));
});

test('what a page loads is fetched once from known places, checked, and written in', async () => {
  const lib = 'window.x="$& </script>"',
    sum = `sha384-${crypto.createHash('sha384').update(lib).digest('base64')}`;
  const { bring, asked } = boot({
    'https://cdn.jsdelivr.net/npm/x': { to: '/npm/x@1/x.js' },
    'https://cdn.jsdelivr.net/npm/x@1/x.js': lib,
    'https://unpkg.com/away': { to: 'https://evil.example/x' },
    'https://fonts.googleapis.com/css2?family=A&display=swap':
      '/* greek */\n@font-face{src:url(https://fonts.gstatic.com/g.woff2)}\n/* latin */\n@font-face{src:url(https://fonts.gstatic.com/l.woff2)}',
    'https://fonts.gstatic.com/l.woff2': 'font',
  });
  const page = `<!doctype html><html><head><script src="https://cdn.jsdelivr.net/npm/x" integrity="${sum}" crossorigin></script><link href="https://fonts.googleapis.com/css2?family=A&amp;display=swap" rel="stylesheet"></head><body><script>go()</script></body></html>`;
  await bring.prepare(page);
  await bring.prepare(page);
  assert.equal(asked.length, 4, 'the second time it has them');
  const out = await bring.whole(page);
  assert.ok(out.includes('<script>window.x="$& <\\/script>"'));
  assert.ok(out.includes('<script>go()</script>'));
  assert.ok(out.includes(`base64,${Buffer.from('font').toString('base64')}`));
  assert.doesNotMatch(out, /src=|gstatic|greek/);
  for (const [src, why] of [
    ['https://evil.example/x.js', /can use files from/],
    ['http://unpkg.com/x', /can use files from/],
    ['https://127.0.0.1/x', /can use files from/],
    ['https://unpkg.com/away', /can use files from/],
    ['https://unpkg.com/none', /answered 404/],
  ])
    await assert.rejects(bring.prepare(`<script src="${src}"></script>`), why, src);
  await assert.rejects(
    boot({ 'https://unpkg.com/x': 'changed' }).bring.prepare(
      `<script src="https://unpkg.com/x" integrity="${sum}"></script>`,
    ),
    /integrity/,
  );
  await assert.rejects(bring.prepare('<script type="module" src="https://unpkg.com/x"></script>'), /as a module/);
  assert.equal(
    await bring.whole('<p>plain</p><script>1</script>'),
    '<p>plain</p><script>1</script>',
    'a card of its own is left as it is',
  );
  const printer = `window.print=()=>"<link rel='stylesheet' href='a.css'>"`,
    other = boot({ 'https://unpkg.com/p': printer }).bring,
    prints = '<script src="https://unpkg.com/p"></script>';
  await other.prepare(prints);
  assert.ok((await other.whole(prints)).includes(printer), 'a library that writes a stylesheet tag stays as it is');
  const mod = await bring.whole(
    '<script type="importmap">{}</script><script type="module">import * as T from "https://esm.sh/three@0.150"; import "react"</script>',
  );
  assert.ok(
    mod.includes('["three"]=__lib') &&
      mod.includes('["react"]=__lib') &&
      mod.includes('__libs.run.script(') &&
      !mod.includes('importmap'),
  );
});

test('an artifact pasted on the desk is made, only from the desk itself', async (t) => {
  const w = await bootAuth(t, { env: { OWNER_EMAILS: E, SIGNIN_EMAILS: '*', APP_HETU_EMAILS: E } });
  await w.call('/login?rd=/');
  const cookie = [...w.jar].map(([k, v]) => `${k}=${v}`).join('; ');
  const send = (body, headers = { origin: w.base }) =>
    fetch(`${w.base}/desk/api/made/paste?name=`, { method: 'POST', headers: { cookie, ...headers }, body });
  assert.equal((await send(zlib.gzipSync(REACT), { origin: 'null' })).status, 403);
  const r = await (await send(zlib.gzipSync(`\`\`\`tsx\n${REACT}\n\`\`\``))).json();
  assert.equal(r.made.name, 'My Timer');
  assert.equal(w.made.get(E, r.made.id).code, REACT);
  assert.equal((await send('not gzip')).status, 400);
  assert.equal((await send(zlib.gzipSync('x'.repeat(5e6)))).status, 400, 'something that unpacks to far too much');
  const friend = await bootAuth(t, {
    dev: 'friend@example.com',
    env: { OWNER_EMAILS: E, SIGNIN_EMAILS: '*', APP_HETU_EMAILS: E },
  });
  await friend.call('/login?rd=/');
  const theirs = await fetch(`${friend.base}/desk/api/made/paste?name=`, {
    method: 'POST',
    headers: { cookie: [...friend.jar].map(([k, v]) => `${k}=${v}`).join('; '), origin: friend.base },
    body: zlib.gzipSync(REACT),
  });
  assert.equal(theirs.status, 404, 'for owners only');
  const page = await w.call(`/desk/made/${r.made.id}/1`);
  assert.equal(page.headers.get('content-encoding'), 'gzip');
  assert.match(await page.text(), /__libs\.run\.react\(/);
});

test('an agent’s code is got ready too, with the services it asks', async () => {
  const { made } = boot();
  const a = await made.use(E, 'artifact_make', {
    about: 'A card to test with',
    name: 'A',
    code: `${REACT}\n// https://api.openai.com/v1`,
    reasons: { 'api.openai.com': 'Writes the answer' },
    place: false,
  });
  assert.deepEqual(made.get(E, a.artifact).hosts, ['api.openai.com']);
  assert.equal(
    (
      await made.use(E, 'artifact_update', {
        artifact: a.artifact,
        from_version: made.get(E, a.artifact).version,
        code: '<script src="https://evil.example/x"></script>',
      })
    ).status,
    400,
  );
  assert.equal(made.get(E, a.artifact).version, 1);
});

test('code made to be slow to read is still read at once', async () => {
  const { bring } = boot();
  const many = {
    comments: '<!-- -->'.repeat(30_000) + 'x',
    scripts: '<html>' + '<script>'.repeat(30_000),
    links: '<html>' + '<link '.repeat(40_000),
    imports: 'import a\n'.repeat(28_000),
    lines: '\n'.repeat(250_000) + 'x\n'.repeat(3),
    buttons: '<p>' + '<button '.repeat(30_000),
    styles: '<p>' + '<style '.repeat(30_000),
  };
  for (const [name, code] of Object.entries(many)) {
    const from = performance.now();
    await bring.prepare(code).catch(() => {});
    lookOf(code);
    assert.ok(performance.now() - from < 3000, `${name} took ${Math.round(performance.now() - from)} ms`);
  }
  await assert.rejects(bring.prepare(many.scripts), /300 script and link tags/);
});

test('how a service takes its key comes from a comment in the code, and nothing odd does', () => {
  assert.deepEqual(waysIn('<!-- hetu-key: api.Weather.example query appid -->'), {
    'api.weather.example': { how: 'query', field: 'appid' },
  });
  assert.deepEqual(waysIn('// hetu-key: a.example.com bearer\n/* hetu-key: b.example.com header X-Api-Key */'), {
    'a.example.com': { how: 'bearer', field: '' },
    'b.example.com': { how: 'header', field: 'X-Api-Key' },
  });
  assert.deepEqual(
    waysIn('<!-- hetu-key: a.example.com bearer --> hetu-key: localhost query k; hetu-key: c.example.com query'),
    { 'a.example.com': { how: 'bearer', field: '' } },
  );
  assert.deepEqual(
    waysIn(`hetu-key: a.example.com query one\nhetu-key: a.example.com query two`),
    { 'a.example.com': { how: 'query', field: 'one' } },
    'the first counts',
  );
  assert.deepEqual(waysIn('hetu-key: __proto__ query x'), {});
});
