// While a friend's words that reach a card are unread, it sends nothing out of Hetu either: not with a key, not to a site, and no light does anything new (routes/api/keys.js, outlets.js).
import test from 'node:test';
import assert from 'node:assert/strict';
import { makeKeysAndSites } from '../../src/routes/api/keys.js';
import { makeOutlets } from '../../src/routes/api/outlets.js';
import { NEXT } from '../../src/system/web.js';
import { FRAN, whole } from '../people/whole.js';
import { Readable } from 'node:stream';

/** Asks one of the routes as the desk does, with these words of a friend's unread at the card "waits". */
async function ask(make, path, body) {
  const did = [],
    act =
      (what) =>
      (_email, ...x) => (did.push([what, ...x]), { status: 200, ok: true });
  const route = make({
    auth: { isOwner: () => true, profiles: { makes: (e) => e } },
    keysFor: () => true,
    keys: { send: act('key') },
    sites: { send: act('site') },
    lamps: { act: act('lamp') },
    strip: { act: act('strip') },
    trail: { around: (_x, go) => go() },
    visitors: { stop: (_e, card) => (card === 'waits' ? 'A friend wrote in “Alicia”.' : '') },
  });
  const req = Object.assign(Readable.from([Buffer.from(JSON.stringify(body))]), {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
    }),
    out = {};
  const res = { writeHead: (s) => ((out.status = s), res), setHeader() {}, end: (x) => (out.body = JSON.parse(x)) };
  const r = await route(req, res, new URL(path, 'http://x'), path, FRAN);
  assert.notEqual(r, NEXT, path);
  return { ...out, did };
}

test('keys, sites and lights wait at that card, and at no other', async () => {
  for (const [make, path, body] of [
    [makeKeysAndSites, `/desk/api/keys/key-${'a'.repeat(12)}/send`, {}],
    [makeKeysAndSites, '/desk/api/sites/send', {}],
  ]) {
    const no = await ask(make, path, { ...body, card: 'waits' });
    assert.equal(no.status, 409, path);
    assert.match(no.body.error, /A friend wrote/);
    assert.deepEqual(no.did, []);
    assert.equal((await ask(make, path, { ...body, card: 'other' })).did.length, 1, path);
  }
  for (const kind of ['lights', 'strip'])
    for (const x of ['start', 'light', 'colours']) {
      const no = await ask(makeOutlets, `/desk/api/${kind}/waits`, { do: x });
      assert.deepEqual([no.status, no.did], [409, []]);
      assert.equal((await ask(makeOutlets, `/desk/api/${kind}/other`, { do: x })).did.length, 1);
    }
  // Turning a light off is never held back.
  assert.equal((await ask(makeOutlets, '/desk/api/strip/waits', { do: 'stop' })).did.length, 1);
});

test('without live shows Hetu saves notes as ever', async (t) => {
  const { createServer } = await import('node:http'),
    service = createServer((req, res) => {
      req.resume();
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ note: { by: 'visitor:0123456789ab' } }));
    });
  await new Promise((r) => service.listen(0, '127.0.0.1', r));
  t.after(() => (service.closeAllConnections(), service.close()));
  const { call } = await whole(t, { pieces: `http://127.0.0.1:${service.address().port}` });
  await call('/desk/api/state');
  const r = await call(`/desk/api/notes/${'a'.repeat(12)}`, { method: 'PUT', body: { title: 'x' } });
  assert.equal(r.status, 200);
  assert.equal((await r.json()).note.by, 'A visitor'); // an id that stands for nobody here
});
