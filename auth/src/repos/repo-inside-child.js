// Takes one part of a repository apart (repo-inside.js) in a small program of its own, like repo-child.js: repo.js starts it, and stops it when it takes too
// long. First it reads the whole archive, for how the part's files hang together; after that it's given only the few files it's asked about.
import fs from 'node:fs';
import os from 'node:os';
import { unpack } from './repo-read.js';
import { survey, filesOf, functions, steps } from './repo-inside.js';

try {
  fs.writeFileSync('/proc/self/oom_score_adj', '1000');
} catch {
  /* not on Linux */
}
try {
  os.setPriority(19);
} catch {
  /* then it's as quick as the rest */
}
const how = JSON.parse(process.argv[2]); // { names } for the first, {} after
let said;
if (how.names) {
  // The names of the part's files come first, that many bytes of them: a part can have thousands, too many for a program's arguments.
  const from = process.stdin[Symbol.asyncIterator]();
  let head = Buffer.alloc(0);
  while (head.length < how.names) {
    const { done, value } = await from.next();
    if (done) break;
    head = Buffer.concat([head, value]);
  }
  async function* rest() {
    yield head.subarray(how.names);
    for (;;) {
      const { done, value } = await from.next();
      if (done) return;
      yield value;
    }
  }
  const { text } = await unpack(rest());
  said = survey(
    text,
    JSON.parse(head.subarray(0, how.names).toString('utf8')).filter((f) => text.has(f)),
  );
} else {
  let given = '';
  process.stdin.setEncoding('utf8');
  for await (const c of process.stdin) given += c;
  const { known, files, page, fn, texts } = JSON.parse(given);
  if (files) said = filesOf(known, files);
  else if (!fn) said = functions(new Map(texts), known, page);
  else
    try {
      said = steps(texts[0][1], texts[0][0], fn);
    } catch {
      said = null; /* it can't be read */
    }
}
process.stdout.write(JSON.stringify(said), () => process.exit(0));
