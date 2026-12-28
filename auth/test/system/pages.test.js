// The pages about the code: the front one leads to all of them, and no link in them leads nowhere.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const AUTH = path.join(import.meta.dirname, '../..');
// The docs and the guide are for people who make cards, and have a front page of their own.
const own = (f) => /^desk\/(docs|guide|libs|pd|meaning|seeing)\//.test(f) || /^src\/(terms|libs|site)\//.test(f);
const pages = ['desk', 'src'].flatMap((dir) =>
  fs
    .readdirSync(path.join(AUTH, dir), { recursive: true })
    .map((f) => `${dir}/${f.split(path.sep).join('/')}`)
    .filter((f) => f.endsWith('.md') && !own(f)),
);
const links = (f) =>
  [...fs.readFileSync(path.join(AUTH, f), 'utf8').matchAll(/\]\(([^)\s]+)\)/g)]
    .map((m) => m[1])
    .filter((to) => !/^(https?:|\/)/.test(to));
const anchor = (title) =>
  title
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s-]/gu, '')
    .replace(/\s/g, '-');

test('the front page leads to every page about a folder', () => {
  const led = new Set(links('README.md'));
  assert.ok(pages.length > 20);
  assert.deepEqual(
    pages.filter((f) => !led.has(f)),
    [],
  );
});

test('no link between the pages leads nowhere', () => {
  for (const f of ['README.md', ...pages])
    for (const to of links(f)) {
      const [file, part] = to.split('#');
      const at = file ? path.join(AUTH, path.dirname(f), file) : path.join(AUTH, f);
      assert.ok(fs.existsSync(at), `${f}: ${to}`);
      if (!part) continue;
      const titles = [...fs.readFileSync(at, 'utf8').matchAll(/^#+ (.+)$/gm)].map((m) => anchor(m[1]));
      assert.ok(titles.includes(part), `${f}: ${to}`);
    }
});
