// Check a proof that Hetu gave ("Save a proof" in a board's versions), on any computer with Node and without a running Hetu:
//   node proof-check.js proof.json              whether its entries follow from each other and are signed
//   node proof-check.js proof.json older.json   and whether everything in an older proof is still there, unchanged
// Compare the Hetu it names with what the owner told you some other way: a file can only say which key signed it, not whose that is.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { readProof } from './boards/seal.js';
import { rewritten } from '../desk/boards/proof.js';

const SAYS = {
  missing: 'isn’t in the newer proof, so it couldn’t be compared',
  changed: 'was changed since the older proof',
  anew: 'was deleted for good since and then made again, so nothing of its history in the older proof is left',
  deleted: 'was deleted for good since, as its last entry says',
};
/** What there is to say of a proof, and of an older one beside it: { ok, lines }. */
export function report(proof, older = null) {
  const r = readProof(proof),
    lines = [];
  if (r.problems.length) return { ok: false, lines: r.problems };
  for (const c of r.chains)
    lines.push(
      `${c.thing}: ${c.versions} versions, signed from ${new Date(c.from).toISOString()} to ${new Date(c.last.at).toISOString()}`,
    );
  lines.push(`Every entry follows from the one before it, and is signed by Hetu ${r.node}`);
  if (!older) return { ok: true, lines };
  const was = readProof(older);
  if (was.problems.length) return { ok: false, lines: ['The older proof doesn’t hold together:', ...was.problems] };
  if (was.node !== r.node) lines.push(`The older proof is by Hetu ${was.node}`);
  const found = rewritten(older, proof);
  for (const f of found) lines.push(`${f.thing} ${SAYS[f.why]}`);
  const bad =
    found.some((f) => f.why === 'changed' || f.why === 'anew') ||
    (was.node !== r.node && !Object.hasOwn(proof.keys, was.node));
  if (!bad)
    lines.push(
      found.length
        ? 'Everything else in the older proof is still there, unchanged.'
        : 'Everything in the older proof is still there, unchanged.',
    );
  return { ok: !bad, lines };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const files = process.argv.slice(2);
  if (!files.length || files.length > 2) {
    console.log('node proof-check.js proof.json [older.json]');
    process.exit(2);
  }
  const { ok, lines } = report(...files.map((f) => JSON.parse(fs.readFileSync(f, 'utf8'))));
  console.log(lines.join('\n'));
  process.exitCode = ok ? 0 : 1;
}
