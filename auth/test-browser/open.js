// For the tests in here: the sign-in server on a copy of its own, with boards on it, and a browser signed in to them.
import { spawn } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { makeDesk } from '../src/boards/desk.js';

export const ME = 'fran@example.com';
export const ADMIN_TOKEN = 'a'.repeat(40);
const AUTH = path.join(import.meta.dirname, '..');

/** The browser's driver: what `npm install` put here, or the one installed for the whole computer. */
export async function playwright() {
  const places = [import.meta.url, path.join(path.dirname(process.execPath), '../lib/node_modules/')];
  for (const from of places)
    try {
      return createRequire(from)('playwright');
    } catch (e) {
      if (e.code !== 'MODULE_NOT_FOUND') throw e;
    }
  throw new Error('The desk’s tests need a browser. Once: npm install, then npx playwright install chromium');
}

const freePort = () =>
  new Promise((resolve, reject) => {
    const s = net
      .createServer()
      .once('error', reject)
      .listen(0, '127.0.0.1', () => {
        const { port } = s.address();
        s.close(() => resolve(port));
      });
  });

/** A passkey for ME that this browser holds, so that a test passes the desk's real check. Kept in the database, and given to the page's own authenticator. */
function newPasskey(db, held = true) {
  const { publicKey, privateKey } = crypto.generateKeyPairSync('ec', { namedCurve: 'prime256v1' }),
    id = crypto.randomBytes(32);
  db.exec(`CREATE TABLE IF NOT EXISTS passkeys (id TEXT PRIMARY KEY, email TEXT NOT NULL, key BLOB NOT NULL, alg INTEGER NOT NULL, count INTEGER NOT NULL,
    name TEXT NOT NULL, ways TEXT NOT NULL, at INTEGER NOT NULL, used_at INTEGER)`);
  if (held)
    db.prepare(
      "INSERT INTO passkeys (id, email, key, alg, count, name, ways, at) VALUES (?, ?, ?, -7, 0, 'Test', '[\"internal\"]', ?)",
    ).run(id.toString('base64url'), ME, publicKey.export({ type: 'spki', format: 'der' }), Date.now());
  return async (page) => {
    const cdp = await page.context().newCDPSession(page);
    await cdp.send('WebAuthn.enable');
    const { authenticatorId } = await cdp.send('WebAuthn.addVirtualAuthenticator', {
      options: {
        protocol: 'ctap2',
        transport: 'internal',
        hasResidentKey: true,
        hasUserVerification: true,
        isUserVerified: true,
      },
    });
    if (!held) return;
    await cdp.send('WebAuthn.addCredential', {
      authenticatorId,
      credential: {
        credentialId: id.toString('base64'),
        isResidentCredential: false,
        rpId: 'localhost',
        privateKey: privateKey.export({ type: 'pkcs8', format: 'der' }).toString('base64'),
        signCount: 1,
      },
    });
  };
}

/** boards: [id, name, layout]. Gives { page, base, errors, saved(id), stop }: errors, what broke in the page; saved, a board as the server has it. ai: with an AI connected, or 2 of them, whose tools
 *  are called with agent(tool, args, which). work: there's a Work profile. passkey: this browser has one, at localhost, since a passkey can't be for a number, or with 'none' could make one and has none yet. seed(db, desk): puts more there before the server starts.
 *  pieces: the address of a stand-in for the notes' service. apart: at an address with names in front of it, for performance mode (src/custom/apart.js). env(base, dir): more settings for it. */
export async function openDesk(
  t,
  boards,
  {
    viewport = { width: 1440, height: 900 },
    scale = 1,
    ai = false,
    passkey = false,
    work = false,
    apart = false,
    seed,
    pieces = null,
    env = () => ({}),
  } = {},
) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hetu-desk-'));
  let server, browser;
  // One hook, in this order: hooks run as they were added, and one that fails keeps the rest from running. The folder goes once nothing writes in it any more.
  t.after(async () => {
    // A request that a test's own route still passes on as the page closes isn't a failure.
    for (const c of browser?.contexts() || [])
      for (const x of [c, ...c.pages()]) await x.unrouteAll({ behavior: 'ignoreErrors' }).catch(() => {});
    await browser?.close().catch(() => {});
    if (server?.exitCode === null && server.signalCode === null) {
      const gone = new Promise((r) => {
        server.once('exit', r);
      });
      server.kill('SIGKILL');
      await gone;
    }
    fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  });
  const db = new DatabaseSync(path.join(dir, 'auth.db'), { timeout: 5000 }),
    desk = makeDesk({ db });
  desk.list(ME);
  for (const [i, [id, name, layout]] of boards.entries()) {
    const r = desk.put(ME, id, {
      name,
      position: i + 1,
      layout: { camera: { x: 60, y: 90, scale: 0.6 }, cables: [], ...layout },
    });
    if (r.status !== 200) throw new Error(`The board ${id} wasn’t taken: ${JSON.stringify(r)}`);
  }
  seed?.(db, desk);
  const holdKey = passkey && newPasskey(db, passkey !== 'none');
  db.close();

  let straight, base, said;
  /** Starts the server, and says whether it's this one that answers: another test's can have taken the port just before. */
  async function start() {
    const port = await freePort();
    straight = `http://${passkey ? 'localhost' : '127.0.0.1'}:${port}`;
    base = apart ? `http://hetu.localhost:${port}` : straight;
    server = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', 'src/server.js'], {
      cwd: AUTH,
      stdio: ['ignore', 'pipe', 'pipe'],
      env: {
        PATH: process.env.PATH,
        HOME: dir,
        PORT: String(port),
        ...(passkey ? { HOST: 'localhost' } : {}),
        ...(apart ? { BASE_URL: base, COOKIE_DOMAIN: '.hetu.localhost', CARDS_APART: 'on' } : {}),
        DATA_DIR: dir,
        DB_PATH: path.join(dir, 'auth.db'),
        DEV_LOGIN_EMAIL: ME,
        OWNER_EMAILS: ME,
        SIGNIN_EMAILS: ME,
        ...(work ? { WORK_PROFILE: '1' } : {}),
        ...(pieces ? { PIECES_URL: pieces, PIECES_DESK_TOKEN: 'p'.repeat(40) } : {}),
        ...(ai ? { ADMIN_TOKEN, APP_HETU_EMAILS: ME, APP_HETU_RESOURCES: 'http://127.0.0.1:1/mcp' } : {}),
        ...env(base, dir),
      },
    });
    said = '';
    for (const out of [server.stdout, server.stderr])
      out.on('data', (x) => {
        said += x;
      });
    for (let i = 0; i < 80 && server.exitCode === null; i++) {
      const answers = await fetch(`${straight}/healthz`).then(
        (r) => r.ok,
        () => false,
      );
      if (answers && said.includes('Hetu sign-in on')) return true;
      await new Promise((r) => {
        setTimeout(r, 100);
      });
    }
    if (server.exitCode !== null && said.includes('EADDRINUSE')) return false;
    throw new Error(`The server didn’t start:\n${said}`);
  }
  while (!(await start()));

  const conns = [1, 2].slice(0, Number(ai)).map((n) => `c-${String(n).repeat(16)}`);
  if (ai) {
    const db = new DatabaseSync(path.join(dir, 'auth.db'), { timeout: 5000 });
    for (const [i, conn] of conns.entries())
      db.prepare(
        "INSERT INTO oauth_grants (email, client, app, resource, refresh_hash, expires_at, conn, program) VALUES (?, 'x', 'hetu', 'y', ?, ?, ?, ?)",
      ).run(ME, `z${i || ''}`, Date.now() + 3600_000, conn, ['Claude', 'Codex'][i]);
    db.close();
  }
  const ask = async (tool, args, which) =>
    (
      await fetch(`${straight}/admin/desk`, {
        method: 'POST',
        headers: { authorization: `Bearer ${ADMIN_TOKEN}`, 'content-type': 'application/json' },
        body: JSON.stringify({ tool, args, from: { trace: 'a'.repeat(32), id: 'b'.repeat(16), conn: conns[which] } }),
      })
    ).json();
  // A new card much like one that's there waits for a reason (src/custom/find.js), which these tests aren't about.
  const agent = async (tool, args, which = 0) => {
    const r = await ask(tool, args, which);
    return r.made === false && !args.not_these
      ? ask(tool, { ...args, not_these: [], why_new: 'For a test.' }, which)
      : r;
  };

  // With deviceScaleFactor alone, Chrome still puts words on whole pixels of the page, so a sharp picture shows them up to 1.6px too high.
  browser = await (await playwright()).chromium.launch({ args: [`--force-device-scale-factor=${scale}`] });
  const page = await (await browser.newContext({ viewport, deviceScaleFactor: scale })).newPage(),
    errors = [];
  page.setDefaultTimeout(8000);
  page.on('pageerror', (e) => errors.push(e.stack || String(e)));
  if (holdKey) await holdKey(page);
  await page.goto(`${base}/login?rd=/`).catch((e) => {
    e.message += `\nThe server ${server.exitCode === null && !server.signalCode ? 'still runs' : 'has stopped'}. It said:\n${said}`;
    throw e;
  });
  const saved = async (id) =>
    (await (await page.request.get(`${base}/desk/api/state`)).json()).boards.find((b) => b.id === id);
  return { page, base, straight, errors, saved, agent, browser, dir, said: () => said };
}
