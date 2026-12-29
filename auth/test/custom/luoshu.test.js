// The board 洛书 shows the design system with cards of its own code. When the guide or the styles change, these find the card that's behind
// (desk/boards/keeping.md, "Hetu's own boards", says how its file is made again).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { deskText, flatCss } from '../source.js';
import { SDK, STEADY, TRIAL } from '../../desk/custom/sdk.js';

const file = JSON.parse(fs.readFileSync(new URL('../../src/boards/luoshu.hetu.json', import.meta.url), 'utf8')),
  card = (name) => [file.code.find((c) => c.name === name).code].flat().join('\n');
const rules = (css) => flatCss(css).split('\n').filter(Boolean);
const block = (code, tag) => code.match(new RegExp(`<${tag}>([\\s\\S]*?)</${tag}>`))[1];

test('Principles has the guide’s rules, by the same names and in the same order', () => {
  const guide = [...deskText('guide/guide.md').matchAll(/^(\d+)\. \*\*(.+?)\*\*/gm)].map((m) => [+m[1], m[2]]),
    // The rules come first in the guide; the design pass counts from 1 again.
    said = guide
      .slice(
        0,
        guide.findIndex(([n], i) => i && n === 1),
      )
      .map(([, name]) => name.replace(/[.:]$/, ''));
  const shown = [...card('Principles').matchAll(/^ {4}\['([^']+)', '/gm)].map((m) => m[1]);
  assert.deepEqual(
    shown,
    said.map((name) => name.replaceAll("'", '’')),
  );
});

test('Density holds at the heights that Hetu’s own rows have', () => {
  const [, mouse, finger] = card('Density').match(/MOUSE = (\d+), FINGER = (\d+)/),
    ours = [...deskText('shared/rows.css').matchAll(/--row-one: ([\d.]+)rem/g)].map((m) => m[1] * 16);
  assert.deepEqual([+mouse, +finger], ours.slice(0, 2));
});

test('Menus and notices wears the desk’s own styles, as they are now', () => {
  const desk = new Set(['rows.css', 'menu.css', 'toast.css'].flatMap((f) => rules(deskText(`shared/${f}`))));
  const own = rules(block(card('Menus and notices'), 'style')).filter((r) => /^\.(ctx|toast)/.test(r));
  assert.ok(own.length > 10, `${own.length} rules`);
  assert.deepEqual(
    own.filter((r) => !desk.has(r)),
    [],
  );
});

test('the cards to start from are the guide’s examples', () => {
  for (const [name, example] of [
    ['Start from a text', 'text'],
    ['Start from a list', 'list'],
    ['Start from a choice', 'pick'],
    ['Start from a chart', 'chart'],
    ['A whole card', 'form'],
  ]) {
    const code = card(name),
      theirs = deskText(`guide/examples/${example}.html`)
        .split('\n')
        .filter((l) => l.trim() && !l.startsWith('<!--') && !l.includes('</script>'));
    // What's different is only what fills it in, a line at most.
    const gone = theirs.filter((l) => !code.includes(l));
    assert.ok(gone.length <= 1, `${name}:\n${gone.join('\n')}`);
  }
});

test('SDK has every call, the experimental ones apart, written as the docs write them', () => {
  const code = card('SDK'),
    list = (name) => code.match(new RegExp(`const ${name} = [\\[{]\\n([\\s\\S]*?)\\n  [\\]}];`))[1],
    groups = [...list('CALLS').matchAll(/'([^']+)', '([^']+)'\.split/g)].map((m) => m[2].split(' '));
  const [stable, experimental] = [...deskText('docs/sdk.md').matchAll(/^## (.*)$/gm)].map((m) => m[1]);
  assert.ok(list('CALLS').includes(`['${experimental}', `), experimental);
  assert.ok(code.includes(`'${stable}: it stays`), stable);
  assert.equal(+code.match(/const SDK = (\d+);/)[1], SDK);
  assert.deepEqual(groups.pop().sort(), [...TRIAL].sort());
  assert.deepEqual(groups.flat().sort(), [...STEADY].sort());
  const said = [...list('DOES').matchAll(/(\w+): '/g)].map((m) => m[1]);
  assert.deepEqual(said.sort(), [...STEADY, ...TRIAL].sort());
  const heads = deskText('docs/api.md')
      .match(/^## .*$/gm)
      .join('\n'),
    forms = Object.fromEntries([...list('FORMS').matchAll(/(\w+): '(\([^']*\))'/g)].map((m) => [m[1], m[2]]));
  for (const name of [...STEADY, ...TRIAL]) {
    const [found, how = ''] = heads.match(new RegExp(`hetu\\.${name}\\b(\\([^)]*\\))?`)) ?? [];
    if (found) assert.equal(forms[name] ?? '', how, name);
  }
});
