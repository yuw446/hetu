// THIRD-PARTY.md names whose code comes with Hetu. It's made by auth/libs/notices.mjs.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { FOLDERS, OTHERS, packagesIn } from '../../libs/notices.mjs';

test('every package that’s built into Hetu has its licence in THIRD-PARTY.md, at the version that’s used', () => {
  const page = fs.readFileSync(new URL('../../../THIRD-PARTY.md', import.meta.url), 'utf8'),
    named = new Set([...page.matchAll(/^### (.*)$/gm)].flatMap((m) => m[1].split(', ')));
  for (const m of page.matchAll(/^- (\S+ \d[^:\s]*): /gm)) named.add(m[1]);
  for (const p of FOLDERS.flatMap(packagesIn))
    assert.ok(named.has(`${p.name} ${p.version}`), `${p.name} ${p.version}: run auth/libs/notices.mjs`);
  for (const [, , , file] of OTHERS) assert.ok(fs.existsSync(new URL(`../../desk/${file}`, import.meta.url)), file);
});
