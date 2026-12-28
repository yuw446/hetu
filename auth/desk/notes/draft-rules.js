// What a note's list of versions shows, and what changed between two of its texts. No page in here, so the tests read it as it is.
import { changes } from '../custom/difference.js';

/**
 * A note's versions, newest first, as rows: { v } for the one it is now, a draft and one with a name, and { saves: [v…] } for what was saved between
 * them. Each pause in typing is a save, so without that a draft is lost among hundreds.
 */
export function rowsOf(versions) {
  const rows = [];
  versions.forEach((v, i) => {
    if (!i || v.draft || v.name) rows.push({ v });
    else if (rows.at(-1).saves) rows.at(-1).saves.push(v);
    else rows.push({ saves: [v] });
  });
  return rows;
}
/** What a version is called: "Draft 2", the name an agent gave it, or its number. */
export const nameOf = (v) => (v.draft ? `Draft ${v.draft}` : v.name || `Version ${v.n}`);

const PIECES =
  /\n|[^\S\n]+|[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]|[^\s\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]+/gu;
/** Two stretches word by word. Where only a space stayed between two changes, they're one, so it reads as a phrase and not as confetti. */
function inWords(was, now, add) {
  const a = was.match(PIECES) || [],
    b = now.match(PIECES) || [],
    found = [];
  for (const c of changes(a, b)) {
    const last = found.at(-1),
      kept = last ? a.slice(last.to, c.from) : [];
    if (last && kept.every((t) => /^[^\S\n]+$/.test(t))) {
      last.lines = [...last.lines, ...kept, ...c.lines];
      last.to = c.to;
    } else found.push({ ...c });
  }
  let at = 0;
  for (const c of found) {
    add('', a.slice(at, c.from).join(''));
    add('gone', a.slice(c.from, c.to).join(''));
    add('new', c.lines.join(''));
    at = c.to;
  }
  add('', a.slice(at).join(''));
}
/** From one text to another: [{ how, text }], in reading order, where how is '' for what's in both, 'gone' for what's only in was, and 'new' for what's only in now. */
export function changedWords(was, now) {
  const out = [],
    add = (how, text) => {
      if (!text) return;
      if (out.at(-1)?.how === how) out.at(-1).text += text;
      else out.push({ how, text });
    },
    lines = (t) =>
      t
        .replace(/\r\n?/g, '\n')
        .trimEnd()
        .split('\n')
        .map((l) => `${l}\n`),
    a = lines(was),
    b = lines(now);
  let at = 0;
  for (const c of changes(a, b)) {
    add('', a.slice(at, c.from).join(''));
    inWords(a.slice(c.from, c.to).join(''), c.lines.join(''), add);
    at = c.to;
  }
  add('', a.slice(at).join(''));
  return out;
}
