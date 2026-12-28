// On the server, for someone who lost every passkey they had:
//   docker compose exec auth node src/passkeys.js list
//   docker compose exec auth node src/passkeys.js clear someone@example.com
// After clearing, a Google sign-in counts again, and they can add a new passkey. No page or tool does this. Every check that was open ends.
// The trail has one writer, the running service, so this leaves it a note: within a minute it writes the trail, Recent on /account, and an email.
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { fileURLToPath } from 'node:url';
import { prepare } from './people/check.js';

export function passkeys(db, [what, email = ''], now = Date.now()) {
  prepare(db);
  const who = email.trim().toLowerCase();
  if (what === 'list')
    return (
      db
        .prepare('SELECT email, name, at FROM passkeys ORDER BY email, at')
        .all()
        .map((r) => `${r.email}  ${new Date(r.at).toISOString().slice(0, 10)}  ${r.name}`)
        .join('\n') || 'Nobody has a passkey.'
    );
  if (what !== 'clear' || !who) return 'Use: list, or clear <email>';
  const n = Number(db.prepare('DELETE FROM passkeys WHERE email = ?').run(who).changes);
  if (n) db.prepare('INSERT INTO passkeys_cleared (email, n, at) VALUES (?, ?, ?)').run(who, n, now);
  return n ? `Removed ${n} from ${who}.` : `${who} has no passkey.`;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const dir = process.env.DATA_DIR || path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'data'),
    db = new DatabaseSync(path.join(dir, 'auth.db'));
  db.exec('PRAGMA busy_timeout = 5000');
  console.log(passkeys(db, process.argv.slice(2)));
}
