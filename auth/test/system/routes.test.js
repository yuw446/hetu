// The addresses the sign-in server answers, in src/routes/: each file answers its own and passes the others on, and what nobody answers is said to be missing.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { bootAuth, OPEN_ENV } from '../helpers.js';

const ROUTES = new URL('../../src/routes/', import.meta.url);

test('an address that nobody answers is missing, wherever it starts', async (t) => {
  const w = await bootAuth(t, OPEN_ENV);
  await w.call('/login?rd=/');
  for (const p of [
    '/nothing',
    '/desk/nothing',
    '/desk/api/nothing',
    '/desk/api/boards/a/nothing',
    '/desk/api/made/x/nothing',
  ])
    for (const method of ['GET', 'POST', 'PUT', 'DELETE']) {
      const r = await w.call(p, { method, headers: { origin: w.base }, signal: AbortSignal.timeout(4000) });
      assert.ok([401, 403, 404, 405].includes(r.status), `${method} ${p}: ${r.status}`);
    }
});
test('every file of addresses is asked, once', () => {
  const read = (f) => fs.readFileSync(new URL(f, ROUTES), 'utf8'),
    asks = [fs.readFileSync(new URL('../server.js', ROUTES), 'utf8'), read('api.js')].join('\n');
  for (const f of fs.readdirSync(ROUTES, { recursive: true }).filter((f) => f.endsWith('.js'))) {
    const make = /^export function (make\w+)\(hetu\)/m.exec(read(f))[1];
    assert.equal(asks.match(new RegExp(`\\b${make}\\b(?!\\()`, 'g'))?.length, 2, `${f}: imported, and in the list`);
  }
});
