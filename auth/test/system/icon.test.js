import { test } from 'node:test';
import assert from 'node:assert/strict';
import { bootAuth, OPEN_ENV } from '../helpers.js';

const LINK = '<link rel="apple-touch-icon" href="/apple-touch-icon.png">';

test('the icons open without signing in, as an iPhone asks for them', async (t) => {
  const w = await bootAuth(t);
  for (const p of ['/apple-touch-icon.png', '/apple-touch-icon-precomposed.png']) {
    const r = await fetch(w.base + p);
    assert.equal(r.status, 200, p);
    assert.equal(r.headers.get('content-type'), 'image/png');
    const png = Buffer.from(await r.arrayBuffer());
    assert.equal(png.toString('latin1', 1, 4), 'PNG');
    assert.deepEqual([png.readUInt32BE(16), png.readUInt32BE(20)], [180, 180]);
  }
  const svg = await fetch(`${w.base}/icon.svg`);
  assert.equal(svg.headers.get('content-type'), 'image/svg+xml');
  assert.match(await svg.text(), /^<svg /);
  assert.equal((await fetch(`${w.base}/icon.svg`, { method: 'POST' })).status, 404);
});

test('the sign-in page and the desk both name the icon, and their policies let it in', async (t) => {
  const w = await bootAuth(t, { env: OPEN_ENV });
  for (const signedIn of [false, true]) {
    if (signedIn) await w.call('/login?rd=/');
    const r = await w.call('/'),
      page = await r.text();
    assert.equal(page.includes('id="loading"'), signedIn);
    assert.ok(page.includes(LINK));
    assert.match(r.headers.get('content-security-policy'), /img-src 'self'/);
  }
});
