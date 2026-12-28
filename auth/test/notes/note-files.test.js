// Files in notes, from the desk's address through the sign-in server to the pieces service's own door and back.
import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { bootAuth, OPEN_ENV } from '../helpers.js';
import { noteFiles } from '../../src/cards/files.js';
import { openFiles, fileDoor, limitsFrom, PART } from '../../../pieces/src/files.js';

const signIn = async (call) => {
  await call('/login?rd=/');
};
const FRAN = 'fran@example.com',
  PNG = Buffer.concat([Buffer.from('\x89PNG\r\n\x1a\n', 'latin1'), Buffer.from('0123456789')]);
async function boot(t, { dev = FRAN } = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'note-files-')),
    db = new DatabaseSync(':memory:'),
    seen = [];
  db.exec('CREATE TABLE versions (content TEXT)');
  const files = openFiles({ db, dir, limits: { ...limitsFrom(), free: 1 } });
  const readJson = async (req) => {
    const c = [];
    for await (const x of req) c.push(x);
    return JSON.parse(Buffer.concat(c));
  };
  const json = (res, status, data) => {
    res.writeHead(status, { 'content-type': 'application/json' });
    res.end(JSON.stringify(data));
  };
  const pieces = http.createServer((req, res) => {
    seen.push(req);
    fileDoor(files, req.headers['x-pieces-email'], req, res, new URL(req.url, 'http://x').pathname, {
      readJson,
      json,
    }).catch(() => res.destroy());
  });
  await new Promise((r) => pieces.listen(0, '127.0.0.1', r));
  t.after(() => {
    pieces.closeAllConnections();
    pieces.close();
    rmSync(dir, { recursive: true, force: true });
  });
  const w = await bootAuth(t, {
    env: { ...OPEN_ENV, OWNER_EMAILS: FRAN },
    dev,
    pieces: { url: `http://127.0.0.1:${pieces.address().port}`, token: 't'.repeat(40) },
  });
  const own = { origin: w.base },
    put = (id, at, raw, headers = own) =>
      w.call(`/desk/api/files/uploads/${id}?at=${at}`, { method: 'PUT', raw, headers });
  const add = async (name, bytes) => {
    const u = await (
      await w.call('/desk/api/files', { method: 'POST', body: { name, size: bytes.length }, headers: own })
    ).json();
    let r;
    for (let at = 0; at < bytes.length; at += PART)
      r = await (await put(u.id, at, bytes.subarray(at, at + PART))).json();
    return r.file;
  };
  return { ...w, own, put, add, seen };
}
const guarded = (r, what) => {
  assert.equal(r.headers.get('content-security-policy'), "sandbox; default-src 'none'", what);
  assert.equal(r.headers.get('x-content-type-options'), 'nosniff', what);
  assert.equal(r.headers.get('cross-origin-resource-policy'), 'same-origin', what);
  return r;
};

test('files in notes: a picture goes in and comes back, whole and in part, guarded on every answer', async (t) => {
  const w = await boot(t);
  await signIn(w.call);
  const f = await w.add('河图 light.png', PNG);
  assert.equal(f.kind, 'image');
  assert.match(f.url, /^\/desk\/files\/[0-9a-f]{16}\/河图-light\.png$/);
  const r = guarded(await w.call(f.url));
  assert.equal(r.status, 200);
  assert.equal(r.headers.get('content-type'), 'image/png');
  assert.equal(r.headers.get('content-length'), String(PNG.length));
  assert.match(
    r.headers.get('content-disposition'),
    /^inline; filename="__ light\.png"; filename\*=UTF-8''%E6%B2%B3%E5%9B%BE%20light\.png$/,
  );
  assert.ok(Buffer.from(await r.arrayBuffer()).equals(PNG));
  const some = guarded(await w.call(f.url, { headers: { range: 'bytes=8-10' } }));
  assert.deepEqual(
    [some.status, some.headers.get('content-range'), await some.text()],
    [206, `bytes 8-10/${PNG.length}`, '012'],
  );
  assert.equal(guarded(await w.call(f.url, { headers: { range: 'bytes=900-' } })).status, 416);
  assert.equal(guarded(await w.call(f.url, { headers: { 'if-none-match': r.headers.get('etag') } })).status, 304);
  assert.equal(guarded(await w.call(`/desk/files/${'0'.repeat(16)}/x.png`)).status, 404);
});

test('files in notes: a page, a drawing with code in it or a PDF is only ever a download', async (t) => {
  const w = await boot(t);
  await signIn(w.call);
  for (const [name, text] of [
    ['a.html', '<!doctype html><script>alert(1)</script>'],
    ['a.png', '<svg xmlns="http://www.w3.org/2000/svg" onload="alert(1)"/>'],
    ['a.pdf', '%PDF-1.7'],
  ]) {
    const r = guarded(await w.call((await w.add(name, Buffer.from(text))).url), name);
    assert.equal(r.headers.get('content-type'), 'application/octet-stream', name);
    assert.match(r.headers.get('content-disposition'), /^attachment;/, name);
  }
});

test('files in notes: a big one in parts, with nothing changed', async (t) => {
  const w = await boot(t);
  await signIn(w.call);
  const big = Buffer.alloc(PART + 77);
  for (let i = 0; i < big.length; i += 997) big[i] = i % 251;
  const f = await w.add('big.bin', big);
  assert.ok(Buffer.from(await (await w.call(f.url)).arrayBuffer()).equals(big));
});

test('files in notes: only from the desk itself, only for an owner, and only what fits', async (t) => {
  const w = await boot(t);
  assert.equal(
    (await w.call('/desk/api/files', { method: 'POST', body: { name: 'a', size: 1 }, headers: w.own })).status,
    401,
  );
  assert.equal(guarded(await w.call(`/desk/files/${'0'.repeat(16)}/x.png`)).status, 401);
  await signIn(w.call);
  for (const headers of [{ origin: 'https://evil.example' }, {}]) {
    assert.equal(
      (await w.call('/desk/api/files', { method: 'POST', body: { name: 'a', size: 1 }, headers })).status,
      403,
    );
    assert.equal((await w.put('0'.repeat(32), 0, Buffer.from('x'), headers)).status, 403);
    assert.equal(
      (await w.call(`/desk/api/files/uploads/${'0'.repeat(32)}`, { method: 'DELETE', headers })).status,
      403,
    );
  }
  assert.equal(w.seen.length, 0, 'none of those reached the pieces service');
  assert.equal((await w.put('0'.repeat(32), 0, Buffer.alloc(PART + 1))).status, 413);
  assert.equal((await w.put('0'.repeat(32), '-1', Buffer.from('x'))).status, 400);
  assert.equal(
    (await w.call('/desk/api/files/uploads/..%2f..%2fnotes', { method: 'PUT', raw: 'x', headers: w.own })).status,
    404,
  );
  // A board file on its way in has an address beside these (boardfile.js), so it mustn't end up here.
  for (const [method, end] of [
    ['PUT', '?piece=0&of=1'],
    ['GET', ''],
    ['POST', '/install'],
  ]) {
    const r = await w.call(`/desk/api/files/${'a'.repeat(32)}${end}`, {
      method,
      ...(method === 'GET' ? {} : { raw: '{}' }),
      headers: w.own,
    });
    assert.match((await r.json()).error, /^Board files/, `${method} ${end}`);
  }
  const no = await w.call('/desk/api/files', {
    method: 'POST',
    body: { name: 'a', size: 201 * 1024 * 1024 },
    headers: w.own,
  });
  assert.equal(no.status, 413);
  assert.match((await no.json()).error, /up to 200 MB/);
  assert.match((await w.call('/')).headers.get('content-security-policy'), /media-src 'self' blob:/);

  const other = await boot(t, { dev: 'stranger@example.com' });
  await signIn(other.call);
  assert.equal(
    (await other.call('/desk/api/files', { method: 'POST', body: { name: 'a', size: 1 }, headers: other.own })).status,
    404,
  );
  assert.equal(guarded(await other.call(`/desk/files/${'0'.repeat(16)}/x.png`)).status, 404);
  assert.equal(other.seen.length, 0);
});

test('files in notes: a part that breaks off is sent again from where it was', async (t) => {
  const w = await boot(t);
  await signIn(w.call);
  const u = await (
    await w.call('/desk/api/files', { method: 'POST', body: { name: 'a.png', size: PNG.length }, headers: w.own })
  ).json();
  await new Promise((done) => {
    const req = http.request(`${w.base}/desk/api/files/uploads/${u.id}?at=0`, {
      method: 'PUT',
      headers: { ...w.own, cookie: [...w.jar].map(([k, v]) => `${k}=${v}`).join('; '), 'content-length': PNG.length },
    });
    req.on('error', () => {});
    req.on('close', done);
    req.write(PNG.subarray(0, 5));
    setTimeout(() => req.destroy(), 80);
  });
  await new Promise((r) => setTimeout(r, 80));
  assert.equal((await (await w.call(`/desk/api/files/uploads/${u.id}`)).json()).got, 0);
  assert.equal((await (await w.put(u.id, 0, PNG)).json()).file.kind, 'image');
  const gone = await (
    await w.call('/desk/api/files', { method: 'POST', body: { name: 'b', size: 5 }, headers: w.own })
  ).json();
  assert.equal((await w.call(`/desk/api/files/uploads/${gone.id}`, { method: 'DELETE', headers: w.own })).status, 200);
  assert.equal((await w.call(`/desk/api/files/uploads/${gone.id}`)).status, 404);
});

test('files in notes: a slow part gets there as long as it keeps moving; one that stops is let go', async (t) => {
  const pieces = http.createServer((req, res) => {
    let n = 0;
    req.on('data', (c) => {
      n += c.length;
    });
    req.on('error', () => {});
    req.on('end', () => res.end(JSON.stringify({ got: n })));
  });
  await new Promise((r) => pieces.listen(0, '127.0.0.1', r));
  const files = noteFiles({ url: `http://127.0.0.1:${pieces.address().port}`, token: 't' }, fetch, { slow: 250 });
  const door = http.createServer((req, res) => files.upload(req, res, FRAN, `/uploads/${'a'.repeat(32)}`, '0'));
  await new Promise((r) => door.listen(0, '127.0.0.1', r));
  t.after(() => {
    for (const s of [pieces, door]) {
      s.closeAllConnections();
      s.close();
    }
  });
  const send = (sent) =>
    new Promise((done, no) => {
      const req = http.request(
        { port: door.address().port, method: 'PUT', headers: { 'content-length': 10 } },
        (res) => {
          let b = '';
          res.on('data', (c) => {
            b += c;
          });
          res.on('end', () => {
            clearInterval(tick);
            done([res.statusCode, JSON.parse(b)]);
          });
        },
      );
      req.on('error', no);
      let n = 0;
      const tick = setInterval(() => {
        if (n < sent) req.write('x');
        if (++n === 10) req.end();
        if (n >= sent) clearInterval(tick);
      }, 70);
    });
  assert.deepEqual(await send(10), [200, { got: 10 }], '700 ms in all, with never 250 between');
  assert.equal((await send(3))[0], 502);
});
