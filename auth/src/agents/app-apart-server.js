// The process that holds the sign-ins of connected apps (app-apart.js), in a container of its own (auth/compose.yaml, "apps"). It listens on a socket file that
// only the desk's service shares, and on no port. Its data is one database and the secret that opens it, both in a volume of its own that no backup takes:
// after a loss Fran connects the apps again.
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import { makeAppsApart } from './app-apart.js';

const MOST = 1024 * 1024;

/** 32 bytes of its own, made once. */
function secretIn(dir) {
  const file = path.join(dir, 'apps-secret');
  try {
    fs.writeFileSync(file, crypto.randomBytes(32).toString('base64'), { flag: 'wx', mode: 0o600 });
  } catch (err) {
    if (err.code !== 'EEXIST') throw err;
  }
  const secret = Buffer.from(fs.readFileSync(file, 'utf8'), 'base64');
  if (secret.length !== 32) throw new Error('apps-secret can’t be read');
  return secret;
}

/** Listens on a socket file. more: what makeAppsApart gets besides, from tests. */
export async function serveApart({ dir, socket, base, site = '', ...more }) {
  const db = new DatabaseSync(path.join(dir, 'apps.db'));
  db.exec('PRAGMA journal_mode = WAL; PRAGMA secure_delete = ON;');
  const apart = makeAppsApart({
    db,
    secret: secretIn(dir),
    base,
    home: base.startsWith('https://') ? new URL(base).hostname : '',
    site,
    ...more,
  });
  const server = http.createServer(async (req, res) => {
    const say = (status, body) => {
      if (res.destroyed) return;
      res.writeHead(status, { 'content-type': 'application/json' });
      res.end(JSON.stringify(body));
    };
    const gone = new AbortController();
    res.on('close', () => gone.abort());
    try {
      const bits = [];
      let size = 0;
      for await (const c of req) {
        size += c.length;
        if (size > MOST) return say(413, {});
        bits.push(c);
      }
      say(
        200,
        await apart.take(req.url.slice(1), JSON.parse(Buffer.concat(bits).toString('utf8') || '{}'), gone.signal),
      );
    } catch (err) {
      console.error('connected apps:', err.name);
      say(500, {});
    }
  });
  fs.rmSync(socket, { force: true });
  await new Promise((ok, no) => server.once('error', no).listen(socket, ok));
  fs.chmodSync(socket, 0o600);
  const tidy = setInterval(() => apart.tidy(), 10 * 60_000); // words of changes go after a day, also when nobody asks
  tidy.unref();
  return { server, db };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const dir = process.env.DATA_DIR || '/data',
    socket = process.env.APPS_SOCKET || '/run/apps/apps.sock',
    base = String(process.env.BASE_URL || '').replace(/\/+$/, '');
  if (!base) throw new Error('BASE_URL is empty');
  const { server, db } = await serveApart({
    dir,
    socket,
    base,
    site: String(process.env.COOKIE_DOMAIN || '')
      .replace(/^\./, '')
      .toLowerCase(),
  });
  console.log(`Connected apps on ${socket}`);
  for (const s of ['SIGTERM', 'SIGINT'])
    process.on(s, () => {
      server.close();
      db.close();
      process.exit(0);
    });
}
