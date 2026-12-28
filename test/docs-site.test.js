import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

// The docs are made from texts all over the code. Making them fails when a heading, a page or a card they name is gone; this also looks at every link between pages.
test('the docs site can be made, and none of its links lead nowhere', (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hetu-docs-')),
    build = new URL('../docs/site/build.mjs', import.meta.url).pathname;
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const r = spawnSync(process.execPath, [build, dir], { encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
  const pages = new Map(
    fs
      .readdirSync(dir)
      .filter((f) => f.endsWith('.html'))
      .map((f) => [f, fs.readFileSync(path.join(dir, f), 'utf8')]),
  );
  assert.ok(pages.size > 40);
  for (const [f, html] of pages)
    assert.doesNotMatch(html, /https:\/\/[^\s"<]*https:\/\//, `${f} has an address inside another`);
  const parts = new Map(
    [...pages].map(([f, html]) => [f, new Set([...html.matchAll(/ id="([^"]+)"/g)].map((m) => m[1]))]),
  );
  for (const [f, html] of pages)
    for (const [, to] of html.matchAll(/<a [^>]*href="([^"]+)"/g)) {
      if (/^https?:/.test(to)) continue;
      const [page, part] = to.split('#');
      assert.ok(parts.has(page || f), `${f} leads to ${to}`);
      if (part) assert.ok(parts.get(page || f).has(decodeURIComponent(part)), `${f} leads to ${to}`);
    }
});
