import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { makeTravel } from '../../src/system/travel.js';
import { makeBrowsers } from '../../src/cards/browsers.js';
import { clientBrowser } from '../../src/cards/client-browser.js';
import { makeOwnBrowsers } from '../../src/cards/own-browsers.js';

const FRAN = 'fran@example.com',
  MAC = { id: 'pc-0a1b2c3d', name: 'Mac', email: FRAN, on: true },
  PC = { id: 'pc-ffffffff', name: 'PC', email: FRAN, on: true },
  soon = () => new Promise((r) => setTimeout(r, 5));

/** Two computers that answer what `says` gives, and the passkeys there are. */
function world({ says = () => ({ ok: true }), wait } = {}) {
  const db = new DatabaseSync(':memory:'),
    told = [],
    trail = [],
    keys = [{ id: 'face-id-key-one', ways: ['internal'], key: 'AAAA', alg: -7 }];
  db.exec(
    "CREATE TABLE desk_computers (id TEXT PRIMARY KEY); INSERT INTO desk_computers VALUES ('pc-0a1b2c3d'), ('pc-ffffffff')",
  );
  const all = [{ ...MAC }, { ...PC }];
  const travel = makeTravel({
    db,
    ...(wait ? { wait } : {}),
    clients: {
      hears: () => {},
      computers: (email) => all.filter((c) => c.email === email),
      tellOne(email, id, what) {
        const c = all.find((x) => x.id === id && x.on && x.email === email);
        if (!c) return false;
        told.push({ to: id, ...what.do });
        const r = says(id, what.do);
        if (r) queueMicrotask(() => travel.heard(c, { n: what.job, ...r }));
        return true;
      },
    },
    keysOf: () => ({ hostname: 'hetu.example', origin: 'https://hetu.example', passkeys: keys }),
    trail: { tell: (x) => trail.push(x.do) },
  });
  return { travel, all, told, trail, keys };
}
const proof = { id: 'face-id-key-one', client: 'a', data: 'b', sig: 'c' };

test('what is signed goes to the computers it’s for, and they decide', async () => {
  const w = world({
    says: (id) => (id === MAC.id ? { ok: true } : { ok: false, error: 'That computer doesn’t know this passkey.' }),
  });
  for (const c of w.all) w.travel.offered(c, { ready: true });
  const b = { do: 'on', said: 'text', proof, computers: [MAC.id, PC.id, 'pc-00000000'] };
  const r = await w.travel.signed(FRAN, b);
  assert.equal(r.status, 200);
  assert.deepEqual(r.not, [{ name: 'PC', error: 'That computer doesn’t know this passkey.' }]);
  assert.deepEqual(w.told[0], { to: MAC.id, do: 'on', said: 'text', proof });
  assert.equal(w.travel.until(FRAN, MAC.id), '', 'it’s on once the computer says so');
  w.travel.offered(w.all[0], { ready: true, until: '2027-01-04' });
  assert.equal(w.travel.until(FRAN, MAC.id), '2027-01-04');
  assert.equal((await w.travel.signed('someone@example.com', b)).status, 409, 'only its owner’s computers');
  assert.equal((await w.travel.signed(FRAN, { ...b, proof: { ...proof, id: 'another-passkey' } })).status, 400);
  assert.equal((await w.travel.signed(FRAN, { ...b, do: 'off' })).status, 400);
  assert.equal((await w.travel.signed(FRAN, { ...b, proof: null })).status, 400);
  assert.equal((await w.travel.signed(FRAN, { ...b, computers: [PC.id] })).status, 409);
});

test('a passkey’s public key goes along only when a computer is got ready, to that one', async () => {
  const w = world();
  for (const c of w.all) w.travel.offered(c, { waits: true });
  assert.equal((await w.travel.signed(FRAN, { do: 'key', said: 'x', proof, computers: [MAC.id, PC.id] })).status, 409);
  await w.travel.signed(FRAN, { do: 'key', said: 'x', proof, computers: [MAC.id] });
  assert.deepEqual(w.told, [{ to: MAC.id, do: 'key', said: 'x', proof, key: 'AAAA' }]);
});

test('off reaches a computer that wasn’t there when it comes back', async () => {
  const w = world();
  for (const c of w.all) w.travel.offered(c, { ready: true, until: '2027-01-04' });
  w.all[1].on = false;
  assert.equal(w.travel.allOver(FRAN), 2);
  const of = (id) => w.travel.state(FRAN).computers.find((c) => c.id === id);
  assert.ok(of(PC.id).leaving && !of(PC.id).until);
  assert.deepEqual(
    w.told.map((x) => [x.to, x.do]),
    [[MAC.id, 'off']],
  );
  w.travel.offered(w.all[0], { ready: true });
  assert.ok(!of(MAC.id).leaving);
  w.all[1].on = true;
  w.travel.offered(w.all[1], { ready: true, until: '2027-01-04' });
  assert.deepEqual(w.told.at(-1), { to: PC.id, do: 'off' });
  assert.equal(w.travel.until(FRAN, PC.id), '', 'and no card counts on it meanwhile');
  w.travel.offered(w.all[1], { ready: true });
  assert.ok(!of(PC.id).leaving);
});

test('a computer hears which passkeys there are, and an older one hears nothing', () => {
  const w = world();
  assert.deepEqual(w.travel.offered(MAC, { ready: true }), { passkeys: ['face-id-key-one'] });
  w.keys.length = 0;
  assert.deepEqual(w.travel.offered(MAC, { ready: true }), { passkeys: [] });
  assert.deepEqual(w.travel.offered(PC, undefined), {});
  assert.deepEqual(
    w.travel.state(FRAN).computers.map((c) => c.id),
    [MAC.id],
  );
});

test('one computer can’t answer for another, and one that doesn’t answer is no', async () => {
  const w = world({ says: () => null, wait: 30 });
  w.travel.offered(w.all[0], { ready: true });
  const r = w.travel.signed(FRAN, { do: 'on', said: 'x', proof, computers: [MAC.id] });
  w.travel.heard(PC, { n: 'guess', ok: true });
  assert.equal((await r).status, 409);
});

test('a page opened while traveling stays with the device that opened it, and no AI reads it', async () => {
  const asked = [],
    line = { do: () => true, close: () => {} },
    clients = {
      list: () => [{ id: `${MAC.id}/browser`, on: true, reads: true }],
      computers: () => [MAC],
      live: async (email, id, request, on) => (asked.push(request), Object.assign(line, { on })),
    },
    b = makeBrowsers({ provider: clientBrowser({ clients, travel: { until: () => '2027-01-04' } }) }),
    travel = { said: 'text', sig: 'sig', more: 'left out' };
  await b.act(FRAN, 'web', { do: 'open', url: 'https://a.example/', by: 'ipad', travel });
  await soon();
  assert.deepEqual(asked, [{ travel: { said: 'text', sig: 'sig' } }]);
  assert.match((await b.act(FRAN, 'web', { do: 'let', on: true, host: 'a.example', by: 'ipad' })).error, /travel mode/);
  assert.equal(b.open(), 1);
  await b.act(FRAN, 'web', { do: 'take', by: 'thief' }); // with a copied sign-in
  assert.equal(b.open(), 0);
  // Without a signature it's as ever: someone at the computer says yes, and another device may take it.
  await b.act(FRAN, 'web', { do: 'open', url: 'https://a.example/', by: 'desk' });
  await soon();
  assert.deepEqual(asked[1], {});
  await b.act(FRAN, 'web', { do: 'take', by: 'ipad' });
  assert.equal(b.open(), 1);
  b.close();
});

test('Stop everything ends travel mode with the pages, and without passkeys there is none', (t) => {
  const told = [],
    mac = { ...MAC, able: {} },
    db = new DatabaseSync(':memory:');
  db.exec("CREATE TABLE desk_computers (id TEXT PRIMARY KEY); INSERT INTO desk_computers VALUES ('pc-0a1b2c3d')");
  const parts = {
    db,
    clients: { hears: () => {}, computers: () => [mac], tellOne: (e, id, what) => !!told.push(what.do.do) },
    live: { poke: () => {} },
    desk: { mark: () => {} },
    trail: { tell: () => {} },
    by: () => null,
  };
  const forTravel = () => ({ hostname: 'hetu.example', origin: 'https://hetu.example', passkeys: [] }),
    own = makeOwnBrowsers({ ...parts, auth: { check: { forTravel } } });
  t.after(own.close);
  own.travel.offered(mac, { ready: true, until: '2099-01-04' });
  own.allOver(FRAN);
  assert.deepEqual(told, ['off']);
  assert.equal(own.travel.until(FRAN, MAC.id), '');
  const none = makeOwnBrowsers({ ...parts, auth: {} });
  t.after(none.close);
  assert.equal(none.travel, null);
  none.allOver(FRAN);
});
