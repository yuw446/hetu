// Style rules with :has() that make a browser go over the whole page.
//
// When something is put into the page, the browser looks again at whatever a :has() rule could change. If such a rule ends in "anything"
// (.a:has(.b) > *), that is every element there is: on a big board some 20 ms, at each frame in which a card or a cord moves.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, globSync } from 'node:fs';

const DESK = new URL('../../desk/', import.meta.url).pathname;
/** Split where the selector does, not inside brackets. */
function split(text, at) {
  const out = [''];
  let deep = 0;
  for (const c of text) {
    if ('(['.includes(c)) deep++;
    if (')]'.includes(c)) deep--;
    if (!deep && at.test(c)) out.push('');
    else out[out.length - 1] += c;
  }
  return out.map((x) => x.trim()).filter(Boolean);
}
/** The selectors in a list, those inside a leading or a middle :is() or :where() too, each on its own. */
const each = (list) =>
  split(list, /,/).flatMap((x) => [
    x,
    ...[...x.matchAll(/:(?:is|where)\(/g)].flatMap((m) => {
      let deep = 1,
        i = m.index + m[0].length;
      const from = i;
      while (deep && i < x.length) deep += { '(': 1, ')': -1 }[x[i++]] || 0;
      return each(x.slice(from, i - 1)).filter((s) => split(s, /[\s>+~]/).length > 1);
    }),
  ]);
/** Whether a selector says something about what comes before its last part with :has(), and nothing about what that last part is. */
export const wide = (selector) => {
  const parts = split(selector, /[\s>+~]/),
    last = parts.at(-1);
  return parts.slice(0, -1).some((p) => p.includes(':has(')) && /^(\*|:(?!is\(|where\())/.test(last);
};
/** What a board has hundreds of: a rule that ends in one of these alone costs nearly as much as one that ends in "anything". */
const MANY = /^(\.icon|\.port|\.kind|\.bump|\.pane|span|button|svg|path|\[data-act[^\]]*\])(:[^.[]*)?$/;
/** What a part isn't doesn't narrow it down: the browser goes over every button for button:not(.icon). */
const bare = (part) => part.replace(/:not\((?:[^()]|\([^()]*\))*\)/g, '');
export const common = (selector) => {
  const parts = split(selector, /[\s>+~]/);
  return parts.slice(0, -1).some((p) => p.includes(':has(')) && MANY.test(bare(parts.at(-1)));
};

test('no style rule ends in "anything", or in what a board is full of, after a :has()', () => {
  assert.ok(each('.a :is(.b, .c:not(:has(.d)) > *)').some(wide));
  assert.ok(wide('.a:has(> output) > :first-child'));
  assert.ok(!wide('.a > :first-child:has(~ output)'));
  assert.ok(common('.a:has(.b) > .icon') && common('.a:has(.b) [data-act="more"]:hover'));
  assert.ok(common('.a:has(> .b) > button:not(.icon)') && !common('.a:has(> .b) > .c:not(.icon)'));
  assert.ok(!common('.a:has(.b) > .icon.icon-folded') && !common('.a > .icon'));
  const found = [];
  for (const file of globSync('**/*.css', { cwd: DESK })) {
    const text = readFileSync(DESK + file, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
    for (const [, rule] of text.matchAll(/([^{};]+)\{/g))
      if (rule.includes(':has(') && !rule.trim().startsWith('@'))
        for (const s of each(rule)) if (wide(s) || common(s)) found.push(`${file}: ${s.replace(/\s+/g, ' ')}`);
  }
  assert.deepEqual(found, []);
});

/** Classes that come and go on the whole board while it's moved or zoomed. */
const COMES = /\.(panning|gliding|far-off|far-leaves)\b/;
/** A rule from one of them to "anything" makes the browser style every element of the board each time that class is set, on whichever board. */
const all = (selector) => {
  const parts = split(selector, /[\s>+~]/);
  return parts.slice(0, -1).some((p) => COMES.test(p)) && /^(\*|:(?!is\(|where\(|:))/.test(parts.at(-1));
};
test('no style rule goes from a class of the moving board to "anything"', () => {
  assert.ok(all('.stage.panning *') && all('.stage.far-off .world > :not(.hero)'));
  assert.ok(!all('.stage.far-off .world > :is(.pane, .cords)') && !all('.stage.gliding .pane'));
  const found = [];
  for (const file of globSync('**/*.css', { cwd: DESK })) {
    const text = readFileSync(DESK + file, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
    for (const [, rule] of text.matchAll(/([^{};]+)\{/g))
      if (COMES.test(rule) && !rule.trim().startsWith('@'))
        for (const s of each(rule)) if (all(s)) found.push(`${file}: ${s.replace(/\s+/g, ' ')}`);
  }
  assert.deepEqual(found, []);
});
