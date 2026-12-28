// A note grows by adding blocks of text to the end. Each block added on a day ends with a hidden
// date line, written in the Markdown as an HTML comment so it stays invisible elsewhere:
//   <!-- dated 2026-12-21T12:30:00.000Z by Fran -->
// The page shows it as a small line under the block. Shared by the page and Claude's tools.
// "Same day" is the day where the code runs: the browser's, or the server's TZ (Dockerfile).

export const DATED = /^<!-- dated (\d{4}-\d{2}-\d{2}T[\d:.]+Z)(?: by (.*?))? -->[ \t]*$/;

const cleanBy = (by) =>
  String(by || '')
    .replace(/-->|[\r\n]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 120);
export const datedLine = (at, by) =>
  `<!-- dated ${new Date(at).toISOString()}${cleanBy(by) ? ` by ${cleanBy(by)}` : ''} -->`;

// The date lines in a note, in order, with where each sits; lines inside code fences don't count.
export function marks(md) {
  const out = [];
  let fence = null,
    pos = 0;
  for (const line of md.split('\n')) {
    const f = line.match(/^\s{0,3}(`{3,}|~{3,})/);
    if (f) {
      if (!fence) fence = f[1][0];
      else if (f[1][0] === fence) fence = null;
    } else if (!fence) {
      const m = line.match(DATED);
      if (m) out.push({ at: Date.parse(m[1]), by: m[2] || '', start: pos, end: pos + line.length });
    }
    pos += line.length + 1;
  }
  return out;
}
export function withoutDates(md) {
  const s = String(md || '');
  let out = '',
    from = 0;
  for (const m of marks(s)) {
    out += s.slice(from, m.start);
    from = m.end;
  }
  return out + s.slice(from);
}
const sameDay = (a, b) => new Date(a).toDateString() === new Date(b).toDateString();
// Empty lines the editor writes as &nbsp; are not text.
const hasText = (s) => /\S/.test(String(s).replace(/&nbsp;|\u00a0/g, ' '));
const trimEnd = (s) => s.replace(/(?:\s|&nbsp;|\u00a0)+$/, '');

// Given a note's new text and its text before (null for a new note), date the text that was added
// at its end. Text changed higher up keeps its date. `created`/`plantedBy` date an older note's
// first text when it had no dates yet.
export function dateNewText(body, oldBody, by, { now = Date.now(), created, plantedBy } = {}) {
  // Blank lines the editor leaves after a date line (an empty line typed past) are dropped.
  let md = trimEnd(String(body || '')).replace(
    /(<!-- dated [^\n]*-->)\n(?:[ \t]*(?:&nbsp;|\u00a0)?[ \t]*\n)+/g,
    '$1\n\n',
  );
  if (!hasText(withoutDates(md))) return md;
  let ms = marks(md);
  if (!ms.length && oldBody != null) {
    const old = trimEnd(String(oldBody));
    // The new text dropped the old dates (rewritten whole): date it now, by whoever rewrote it.
    if (marks(old).length) return `${md}\n\n${datedLine(now, by)}`;
    // An older note without dates: its first text is from the day it was planted.
    const at = created || now;
    // Text added on a new line is a new block. Text typed on at the end of the old last line is part of
    // that line, so the old date goes under the whole note, never inside the sentence.
    const added = old && md.startsWith(old) ? md.slice(old.length) : '';
    // A table row or an indented line (a nested list item, more of a list item) needs the text above it: cutting
    // there would break it out of its table or list, so it stays in the old block too.
    const joined = /^(?:(?:[ \t\r]|&nbsp;|\u00a0)*\n)+(?:[ \t]+\S|\|)/.test(added);
    if (!joined && /^(?:[ \t\r]|&nbsp;|\u00a0)*\n/.test(added) && hasText(added))
      md = `${old}\n\n${datedLine(at, plantedBy)}\n\n${added.replace(/^(?:\s|&nbsp;|\u00a0)+/, '')}`;
    else return `${md}\n\n${datedLine(at, plantedBy)}`;
    ms = marks(md);
  }
  const last = ms[ms.length - 1];
  const tail = last ? md.slice(last.end) : md;
  if (!hasText(tail)) return md; // nothing new at the end
  if (last && sameDay(last.at, now) && cleanBy(last.by) === cleanBy(by)) {
    // Added more the same day: the day's one date line moves down under it.
    md = trimEnd(trimEnd(md.slice(0, last.start)) + '\n\n' + md.slice(last.end).replace(/^\s+/, ''));
  }
  return `${md}\n\n${datedLine(now, by)}`;
}
