// The desk's Markdown renderer, run against a tiny stand-in for the browser's document.
import { test } from 'node:test';
import assert from 'node:assert/strict';

class Node_ {
  constructor(tag) {
    this.tag = tag;
    this.kids = [];
    this.attrs = {};
  }
  append(...k) {
    this.kids.push(...k);
  }
  set textContent(t) {
    this.kids = [new Text_(t)];
  }
  get text() {
    return this.kids.map((k) => k.text).join('');
  }
  set href(v) {
    this.attrs.href = v;
  }
  get href() {
    return this.attrs.href;
  }
  find(tag) {
    if (this.tag === tag) return this;
    for (const k of this.kids) {
      const f = k.find?.(tag);
      if (f) return f;
    }
    return null;
  }
  all(tag, out = []) {
    if (this.tag === tag) out.push(this);
    for (const k of this.kids) k.all?.(tag, out);
    return out;
  }
}
class Text_ {
  constructor(t) {
    this.text = String(t);
  }
}
globalThis.document = {
  createElement: (t) => new Node_(t),
  createTextNode: (t) => new Text_(t),
  createDocumentFragment: () => new Node_('#frag'),
};
const { render, inline } = await import('../../desk/notes/markdown.js');

test('blocks: headings, lists, task lists, quotes, code and rules', () => {
  const f = render('# Plan\n\n- one\n- [x] two\n\n> said\n\n```\n<b>raw</b>\n```\n\n---\n\nend');
  assert.equal(f.find('h2').text, 'Plan');
  assert.equal(f.find('ul').kids.length, 2);
  assert.equal(f.find('input').checked, true);
  assert.equal(f.find('blockquote').text, 'said');
  assert.equal(f.find('pre').text, '<b>raw</b>');
  assert.ok(f.find('hr'));
  assert.equal(f.all('p').at(-1).text, 'end');
});

test('links: only https, http and mailto become links', () => {
  const ok = render('[site](https://home.test) and [bad](javascript:alert(1))');
  const links = ok.all('a');
  assert.equal(links.length, 1);
  assert.equal(links[0].href, 'https://home.test');
  assert.equal(links[0].rel, 'noopener noreferrer');
  assert.equal(ok.find('p').text, 'site and bad');
});

test('inline: wiki links, emphasis, and snake_case left alone', () => {
  const kids = inline('see [[Light bars]] and **bold** in light_bars_v2', {
    onWiki: (t) => {
      const n = new Node_('wiki');
      n.append(new Text_(t));
      return n;
    },
  });
  const wrap = new Node_('p');
  wrap.append(...kids);
  assert.equal(wrap.find('wiki').text, 'Light bars');
  assert.equal(wrap.find('strong').text, 'bold');
  assert.equal(wrap.find('em'), null);
  assert.equal(wrap.text, 'see Light bars and bold in light_bars_v2');
});

test('hidden date lines are skipped, and raw HTML stays text', () => {
  const f = render('<!-- 2026-12-22 -->\n<img src=x onerror=alert(1)>');
  assert.equal(f.all('p').length, 1);
  assert.equal(f.find('p').text, '<img src=x onerror=alert(1)>');
  assert.equal(f.find('img'), null);
});

test('hostile input stays quick and can not overflow the stack', () => {
  const t0 = Date.now();
  render('`'.repeat(9000) + 'a'.repeat(9000));
  render('['.repeat(19000));
  render('`'.repeat(3000) + ' x '.repeat(600));
  // Lines just under the length where a line shows as plain text, so the patterns really run.
  for (const s of [
    '` '.repeat(9999),
    '[['.repeat(9999),
    '['.repeat(19990),
    '`a'.repeat(9999),
    '**'.repeat(9999),
    '_a'.repeat(9999),
    '[a]('.repeat(4999),
  ])
    render(s);
  const deep = render('>'.repeat(5000) + ' too deep');
  assert.ok(deep.find('blockquote'));
  assert.ok(Date.now() - t0 < 1500, `took ${Date.now() - t0} ms`);
});

test('inline code: only matching runs of backticks close a span', () => {
  const p = new Node_('p');
  p.append(...inline('use ``a ` b`` and `c`'));
  assert.deepEqual(
    p.all('code').map((c) => c.text),
    ['a ` b', 'c'],
  );
});

test('tables: a row over a line of dashes, with what is in the cells drawn too', () => {
  const f = render('Here:\n| Dish | Time |\n|:--|--:|\n| **Noodles** | 15 min |\n| a \\| b |\n\nafter');
  assert.deepEqual(
    f.all('p').map((p) => p.text),
    ['Here:', 'after'],
  );
  assert.deepEqual(
    f.all('th').map((c) => c.text),
    ['Dish', 'Time'],
  );
  assert.deepEqual(
    f.all('td').map((c) => c.text),
    ['Noodles', '15 min', 'a | b', ''],
  );
  assert.equal(f.find('td').find('strong').text, 'Noodles');
  assert.deepEqual(
    f.all('td').map((c) => c.className || ''),
    ['', 'end', '', 'end'],
  );
  assert.equal(render('Dish | Time\n--- | ---\nTofu | 30').all('td').length, 2, 'the outer lines can be left out');
  for (const not of ['a | b', 'a | b\nc | d', '| a | b |\n|---|', 'title\n---'])
    assert.equal(render(not).find('table'), null, not);
});

test('JSON on one line is laid out, its values exactly as they were written', () => {
  const src = '{"items":[{"id":12345678901234567890,"name":"a, {b}: \\"c\\"","tags":[]}],"next":null,"n":1.50}',
    f = render(src);
  assert.equal(
    f.find('pre').text,
    '{\n  "items": [\n    {\n      "id": 12345678901234567890,\n      "name": "a, {b}: \\"c\\"",\n      "tags": []\n    }\n  ],\n  "next": null,\n  "n": 1.50\n}',
  );
  assert.match(render(`Data:\n\n\`\`\`json\n${src}\n\`\`\``).find('pre').text, /^\{\n  "items"/);
  for (const not of ['[1] a footnote', '{not json}', '[[A note]]', '[ ] a task'])
    assert.equal(render(not).find('pre'), null, not);
  assert.equal(render('```\n{\n"a":1}\n```').find('pre').text, '{\n"a":1}', 'already on several lines: left as it is');
});

test('lists: one inside another, numbers that go on over an empty line, and a line that belongs to its item', () => {
  const f = render('- a\n  - b\n    1. c\n- d\n\n3. three\n\n4. four\n   more\n\nend');
  const [ul, ol] = [f.kids[0], f.kids[1]];
  assert.equal(ul.kids.length, 2);
  assert.equal(ul.kids[0].find('ol').text, 'c');
  assert.equal(ol.start, 3);
  assert.equal(ol.kids.length, 2);
  assert.equal(ol.kids[1].text, 'fourmore');
  assert.equal(f.kids[2].text, 'end');
});
test('a star between spaces is a star, and \\ takes the meaning off', () => {
  assert.equal(render('2 * 3 * 4 and \\*this\\*').find('em'), null);
  assert.equal(render('2 * 3 * 4 and \\*this\\*').text, '2 * 3 * 4 and *this*');
  assert.equal(render('***both***').find('strong').find('em').text, 'both');
});
