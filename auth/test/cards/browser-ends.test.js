// Each way a sign-in ends closes the page it opened on the owner's computer, at once (src/cards/browsers.js, src/server.js).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { keyFromPem, makeAuth, newKeyPem, readPolicy } from '../../src/people/core.js';
import { POLICY_ENV } from '../helpers.js';

const E = 'fran@example.com';

test('a program whose pass ends is told', () => {
  let outs = 0;
  const db = new DatabaseSync(':memory:'),
    auth = makeAuth({
      db,
      secret: 's'.repeat(64),
      key: keyFromPem(newKeyPem()),
      baseUrl: 'http://127.0.0.1:1',
      google: { clientId: '' },
      policy: readPolicy({ ...POLICY_ENV, OWNER_EMAILS: E }),
      onOut: () => outs++,
    });
  const at = Date.now();
  for (const id of ['app-1', 'app-2', 'app-3'])
    db.prepare('INSERT INTO app_passes VALUES (?, ?, ?, ?, ?, ?, ?, ?)').run(id, E, id, 'macOS', '1', '', at, at);
  auth.rooms.end(E, 'app-1');
  assert.equal(outs, 1);
  auth.rooms.endAll(E, 'cut-off');
  assert.equal(outs, 3);
});

test('the server closes the pages then', () => {
  const read = (f) => fs.readFileSync(new URL(`../../src/${f}`, import.meta.url), 'utf8'),
    server = read('server.js');
  assert.match(server, /onBlocked: \(email\) => \{[^}]*signedOut\(\);\s*\}/);
  assert.match(read('routes/signing-in.js'), /auth\.signOut\([^\n]*\n\s*browsers\?\.look\(\);/);
  assert.match(server, /onOut: \(\) => signedOut\(\)/);
  assert.match(server, /signedOut = browsers\.look;/);
  assert.match(server, /begun = \[[^\]]*\bbrowsers\b/);
  assert.match(read('cards/browsers.js'), /allOver: shutAll,/);
});
