// Reads one repository's archive in a small program of its own (repo.js starts it, and stops it when it takes too long). The
// archive comes in as it's downloaded, so it's never whole in anyone's memory; what was found goes out as one line of JSON.
// If there isn't enough memory for both, the system stops this and not the server: it offers itself first.
import fs from 'node:fs';
import os from 'node:os';
import crypto from 'node:crypto';
import { unpack, readRepo, firstSentence } from './repo-read.js';
import { alone } from './repo-alone.js';
import { fewer, plainParts, question } from './repo-map.js';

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
const got = await unpack(process.stdin),
  runs = alone(got.text),
  facts = fewer(readRepo(got)),
  parts = plainParts(facts),
  { prompt, most } = question(facts, parts, JSON.parse(process.argv[2]));
// Only what the map needs from here on. sha: what tells this text from another, for bringing the board up to date later (repo-renew.js).
const shaOf = (f) => crypto.createHash('sha1').update(got.text.get(f)).digest('hex').slice(0, 12);
const files = Object.fromEntries(
  Object.entries(facts.files).map(([k, { lines, home, tables, about }]) => [
    k,
    {
      lines,
      home,
      tables,
      sha: shaOf(k),
      says: firstSentence(about),
      ...(Object.hasOwn(runs, k) ? { run: runs[k] } : {}),
    },
  ]),
);
const { programs, links, outside, cut, left } = facts;
process.stdout.write(
  JSON.stringify({ facts: { files, programs, links, outside, cut, left }, parts, asked: { prompt, most } }),
  () => process.exit(0),
);
