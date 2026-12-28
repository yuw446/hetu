// The page that offers the Mac app without an account (src/system/mac-page.js).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeMacPage, FILE, MAC } from '../../src/system/mac-page.js';
import { openPage } from '../../src/system/open.js';
import { sendUpdateFile } from '../../src/system/client-files.js';
import { bootAuth } from '../helpers.js';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Writable } from 'node:stream';

const page = (title, inner) => `<title>${title}</title>${inner}`,
  about = () => ({ text: 'hetu-client-update 1\nmac-arm64\n0.15.31\n2026-12-28\n7\nabc\n' });

test('the page offers the file, and says the version and which Macs', () => {
  const m = makeMacPage({ page, app: { about } });
  assert.ok(m.ready());
  const got = m.show();
  assert.ok(got.includes(`href="${FILE}"`));
  assert.match(got, /Version 0\.15\.31\./);
  assert.match(got, /Apple chip and macOS 13/);
  assert.doesNotMatch(got, /role="alert"/);
});
test('too often: the page again, with why, and never a bare answer for programs', () => {
  const asked = [],
    m = makeMacPage({
      page,
      app: { about, send: (...a) => (asked.push(a), { status: 429, error: 'Too often <today>.' }) },
    }),
    no = m.send('203.0.113.7', 'res');
  assert.deepEqual(asked, [['203.0.113.7', 'res', 'Hetu-Client.dmg']]);
  assert.equal(no.status, 429);
  assert.match(no.page, /role="alert">Too often &#60;today&#62;\./);
  assert.equal(makeMacPage({ page, app: { about, send: () => null } }).send('x', 'res'), null);
});
test('a browser saves the file under its name, and the app’s own update has none', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hetu-mac-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  fs.writeFileSync(path.join(dir, 'Hetu-Client.dmg'), 'the app');
  for (const [name, says] of [
    ['Hetu-Client.dmg', 'attachment; filename="Hetu-Client.dmg"'],
    ['', undefined],
  ]) {
    const res = new Writable({ write: (c, _, ok) => ok() });
    let heads;
    res.writeHead = (_, h) => (heads = h);
    await new Promise((ok) => sendUpdateFile(res, ok, dir, undefined, name));
    assert.equal(heads['Content-Disposition'], says);
  }
});
test('the open board links to it only while there’s an app for everyone', async (t) => {
  assert.ok(openPage('/x/', [], { mac: MAC }).includes(`href="${MAC}"`));
  assert.doesNotMatch(openPage('/x/', []), /hero-mac/);
  const a = await bootAuth(t, { env: { OWNER_EMAILS: 'fran@example.com' } }); // the files aren't in this repository
  assert.doesNotMatch(await (await a.call('/')).text(), /hero-mac/);
  for (const p of [MAC, FILE]) assert.equal((await a.call(p)).status, 404, p);
});
