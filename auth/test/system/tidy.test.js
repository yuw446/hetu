// What keeps the code in order: files that stay small, and folders that use each other one way. The lists of what's still over are in
// tidy.json. They may get shorter; a longer one needs a reason in the pull request.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const ROOT = path.join(import.meta.dirname, '../../..');
const KNOWN = JSON.parse(fs.readFileSync(path.join(import.meta.dirname, 'tidy.json'), 'utf8'));
const LINES = 500;
/** Our own code that runs: not other people's, not the examples, and not the icons, which are a list. */
const files = ['auth/desk', 'auth/src', 'src', 'pieces/src']
  .flatMap((dir) =>
    fs.readdirSync(path.join(ROOT, dir), { recursive: true }).map((f) => `${dir}/${f.split(path.sep).join('/')}`),
  )
  .filter((f) => /\.(js|css)$/.test(f) && !/\/(libs|pd|packages|examples)\/|icons\.js$/.test(f))
  .sort();
const texts = new Map(files.map((f) => [f, fs.readFileSync(path.join(ROOT, f), 'utf8')]));
/** What a file imports as it starts. What it asks for later, with import(), may go in a circle. */
const uses = new Map(
  files.map((f) => [
    f,
    [...texts.get(f).matchAll(/^(?:import|export)\b[^;'"]*?(?:from\s*)?'(\.[^']+)'/gm)]
      .map((m) => path.posix.join(path.posix.dirname(f), m[1]))
      .filter((to) => texts.has(to)),
  ]),
);

test(`a file has at most ${LINES} lines, and one that had more doesn't grow`, () => {
  const over = [];
  for (const [f, text] of texts) {
    const lines = text.split('\n').length - 1,
      most = KNOWN.long[f] || LINES;
    if (lines > most) over.push(`${f} has ${lines} lines, at most ${most}: put a part of it in a file of its own`);
  }
  assert.deepEqual(over, []);
  const done = Object.keys(KNOWN.long).filter((f) => !texts.has(f) || texts.get(f).split('\n').length - 1 <= LINES);
  assert.deepEqual(done, [], 'these are short now: take them out of tidy.json');
});

test('what every part may use (shared) uses no other part, and the desk nothing of the server', () => {
  const across = [];
  for (const [f, all] of uses)
    for (const to of all) {
      const shared = f.startsWith('auth/desk/shared/') && !to.startsWith('auth/desk/shared/');
      const server = f.startsWith('auth/desk/') && !to.startsWith('auth/desk/');
      if (shared || server) across.push(`${f} > ${to}`);
    }
  assert.deepEqual(across.sort(), KNOWN.across);
});

test('no files need each other in a circle', () => {
  const at = new Map(),
    low = new Map(),
    open = [],
    circles = [];
  const visit = (f) => {
    at.set(f, at.size);
    low.set(f, at.get(f));
    open.push(f);
    for (const to of uses.get(f)) {
      if (!at.has(to)) visit(to);
      if (open.includes(to)) low.set(f, Math.min(low.get(f), low.get(to)));
    }
    if (low.get(f) !== at.get(f)) return;
    const all = open.splice(open.indexOf(f));
    if (all.length > 1) circles.push(all.sort());
  };
  for (const f of files) if (!at.has(f)) visit(f);
  assert.deepEqual(circles.sort(), KNOWN.circles);
});

test('a window opens with showWindow, so that it brings up no tablet’s keyboard (desk/shared/typing.js)', () => {
  const own = [...texts]
    .filter(([f, text]) => f.startsWith('auth/desk/') && /\.showModal\(/.test(text))
    .map(([f]) => f);
  assert.deepEqual(own, ['auth/desk/shared/typing.js']);
});
