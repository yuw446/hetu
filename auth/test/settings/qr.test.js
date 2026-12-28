// The QR code of an invite (desk/settings/qr.js). That cameras read it was tried with a decoder; here it's held to what doesn't change.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { qrOf, qrPicture } from '../../desk/settings/qr.js';

test('a known address gives the drawing that a decoder read', () => {
  const m = qrOf('https://hetu.home.test/join#ABCD-EFGH-JKMN');
  assert.equal(m.length, 29);
  assert.ok(m.every((row) => row.length === 29 && row.every((x) => x === 0 || x === 1)));
  assert.equal(crypto.createHash('sha256').update(m.flat().join('')).digest('hex').slice(0, 16), '53dba6a3c426ea2c');
});
test('sizes 1 to 6, and no more', () => {
  assert.equal(qrOf('x').length, 21);
  assert.equal(qrOf('x'.repeat(106)).length, 41);
  assert.throws(() => qrOf('x'.repeat(107)));
});
test('the picture has its white edge', () => {
  assert.match(qrPicture('x', 'QR code'), /viewBox="0 0 29 29"/);
});
