// Reading the trail (trail.js), on the server itself. In auth/:
//   docker compose exec auth node src/trail-read.js check        whether every entry still follows from the one before
//   docker compose exec auth node src/trail-read.js last 20      the newest entries
//   docker compose exec auth node src/trail-read.js trace <id>   all that one call led to
import fs from 'node:fs';
import path from 'node:path';
import readline from 'node:readline';
import { fileURLToPath } from 'node:url';
import { CHAINS, filesOf, readLine, holds } from './system/trail.js';

async function* linesOf(file) {
  yield* readline.createInterface({ input: fs.createReadStream(file), crlfDelay: Infinity });
}

/** Goes through every chain. Answers { entries, problems: ['act-2026-12.jsonl, line 7: …'] }. */
export async function check(dir) {
  const problems = [],
    deleted = new Map();
  let entries = 0;
  // The deleted files are named in this chain, so it goes first.
  for (const kind of ['grant', ...CHAINS.filter((k) => k !== 'grant')]) {
    let h = null,
      n = null,
      torn = 0,
      tornIn = '';
    for (const file of filesOf(dir, kind)) {
      let at = 0,
        begun = false;
      for await (const line of linesOf(path.join(dir, file))) {
        at++;
        if (!line) continue;
        const x = readLine(line),
          bad = (why) => problems.push(`${file}, line ${at}: ${why}`);
        if (!x) {
          torn = at;
          tornIn = file;
          continue;
        }
        if (!begun && x.entry.do !== 'file') bad('the file doesn’t begin as one should');
        // The oldest file there is follows one that was deleted, or none.
        if (h === null) {
          h = x.entry.before ?? '';
          if (h && deleted.get(kind) !== h) bad('the file before it is gone, and nothing says it was deleted');
        } else if (n !== null && x.entry.n !== n + 1) bad(`entry ${n + 1} is missing`);
        if (torn && !x.entry.mended) bad('the line before it can’t be read');
        if (!holds(h, x)) bad('it was changed, or something before it was');
        begun = true;
        torn = 0;
        h = x.h;
        n = x.entry.n;
        entries++;
        if (kind === 'grant' && x.entry.do === 'file-deleted' && x.entry.last)
          deleted.set(x.entry.file.split('-')[0], x.entry.last);
      }
    }
    if (torn) problems.push(`${tornIn}, line ${torn}: the last line can’t be read`);
  }
  return { entries, problems };
}

/** The newest n entries of all kinds, oldest first, or all of one trace. */
export async function entriesOf(dir, { last = 20, trace = '' } = {}) {
  const found = [];
  for (const kind of CHAINS) {
    let mine = [];
    for (const file of filesOf(dir, kind).slice(trace ? 0 : -2))
      for await (const line of linesOf(path.join(dir, file))) {
        const e = readLine(line)?.entry;
        if (!e || e.do === 'file' || (trace && e.trace !== trace && !mine.some((x) => x.id === e.id))) continue;
        mine.push({ kind, ...e });
        if (!trace && mine.length > 2 * last) mine = mine.slice(-last);
      }
    found.push(...mine);
  }
  found.sort((a, b) => (a.at < b.at ? -1 : a.at > b.at ? 1 : 0));
  return trace ? found : found.slice(-last);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const dir = path.join(
      process.env.DATA_DIR || path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'data'),
      'trail',
    ),
    [what, arg] = process.argv.slice(2);
  if (what === 'check') {
    const { entries, problems } = await check(dir);
    console.log(problems.length ? problems.join('\n') : `All ${entries} entries are as they were written.`);
    process.exitCode = problems.length ? 1 : 0;
  } else if (what === 'last' || (what === 'trace' && arg)) {
    for (const { h, ...e } of await entriesOf(
      dir,
      what === 'trace' ? { trace: arg } : { last: Math.min(Math.max(Number(arg) || 20, 1), 1000) },
    ))
      console.log(JSON.stringify(e));
  } else {
    console.log('check, last [how many] or trace <id>');
    process.exitCode = 2;
  }
}
