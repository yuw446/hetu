// Notes from the writing box back to Markdown (desk/notes/markdown-out.js), and the box itself being served.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { block, blocks, whole } from '../../desk/notes/markdown-out.js';
import { FILE_URL, parts } from '../../desk/notes/markdown.js';
import { bootAuth } from '../helpers.js';
import { deskText } from '../source.js';

const t = (text, ...marks) => ({
  type: 'text',
  text,
  marks: marks.map((m) => (typeof m === 'string' ? { type: m } : m)),
});
const p = (...content) => ({ type: 'paragraph', content: content.map((x) => (typeof x === 'string' ? t(x) : x)) });
const li = (checked, ...content) => ({ type: 'listItem', attrs: { checked }, content });
const link = (href) => ({ type: 'link', attrs: { href } });

test('text and its marks, in English and Chinese', () => {
  assert.equal(
    block(p('a ', t('b', 'bold'), ' ', t('c', 'italic'), ' ', t('d', 'strike'), ' ', t('e', 'code'))),
    'a **b** _c_ ~~d~~ `e`',
  );
  assert.equal(block(p('先', t('试亮', 'bold'), '再装')), '先**试亮**再装');
  assert.equal(block(p(t('bold ', 'bold'), 'then')), '**bold** then', 'a space at the end goes outside');
  assert.equal(block(p('in', t('sid', 'italic'), 'e')), 'in*sid*e');
  assert.equal(block(p('see ', { type: 'wiki', attrs: { title: 'Light_bars *2' } })), 'see [[Light_bars *2]]');
  assert.equal(
    block(p(t('site', link('https://a.b/c_(d)')), ' ', t('https://a.b', link('https://a.b')))),
    '[site](https://a.b/c_(d)) https://a.b',
  );
  assert.equal(block(p('one', { type: 'hardBreak' }, 'two')), 'one\ntwo');
});
test('a character is escaped only where it would mean something', () => {
  for (const s of [
    '2 * 3 * 4',
    'snake_case_x',
    '[x] <b> & 3 < 4',
    '{{topic: cats}}',
    'C:\\dir',
    '[ab](nope)',
    '1.5 kg',
    '#tag',
    '-5°',
  ])
    assert.equal(block(p(s)), s);
  assert.equal(block(p('*not slanted*')), '\\*not slanted\\*');
  for (const [s, out] of [
    ['# not a heading', '\\# not a heading'],
    ['- no list', '\\- no list'],
    ['1. no list', '1\\. no list'],
    ['> no quote', '\\> no quote'],
    ['---', '\\---'],
  ])
    assert.equal(block(p(s)), out);
});
test('lists hold plain items, boxes and lists of their own', () => {
  assert.equal(
    block({
      type: 'bulletList',
      content: [
        li(true, p('a')),
        li(false, p('b'), { type: 'orderedList', attrs: { start: 3 }, content: [li(null, p('c')), li(null, p('d'))] }),
        li(null, p('e')),
      ],
    }),
    '- [x] a\n- [ ] b\n  3. c\n  4. d\n- e',
  );
});
test('headings, quotes, code and tables', () => {
  assert.equal(block({ type: 'heading', attrs: { level: 2 }, content: [t('Plan')] }), '## Plan');
  assert.equal(block({ type: 'blockquote', content: [p('a'), p('b')] }), '> a\n>\n> b');
  assert.equal(
    block({ type: 'codeBlock', attrs: { language: 'md' }, content: [{ type: 'text', text: '```\n# x\n```' }] }),
    '````md\n```\n# x\n```\n````',
  );
  const cell = (s, align) => ({ type: 'tableCell', attrs: { align }, content: [p(s)] });
  assert.equal(
    block({
      type: 'table',
      content: [{ content: [cell('a'), cell('b', 'right')] }, { content: [cell('1|2'), cell('3')] }],
    }),
    '| a | b |\n| --- | --: |\n| 1\\|2 | 3 |',
  );
  assert.equal(blocks([p('a'), p(), p('b')]), 'a\n\nb', 'an empty line at the end of a thought isn’t kept');
});
test('what wasn’t touched is saved to the letter, with the lines between', () => {
  const a = p('a'),
    b = p('b'),
    c = p('c');
  const was = {
      lead: '\n',
      blocks: [
        { node: a, raw: '* a', after: '\n\n\n<!-- dated x -->\n\n' },
        { node: b, raw: '__b__', after: '\n' },
        { node: c, raw: 'c  ', after: '\n\n' },
      ],
    },
    plain = (n) => n;
  assert.equal(whole(was, [a, b, c], plain), '\n* a\n\n\n<!-- dated x -->\n\n__b__\nc  \n\n');
  assert.equal(
    whole(was, [a, p('B'), c], plain),
    '\n* a\n\n\n<!-- dated x -->\n\nB\n\nc  \n\n',
    'one changed: it alone is written anew',
  );
  assert.equal(
    whole(was, [a, p('new'), b, c], plain),
    '\n* a\n\n<!-- dated x -->\n\nnew\n\n__b__\nc  \n\n',
    'one added; the hidden line stays under what it was under',
  );
  assert.equal(whole(was, [a, c], plain), '\n* a\n\n<!-- dated x -->\n\nc  \n\n', 'one deleted');
});
test('a file is one thing, there and back, whatever its name', () => {
  const at = '/desk/files/0123456789abcdef/x.png';
  for (const [name, href, shown] of [
    ['light.png', `${at}#1600x900`, true],
    ['a [1] \\ b*_c.png', at, true],
    ['河图.mov', '/desk/files/0123456789abcdef/河图.mov#960x540,14', false],
    ['plan.pdf', '/desk/files/0123456789abcdef/plan.pdf#2400011', false],
  ]) {
    const md = block(p('see ', { type: 'file', attrs: { name, href, shown } }, ' then'));
    assert.deepEqual(parts(md), ['see ', { is: 'file', name, href, shown }, ' then'], md);
  }
  assert.equal(block(p({ type: 'file', attrs: { name: 'a.png', href: at, shown: true } })), `![a.png](${at})`);
  assert.equal(
    block(p('Look!', { type: 'file', attrs: { name: 'a.pdf', href: at, shown: false } })),
    `Look\\![a.pdf](${at})`,
    'a ! before it doesn’t turn it into a picture',
  );
});
test('only an address of our own is a file; any other picture stays a link with its !', () => {
  for (const no of [
    '/desk/files/0123456789abcdef/',
    '/desk/files/0123456789ABCDEF/x',
    '/desk/files/0123456789abcdef/../../api/state',
    '//evil.example/desk/files/0123456789abcdef/x',
    'https://a.b/desk/files/0123456789abcdef/x',
    '/desk/files/0123456789abcdef/x?y',
    'javascript:alert(1)',
  ]) {
    assert.doesNotMatch(no, FILE_URL);
    assert.ok(!parts(`![x](${no})`).some((x) => x.is === 'file'), no);
  }
  const [bang, link_] = parts('![x](https://a.b/c.png)');
  assert.equal(bang, '!');
  assert.equal(link_.is, 'link');
  assert.equal(link_.raw, '[x](https://a.b/c.png)');
});
test('the writing box is served packed, signed in or not', async (t_) => {
  for (const dev of ['fran@example.com', '']) {
    const w = await bootAuth(t_, { dev }),
      r = await w.call('/desk/writer/4/engine.js');
    assert.equal(r.status, 200);
    assert.match(r.headers.get('cache-control'), /immutable/);
    assert.match(await r.text(), /export\s*\{/);
  }
});
test('nothing fades in the writing box, where the copy of what was there would be kept in the note', () => {
  const read = deskText,
    live = /LIVE = '([^']+)'/.exec(read('fades.js'))[1].split(', ');
  assert.ok(live.includes('.writer-text'));
  assert.ok(live.includes('[contenteditable="true"]'));
  assert.match(read('fades.js'), /target\.closest\(LIVE\)\) continue/);
});
