// How what's written in a chat's field is drawn: **bold** bold, a list as a list and so on, by the same rules as where a message is read (notes/markdown.js).
// The text itself stays to the letter, signs and all, since that's what an AI gets. The signs are only faint.
import { spans } from '../notes/markdown.js';

const FENCE = /^\s{0,3}(`{3,}|~{3,})/,
  HEADING = /^(#{1,6}\s+)(?=\S)/,
  ITEM = /^(\s*(?:[-*+]|\d{1,9}[.)])\s+(?:\[[ xX]\]\s+)?)/,
  QUOTE = /^(\s*(?:>\s?)+)/,
  RULE = /^\s{0,3}([-*_])(\s*\1){2,}\s*$/;

/** Whether a text has more than words in lines: a heading, a list, a quote or code. */
export const hasBlocks = (text) =>
  text.split('\n').some((l) => (HEADING.test(l) || ITEM.test(l) || QUOTE.test(l) || FENCE.test(l)) && !RULE.test(l));

/**
 * text to { lines: [{ class, hang } or null], spans: [{ from, to, class }], leads: [{ from, to, words, href or wiki }], the links written out }. hang: the sign a line begins with, which its further rows are set in by.
 * links: the words with a link that isn't written out (talk-links.js), [{ start, end }].
 */
export function marksOf(text, links = []) {
  const lines = [],
    out = [],
    leads = [],
    put = (from, to, name) => to > from && out.push({ from, to, class: name });
  let at = 0,
    fence = '';
  for (const line of text.split('\n')) {
    const ends = at + line.length,
      opens = !fence && FENCE.exec(line)?.[1];
    if (fence || opens) {
      const shuts = fence && line.trim().startsWith(fence);
      lines.push({ class: 'm-pre' });
      if (opens || shuts) put(at, ends, 'm-sign');
      fence = opens || (shuts ? '' : fence);
    } else {
      const rule = RULE.test(line),
        is = rule
          ? null
          : [
              ['m-head', HEADING],
              ['m-item', ITEM],
              ['m-quote', QUOTE],
            ].find(([, r]) => r.test(line)),
        sign = is ? is[1].exec(line)[1] : '',
        name = is?.[0];
      lines.push(is ? { class: name, ...(name === 'm-head' ? {} : { hang: sign }) } : null);
      put(at, rule ? ends : at + sign.length, 'm-sign');
      if (!rule)
        for (const s of spans(line.slice(sign.length), at + sign.length)) {
          put(s.from, s.a, 'm-sign');
          put(s.b, s.to, 'm-sign');
          if (s.is === 'wiki') leads.push({ from: s.from, to: s.to, words: '', wiki: s.href });
          else if (s.is === 'link') {
            const from = text[s.from] === '!' ? s.from + 1 : s.from; // as where it's read, where the ! stays
            leads.push({ from, to: s.to, words: s.a > from ? text.slice(s.a, s.b) : '', href: s.href });
          }
          if (s.is !== 'plain') put(s.a, s.b, `m-${s.is}`);
        }
    }
    at = ends + 1;
  }
  for (const l of links) {
    // A line has its own, so words over two lines get one on each.
    let from = l.start;
    for (const part of text.slice(l.start, l.end).split('\n')) {
      put(from, from + part.length, l.card || l.board ? 'm-place' : 'm-link');
      from += part.length + 1;
    }
  }
  return { lines, spans: out, leads };
}
