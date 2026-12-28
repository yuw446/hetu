// Writes a backup of the whole Hetu to standard output, as a .tar.gz, while it runs (README.md, “Backups”).
// Each database is copied by SQLite itself, so a copy is never half written. Every folder called backups is left out, as in the live Hetu's
// backup: the services keep there what no backup may hold, such as the secret that opens saved API keys.
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { DatabaseSync } from 'node:sqlite';

const DATA = process.env.DATA_DIR || '/data',
  LEFT_OUT = new Set(['.backup', 'backups']);
if (process.stdout.isTTY) {
  console.error('Send this to a file: (umask 077; docker compose exec -T hetu node backup.js > hetu.tar.gz)');
  process.exit(1);
}
const stage = path.join(DATA, '.backup');
fs.rmSync(stage, { recursive: true, force: true });
const files = [];
(function walk(dir) {
  for (const f of fs.readdirSync(path.join(DATA, dir), { withFileTypes: true })) {
    const at = path.posix.join(dir, f.name);
    if (f.isDirectory() && LEFT_OUT.has(f.name)) continue;
    if (f.isDirectory()) walk(at);
    else if (f.isFile() && !/\.db-(wal|shm|journal)$/.test(at)) files.push(at);
  }
})('');
let code = 1;
try {
  // The databases first: a file added after its row was copied does no harm, and the other way round it would be missing.
  for (const at of files.sort((a, b) => b.endsWith('.db') - a.endsWith('.db'))) {
    const from = path.join(DATA, at),
      to = path.join(stage, at);
    fs.mkdirSync(path.dirname(to), { recursive: true, mode: 0o700 });
    if (at.endsWith('.db')) {
      const db = new DatabaseSync(from);
      try {
        db.exec('PRAGMA busy_timeout = 10000');
        db.prepare('VACUUM INTO ?').run(to);
      } finally {
        db.close();
      }
    } else
      try {
        fs.linkSync(from, to);
      } catch (e) {
        if (e.code === 'ENOENT') continue;
        fs.copyFileSync(from, to);
      }
  }
  code = spawnSync('tar', ['-cz', '-C', stage, '.'], { stdio: ['ignore', 'inherit', 'inherit'] }).status ?? 1;
} finally {
  fs.rmSync(stage, { recursive: true, force: true });
}
process.exitCode = code;
