// The server as it's started for real (npm start): the other tests put its parts together themselves, so they don't see a part left out there.
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

test('the server starts, and hands out Pure Data for Pd cards', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hetu-start-')),
    auth = path.join(path.dirname(fileURLToPath(import.meta.url)), '../..');
  const probe = net.createServer().listen(0, '127.0.0.1');
  await new Promise((r) => probe.once('listening', r));
  const { port } = probe.address();
  await new Promise((r) => probe.close(r));
  const run = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', 'src/server.js'], {
    cwd: auth,
    stdio: ['ignore', 'pipe', 'pipe'],
    env: {
      PATH: process.env.PATH,
      DATA_DIR: dir,
      DB_PATH: path.join(dir, 'auth.db'),
      PORT: String(port),
      DEV_LOGIN_EMAIL: 'owner@example.com',
      SIGNIN_EMAILS: 'owner@example.com',
      OWNER_EMAILS: 'owner@example.com',
    },
  });
  const over = new Promise((done) => run.once('close', done));
  t.after(async () => {
    run.kill();
    await over;
    fs.rmSync(dir, { recursive: true, force: true });
  });
  let said = '';
  const up = await new Promise((done) => {
    run.stdout.on('data', (d) => {
      said += d;
      if (/Hetu sign-in on/.test(said)) done(true);
    });
    run.stderr.on('data', (d) => {
      said += d;
    });
    over.then(() => done(false));
  });
  assert.ok(up, said);
  // By their own names: pd.js here is the engine, not the desk's sound/pd.js.
  const base = `http://127.0.0.1:${port}`,
    cookie = (await fetch(`${base}/login?rd=/`, { redirect: 'manual' })).headers
      .getSetCookie()
      .map((c) => c.split(';')[0])
      .join('; ');
  for (const [f, type] of [
    ['pd.js', 'text/javascript'],
    ['pd.wasm', 'application/wasm'],
    ['bells.pd', 'text/plain'],
  ]) {
    const r = await fetch(`${base}/desk/pd/1/${f}`, { headers: { cookie } });
    assert.equal(r.status, 200, f);
    assert.ok(r.headers.get('content-type').startsWith(type), f);
    assert.ok((await r.arrayBuffer()).byteLength > 0, f);
  }
});
