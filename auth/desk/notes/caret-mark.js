// A place in a note's Markdown: a line and how far along it. The writing box finds it by a mark put in where the caret is, and the page that draws somebody's caret by the same mark (friends/carets.js).
export const MARK = '\uE000'; // a character nobody types

/** Where the mark is in this text, [line, column], or null. */
export function lineOf(md) {
  const at = md.indexOf(MARK);
  if (at < 0) return null;
  const before = md.slice(0, at);
  return [before.split('\n').length - 1, at - before.lastIndexOf('\n') - 1];
}
/** The text with the mark at that place, or as near as it goes: what was typed there may still be on its way. */
export function marked(md, [line, column]) {
  const lines = md.replace(/\r\n?/g, '\n').split('\n');
  while (lines.length <= line && lines.length < 100_000) {
    if (line - lines.length > 3) return marked(md, [lines.length - 1, column]);
    lines.push('');
  }
  const x = lines[line],
    at = Math.min(column, x.length);
  lines[line] = x.slice(0, at) + MARK + x.slice(at);
  return lines.join('\n');
}
