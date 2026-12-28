// The live Hetu's texts say "Fran" and its address. The services here run from a copy of the code that has the owner's name and address instead.
import fs from 'node:fs';
import path from 'node:path';
import { theirs } from './settings.js';

/** Copies these folders of from into to, which is emptied first. */
export function copyWithTexts(from, to, folders, name, host, home = false) {
  fs.rmSync(to, { recursive: true, force: true });
  for (const d of folders) {
    // The client's downloads (auth/client-files) are 90 MB, and the copy is in memory, so they're only pointed to.
    const big = path.join(from, d, 'client-files');
    fs.cpSync(path.join(from, d), path.join(to, d), { recursive: true, filter: (at) => at !== big });
    for (const f of fs.readdirSync(path.join(to, d), { recursive: true })) {
      if (!/\.(js|html|md)$/.test(f) && path.basename(f) !== 'mcp-tools.json') continue;
      if (/(^|\/)(node_modules|libs)\//.test(f)) continue;
      const at = path.join(to, d, f),
        was = fs.readFileSync(at, 'utf8'),
        now = theirs(was, name, host, home);
      if (now !== was) fs.writeFileSync(at, now);
    }
    if (fs.existsSync(big)) fs.symlinkSync(big, path.join(to, d, 'client-files'));
  }
}
