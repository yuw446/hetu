// Folding in the code editor (desk/custom/folds.js): what can be folded, and that the full text is always whole.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeMarks, toFull, toField, differ, cut, regions, outline, WIDE } from '../../desk/custom/folds.js';
import { colours, lined, patterns } from '../../desk/custom/code.js';
import { deskText } from '../source.js';

/** What can be folded, as "the line that stays-the last one hidden", counted from 1. */
const found = (code, name) =>
  regions(code, colours(code, /css$/.test(name) ? 'css' : 'js'), { patterns, name })
    .map((r) => `${r.from + 1}-${r.to + 1}`)
    .join(' ');

test('functions, blocks, lists, comments and long texts fold, and their last line stays', () => {
  assert.equal(found('function a() {\n  if (x) {\n    y();\n  } else {\n    z();\n  }\n}'), '1-6 2-3 4-5');
  assert.equal(found('go([\n  1,\n  2,\n], {\n  a: 1,\n});'), '1-5 4-5');
  assert.equal(found('a { b }\nc'), '');
  assert.equal(found('/* one\n   two */\nx = `\n  a {\n`;'), '1-2 3-4');
  assert.equal(found('{\n}'), '', 'nothing between them');
});
test('a bracket in a word, a comment or a pattern opens nothing, and one too many upsets nothing', () => {
  assert.equal(found("const a = '{', b = /[({]/;\n// {\n/** it's { */\nf(() => {\n  x;\n});"), '4-5');
  assert.equal(found('a(\n  5 / (x / 3),\n)\nb'), '1-2');
  assert.equal(found('}\n)\nif (a) {\n  b;\n}'), '3-4');
  assert.equal(found('if (a) {\n  (b;\n}'), '1-2');
  assert.equal(found('if (a) {\n  b;'), '', 'one that never ends');
});
test('a heading in a comment holds what is under it, up to the next one or the end of its block', () => {
  assert.equal(found('// ---------- one ----------\na;\n\n// ---- two ----\nb;\n'), '1-2 4-5');
  assert.equal(found('function f() {\n  // === in ===\n  a;\n}\nb;'), '1-3 2-3');
  assert.equal(found('/* ---- top ---- */\na { b: c; }\nd { }', 'x.css'), '1-3');
  assert.equal(found('// #region x\na;\nb;\n// #endregion\nc;'), '1-3');
  assert.equal(found('a; // ---- no ----\nb;'), '');
  assert.equal(found('// -----------\nb;'), '', 'a line alone is no heading');
});
test('tags fold, with what is in a style or script, and an unclosed one does no harm', () => {
  const page =
    '<main>\n  <p>a (b\n  <ul>\n    <li>x\n  </ul>\n  <img src="a">\n</main>\n<style>\n  a {\n    b: c;\n  }\n</style>\n<script>\n  f({\n    a,\n  });\n</script>';
  assert.equal(found(page), '1-6 3-4 8-11 9-10 13-16 14-15');
  const list = regions(page, colours(page), { patterns });
  assert.deepEqual(
    outline(list, 17).map((r) => r.from + 1),
    [1, 9, 14],
    'fold everything goes inside a page’s own frame',
  );
  assert.deepEqual(
    outline(
      [
        { from: 0, to: 90 },
        { from: 2, to: 9 },
        { from: 3, to: 5 },
      ],
      100,
    ).map((r) => r.from),
    [2],
    'and inside what is more than half of it all',
  );
});
test('a language without brackets goes by how far in its lines are', () => {
  assert.equal(found('def a():\n    if b:\n        c\n\n    d\n\ne = 1', 'x.py'), '1-5 2-3');
  assert.equal(found('a:\n  b: 1\n  c: {\n', 'x.yaml'), '1-3');
});
test('no two of them cross, in Hetu’s own files, and it takes no time', () => {
  for (const f of ['desk.js', 'code.js', 'desk.css', 'guide/examples/form.html']) {
    const code = deskText(f),
      runs = colours(code, f.endsWith('css') ? 'css' : 'js'),
      t = performance.now(),
      list = regions(code, runs, { patterns, name: f });
    assert.ok(performance.now() - t < 1000 && list.length > 3, f);
    const open = [];
    for (const r of list) {
      while (open.length && open.at(-1) < r.from) open.pop();
      assert.ok(!open.length || r.to <= open.at(-1), `${f} line ${r.from + 1}`);
      open.push(r.to);
    }
  }
  for (const bad of [
    ...[' ', '*'].flatMap((c) => [`/* a${c.repeat(100_000)}b */\nc`, `// a${c.repeat(100_000)}b\nc`]),
    '{'.repeat(60_000),
    '{\n'.repeat(60_000),
    '}'.repeat(60_000),
    '<a>\n'.repeat(30_000),
    '<a></b>\n'.repeat(20_000),
    `${'(\n'.repeat(30_000)}${'}\n'.repeat(30_000)}`,
    '// --- a ---\n'.repeat(20_000),
  ]) {
    const t = performance.now();
    regions(bad, colours(bad), { patterns });
    assert.ok(performance.now() - t < 3000, bad.slice(0, 8) + (performance.now() - t));
  }
});

test('what is folded is whole again, folds in folds too, and places match both ways', () => {
  const m = makeMarks(),
    code = 'a {\n  b {\n    c\n  }\n}\nd',
    inner = m.put('\n    c', code),
    one = code.replace('\n    c', inner),
    outer = m.put(`\n  b {${inner}\n  }`, code),
    two = one.replace(`\n  b {${inner}\n  }`, outer);
  assert.equal(inner.length, WIDE);
  assert.equal(two, `a {${outer}\n}\nd`);
  assert.equal(m.read(one).full, code);
  assert.equal(m.read(two).full, code);
  assert.equal(m.put('\n    c', code), inner, 'the same mark for the same');
  const { folds } = m.read(two);
  assert.equal(folds.length, 1);
  for (const at of [0, 3, two.indexOf('}'), two.length]) {
    const p = toFull(folds, at);
    assert.equal(code.slice(p), at === 3 ? code.slice(3) : m.read(two.slice(at)).full);
    assert.equal(toField(folds, p), at);
  }
  assert.equal(toField(folds, code.indexOf('c')), 3, 'a hidden place is where the fold begins');
  assert.equal(
    m.open(two, () => true),
    code,
  );
  assert.equal(
    m.open(two, (from, to) => to - from > 10),
    one,
    'only the outer one',
  );
  const c = code.indexOf('c');
  assert.equal(
    m.open(two, (from, to) => c > from && c <= to),
    code,
    'all that hide a place',
  );
  assert.ok(m.clash(`x${inner}`));
  assert.ok(!m.clash('\u{10F123}'));
  assert.equal(m.without(`x${inner}y`), 'xy');
  assert.equal(m.read('\u{10F123}').full, '\u{10F123}', 'one that isn’t ours is just a character');
  assert.notEqual(makeMarks().put('q', '\u{10FFFD}'), '\u{10FFFD}', 'never one that the code has itself');
});
test('the difference of two texts is one edit, and cuts no character in half', () => {
  const same = (a, b) => {
    const x = differ(a, b);
    assert.equal(a.slice(0, x.from) + x.text + a.slice(x.to), b);
    assert.ok(!/^[\udc00-\udfff]|[\ud800-\udbff]$/.test(x.text));
    return x;
  };
  same('', '');
  same('abc', 'abxc');
  same('aa', 'aaa');
  same('aaa', 'aa');
  assert.deepEqual(same('x\u{10FFFD}y', 'x\u{10FFFC}y'), { from: 1, to: 3, text: '\u{10FFFC}' });
  same('\u{1F600}', '\u{1F601}\u{1F600}');
  same('\u{1F600}', '\u{1FA00}');
});
test('a line is cut without losing its colours, and a comment of its own is one', () => {
  assert.deepEqual(
    cut(
      [
        ['word', 'const'],
        ['', ' a'],
      ],
      3,
      6,
    ),
    [
      ['word', 'st'],
      ['', ' '],
    ],
  );
  assert.deepEqual(
    lined(colours('a;\n/** what it does */\nb = 1 / 2')).map((l) => l[0][0]),
    ['', 'note', ''],
  );
  assert.equal(
    patterns('/* /a */ x = /b/', () => '!'),
    '/* /a */ x = !',
  );
});
