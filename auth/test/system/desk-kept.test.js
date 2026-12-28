// The desk's files as they're kept in memory and sent (src/system/desk-kept.js), and long answers sent compressed.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import { keepDesk } from '../../src/system/desk-kept.js';
import { jsonSmall } from '../../src/system/web.js';

const open = (small) => zlib.brotliDecompressSync(small).toString();

test('a file is compressed once, and a change gives the whole set another name', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'desk-'));
  try {
    fs.writeFileSync(path.join(dir, 'a.js'), 'one');
    fs.writeFileSync(path.join(dir, 'b.js'), 'two');
    const kept = keepDesk(dir, ['a.js', 'b.js']),
      before = kept.file('a.js');
    await kept.warm(['b.js']);
    assert.equal(await before.small(), await kept.file('a.js').small(), 'the same bytes, not made again');
    assert.equal(open(await before.small()), 'one');

    fs.writeFileSync(path.join(dir, 'a.js'), 'one more');
    await new Promise((go) => setTimeout(go, 600)); // it looks at the disk twice a second at most
    const after = kept.file('a.js');
    assert.notEqual(after.version, before.version);
    assert.equal(String(after.body), 'one more');
    assert.equal(open(await after.small()), 'one more');
    // What was asked for under the old name is still all of the old set: a browser keeps it under that name for good.
    assert.equal(String(before.body), 'one');
    assert.equal(open(await before.small()), 'one');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('a long answer is compressed for a browser that takes it, and says the same', async () => {
  const send = async (data, accept) => {
    const got = {};
    const res = { writeHead: (status, headers) => Object.assign(got, { status, headers }), end: (b) => (got.body = b) };
    await jsonSmall({ headers: { 'accept-encoding': accept } }, res, 200, data);
    return got;
  };
  const long = { boards: Array.from({ length: 500 }, (_, i) => ({ id: `b${i}`, name: 'A board' })) },
    small = await send(long, 'gzip, br');
  assert.equal(small.headers['Content-Encoding'], 'br');
  assert.equal(small.headers['Cache-Control'], 'no-store');
  assert.deepEqual(JSON.parse(open(small.body)), long);
  assert.ok(small.body.length < JSON.stringify(long).length / 5);
  for (const got of [await send(long, 'gzip'), await send({ ok: true }, 'br')])
    assert.equal(got.headers['Content-Encoding'], undefined);
});
