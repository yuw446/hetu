// A file for an agent (src/agents/given-files.js): one yes for each AI, and an address that works once.
import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import net from 'node:net';
import { execFile } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { commands, filesIn, GIVEN, makeGivenFiles } from '../../src/agents/given-files.js';
import { E, F, PHOTO, sha, soon, world } from './files-world.js';

test('an AI gets files only after one yes for it, which can be taken back', async (t) => {
  const w = await world(t, { yes: false }),
    r = await w.get({ card: 'pdf' });
  assert.deepEqual([r.status, r.waiting, r.address], [200, true, undefined]);
  const [q] = w.asks.list(E);
  assert.match(q.asks, /fetch files/);
  assert.equal(w.asks.fresh(E, q.id), true, 'it wants a fresh check');
  assert.equal(w.asks.answer(E, { id: q.id, yes: true }).status, 403);
  assert.equal((await w.get({ card: 'pdf' })).waiting, true);
  assert.equal(w.asks.list(E).length, 1, 'asked once');
  assert.equal(w.allow().status, 200);
  const got = await w.get({ card: 'pdf' });
  assert.ok(got.address, got.message);
  assert.equal(w.asks.list(E).length, 0, 'and not again for each file');
  // Without a connection of its own there's nobody to say yes to.
  assert.match((await w.get({ card: 'pdf' }, 'token')).message, /connected to Hetu by itself/);
  w.fetchers.takeBack(E, w.conn);
  assert.equal((await fetch(got.address)).status, 404, 'an address from before ends too');
  assert.equal((await w.get({ card: 'pdf' })).waiting, true);
  w.asks.answer(E, { id: w.asks.list(E)[0].id, yes: false });
  assert.match((await w.get({ card: 'pdf' })).message, /said no/);
});

test('an address gives the file once, as a download, and the log says so without the address or a name', async (t) => {
  const w = await world(t),
    r = await w.get({ card: 'pdf' });
  assert.match(r.address, new RegExp(`^${w.base}${GIVEN}[0-9a-f]{48}$`));
  assert.deepEqual([r.name, r.bytes, r.sha256], ['Plan "a" $(touch bad).pdf', 15, sha(w.files[1].b)]);
  for (const method of ['HEAD', 'POST', 'PUT']) assert.equal((await fetch(r.address, { method })).status, 405);
  const got = await fetch(r.address);
  assert.equal(got.status, 200);
  assert.match(got.headers.get('content-disposition'), /^attachment; filename="file-[0-9a-f]{6}\.pdf"$/);
  assert.equal(got.headers.get('content-type'), 'application/octet-stream');
  assert.equal(got.headers.get('x-content-type-options'), 'nosniff');
  assert.match(got.headers.get('content-security-policy'), /sandbox/);
  assert.equal(got.headers.get('cache-control'), 'no-store');
  assert.ok(Buffer.from(await got.arrayBuffer()).equals(w.files[1].b));
  await soon('it ends', async () => (await fetch(r.address)).status === 404);
  for (const bad of ['', '0'.repeat(48), `${'0'.repeat(48)}/x`])
    assert.equal((await fetch(`${w.base}${GIVEN}${bad}`)).status, 404);
  assert.deepEqual(
    w.log.filter((x) => /^file-/.test(x.do)).map((x) => [x.do, x.card, x.size]),
    [
      ['file-address', 'pdf', 15],
      ['file-fetched', 'pdf', 15],
    ],
  );
  const said = JSON.stringify(w.log);
  assert.equal(said.includes(r.address.slice(-48)) || said.includes('touch'), false);
});

/** Fetches as nginx does for someone: it closes the connection once it has the last byte. → { status, body } */
const asNginx = (address) =>
  new Promise((done, fail) => {
    const { hostname, port, pathname } = new URL(address),
      parts = [],
      s = net.connect(port, hostname, () =>
        s.write(`GET ${pathname} HTTP/1.1\r\nHost: ${hostname}\r\nConnection: close\r\n\r\n`),
      );
    const end = () => {
      const all = Buffer.concat(parts),
        at = all.indexOf('\r\n\r\n');
      s.destroy();
      done({ status: Number(all.toString('latin1', 9, 12)), body: all.subarray(at + 4) });
    };
    s.on('error', fail);
    s.on('end', end);
    s.on('data', (c) => {
      parts.push(c);
      const all = Buffer.concat(parts),
        at = all.indexOf('\r\n\r\n'),
        size = /content-length: (\d+)/i.exec(all.toString('latin1', 0, Math.max(0, at)))?.[1];
      if (at > 0 && size && all.length >= at + 4 + Number(size)) end();
    });
  });

test('a download through nginx ends the address too', async (t) => {
  const w = await world(t);
  w.files[3].b = Buffer.concat([PHOTO.subarray(0, -5), Buffer.alloc(1024 * 1024, 7), PHOTO.subarray(-2)]);
  for (const [card, n] of [
    ['photo', 0],
    ['pdf', 1],
    ['large', 4],
  ]) {
    const r = await w.get({ card }),
      got = await asNginx(r.address);
    assert.equal(got.status, 200);
    if (n) assert.ok(got.body.equals(w.files[n].b));
    else assert.equal(sha(got.body), r.sha256);
    await new Promise((go) => setTimeout(go, 100));
    assert.equal((await asNginx(r.address)).status, 404, `${card}: a second time`);
    assert.equal(w.log.filter((x) => x.do === 'file-fetched' && x.card === card).length, 1);
  }
});

test('a text comes as text, and a picture without where it was taken', async (t) => {
  const w = await world(t);
  const text = await w.get({ card: 'words' });
  assert.deepEqual([text.text, text.address], ['a,b\n1,2\n', undefined]);
  const r = await w.get({ card: 'photo' }),
    b = Buffer.from(await (await fetch(r.address)).arrayBuffer());
  assert.equal(PHOTO.includes('GPS'), true);
  assert.equal(b.includes('GPS'), false);
  assert.deepEqual([b.length, sha(b)], [r.bytes, r.sha256]);
  w.files[2].b = Buffer.from('x'.repeat(30_000));
  const long = await w.get({ card: 'words' });
  assert.deepEqual([long.text.length, !!long.address], [20_000, true]);
});

test('a note with several files lists them, and what holds none says so', async (t) => {
  const w = await world(t),
    r = await w.get({ note: 'several' });
  assert.deepEqual(r.files, [
    { file: 1, name: 'plan.pdf' },
    { file: 2, name: 'scene.blend' },
  ]);
  const two = await w.get({ note: 'several', file: 2 });
  assert.match(two.saved_as, /\.blend$/);
  assert.match(two.about_file, /disable-autoexec/);
  assert.match((await w.get({ note: 'several', file: 3 })).message, /only 2/);
  assert.match((await w.get({ note: 'plain' })).message, /no file/);
  assert.match((await w.get({ card: 'dial' })).message, /holds no files/);
  for (const bad of [{}, { card: 'pdf', note: 'plan' }, { card: ['pdf'] }, { note: 'plan', file: 0 }, { note: '../x' }])
    assert.equal((await w.get(bad)).status, 400, JSON.stringify(bad));
  assert.deepEqual(filesIn('[x](https://example.com/a.pdf)'), []);
});

test('a private card gives none, and one that’s marked later stops an address, also while the file runs', async (t) => {
  const w = await world(t),
    before = await w.get({ note: 'copy' });
  assert.ok(before.address);
  w.desk.locks.set(E, ['mine'], 'private'); // its note names the same file
  assert.equal((await fetch(before.address)).status, 404);
  for (const args of [{ card: 'mine' }, { note: 'secret' }, { note: 'copy' }])
    assert.match((await w.get(args)).message, /private/, JSON.stringify(args));
  const r = await w.get({ card: 'large' });
  w.slow.on = true;
  const run = await fetch(r.address);
  assert.equal(run.status, 200);
  w.desk.locks.set(E, ['large'], 'private');
  await assert.rejects(run.arrayBuffer());
  await soon('it’s in the log', () => w.log.some((x) => x.do === 'file-not-fetched'));
});

test('a pause stops a file that runs, and a third start is the last', async (t) => {
  const w = await world(t),
    r = await w.get({ card: 'large' });
  w.slow.on = true;
  for (let i = 0; i < 2; i++) {
    const stop = new AbortController(),
      run = await fetch(r.address, { signal: stop.signal });
    assert.equal(run.status, 200);
    stop.abort();
    await run.arrayBuffer().catch(() => {});
  }
  const last = await fetch(r.address);
  assert.equal(last.status, 200);
  assert.equal((await fetch(r.address)).status, 404);
  const again = await w.get({ card: 'large' }),
    run = await fetch(again.address);
  assert.equal(w.rules.set(E, w.conn, { paused: true }).status ?? 200, 200);
  await assert.rejects(run.arrayBuffer());
  await last.body.cancel().catch(() => {});
});

test('a file that isn’t the one it was isn’t given', async (t) => {
  const w = await world(t),
    r = await w.get({ card: 'pdf' });
  w.files[1].b = Buffer.from('%PDF-1.7 a PLAN');
  assert.equal((await fetch(r.address)).status, 404);
  const gone = await w.get({ card: 'pdf' });
  w.notes.plan = 'It was taken out';
  assert.equal((await fetch(gone.address)).status, 404);
});

test('an address ends after 15 minutes, with a locked board, and for a file from a card’s chat', async (t) => {
  const w = await world(t),
    clock = { t: Date.now() },
    chat = { on: false },
    talkFiles = {
      can: () => true,
      turn: async () => true,
      inChat: () => chat.on,
      async from(email, p) {
        const [kind, id] = p.split('/');
        return kind === 'notes'
          ? Response.json({ note: { body: w.notes[id] ?? '' } })
          : Response.json({ hash: sha(w.files[1].b), size: 15, headers: {} });
      },
    },
    given = makeGivenFiles({
      ...{ desk: w.desk, made: w.made, talkFiles, fetchers: w.fetchers, base: 'http://hetu' },
      pieces: { url: 'http://pieces', token: 't' },
      now: () => clock.t,
      fetchImpl: async () =>
        new Response(w.files[1].b, {
          headers: { etag: `"${sha(w.files[1].b).slice(0, 32)}"`, 'content-length': '15' },
        }),
    }),
    site = http.createServer((req, res) => given.give(req, res, req.url.slice(1)));
  await new Promise((r) => site.listen(0, '127.0.0.1', r));
  t.after(() => site.close());
  const ask = () => given.tool(E, { card: 'pdf' }, w.conn),
    go = async (r) => {
      const got = await fetch(`http://127.0.0.1:${site.address().port}/${r.address.split('/').pop()}`);
      await got.arrayBuffer();
      return got.status;
    };
  assert.equal(await go(await ask()), 200);
  const late = await ask();
  clock.t += 15 * 60_000;
  assert.equal(await go(late), 404);
  const said = await ask();
  chat.on = true;
  assert.equal(await go(said), 404);
  assert.match((await ask()).message, /card_chat/);
  chat.on = false;
  const held = await ask(),
    open = w.desk.isLocked;
  w.desk.isLocked = () => true;
  assert.equal(await go(held), 404);
  assert.equal((await ask()).status, 400);
  w.desk.isLocked = open;
  // 15 minutes on, the ones nobody fetched are gone, so ten more fit.
  assert.equal(await go(await ask()), 200);
});

test('there’s an end to how much agents get', async (t) => {
  const w = await world(t);
  for (let i = 0; i < 10; i++) assert.ok((await w.get({ card: 'pdf' })).address);
  assert.match((await w.get({ card: 'pdf' })).message, /10 addresses/);
  for (let i = 0; i < 40; i++) assert.ok((await w.get({ card: 'words' })).text);
  assert.match((await w.get({ card: 'words' })).message, /24 hours/);
});

test('the command saves the file and looks at its sum, and holds nobody’s words', async (t) => {
  const w = await world(t),
    dir = mkdtempSync(path.join(tmpdir(), 'given-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const sh = (line) =>
    new Promise((done) =>
      execFile('sh', ['-c', line], { cwd: dir, env: { PATH: process.env.PATH, no_proxy: '*' } }, (e, o, err) =>
        done(`${o}${err}`),
      ),
    );
  const r = await w.get({ card: 'pdf' });
  assert.match(await sh(r.command.sh), /is right/);
  assert.deepEqual(readdirSync(dir), [r.saved_as]);
  assert.ok(readFileSync(path.join(dir, r.saved_as)).equals(w.files[1].b));
  for (const line of Object.values(r.command)) assert.equal(/touch|Plan/.test(line), false);
  const two = await w.get({ card: 'pdf' }),
    wrong = commands(two.address, 'file-000000.pdf', '0'.repeat(64));
  assert.match(await sh(wrong.sh), /came out wrong/);
  assert.equal(existsSync(path.join(dir, 'file-000000.pdf')), false);
  // Whatever a file is called: another ending than one on the list is .bin.
  for (const name of ['a.sh', 'b.html', 'c.pdf$(x)', "d.'; rm x", 'e.app', 'f']) {
    w.notes.plan = `[${name}](/desk/files/${F(1)}/x#3)`;
    const x = await w.get({ card: 'pdf' });
    if (x.address) assert.match(x.saved_as, /^file-[0-9a-f]{6}\.bin$/, name);
    else assert.ok(x.text, `${name}: ${x.message}`);
  }
});
