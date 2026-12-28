// Notes that are kept by date, like a journal: each heading that starts with a date is an entry, with all that's under it. No page in
// here, only the rules: which parts of a note are its entries, and their order on the card. The note's own text is never moved.
const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
const MONTH =
  '(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\\.?';
const DAY = '(\\d{1,2})(?:st|nd|rd|th)?',
  YEAR = '(?:,?\\s+(\\d{4}))?(?!\\d)';
const WEEKDAY =
  /^(?:(?:mon|tues?|wed(?:nes)?|thu(?:rs)?|fri|sat(?:ur)?|sun)(?:day)?\.?,?\s+|(?:星期|周)[一二三四五六日天][,，\s]*)/i;
const SHAPES = [
  [/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})(?!\d)/, (m) => [m[1], m[2], m[3]]],
  [new RegExp(`^${MONTH}\\s+${DAY}(?!\\d)${YEAR}`, 'i'), (m) => [m[3], monthOf(m[1]), m[2]]],
  [new RegExp(`^${DAY}\\s+${MONTH}(?![a-z])${YEAR}`, 'i'), (m) => [m[3], monthOf(m[2]), m[1]]],
  [/^(?:(\d{4})\s*年\s*)?(\d{1,2})\s*月\s*(\d{1,2})\s*[日号]/, (m) => [m[1], m[2], m[3]]],
];
const monthOf = (word) => MONTHS.indexOf(word.slice(0, 3).toLowerCase()) + 1;

/** The date a heading starts with, { year, month, day }, year 0 when it doesn't say; or null. */
export function dateOf(text) {
  const t = String(text).trim().slice(0, 200).replace(WEEKDAY, '');
  for (const [shape, read] of SHAPES) {
    const m = t.match(shape);
    if (!m) continue;
    const [year, month, day] = read(m).map((n) => Number(n) || 0);
    return month >= 1 && month <= 12 && day >= 1 && day <= 31 ? { year, month, day } : null;
  }
  return null;
}
/** Days, near enough, from one date to the next. Without both years, the shorter way round: from December 30 to January 2 is forward. */
function step(a, b) {
  const days = (b.month - a.month) * 31 + b.day - a.day;
  if (a.year && b.year) return (b.year - a.year) * 372 + days;
  return days > 186 ? days - 372 : days < -186 ? days + 372 : days;
}

/** Where the date in a heading ends and its title starts, like "December 24, evening: " in "December 24, evening: a printed shell"; 0 when it has no such two parts. */
export function splitAt(text) {
  const m = /^.{1,60}?(?::|：| [—–-])\s*(?=\S)/.exec(text);
  return m && /[：\s]$/.test(m[0]) && dateOf(text) ? m[0].length : 0;
}

/** Whether a note's Markdown has entries. */
export const isDated = (md) =>
  !!entriesOf(
    String(md)
      .split('\n')
      .map((line) => {
        const m = /^(#{1,5})\s+(.*)$/.exec(line);
        return { level: m ? m[1].length : 0, text: m?.[2] || '' };
      }),
  );

/**
 * The entries in a note. blocks: its outer blocks in order, each { level, text }, level 0 for what isn't a heading.
 * Answers null when it has fewer than two, or { count, newest, order(newest) }: newest is whether it's written with the newest on top, and
 * order gives the parts of the note as [{ from, to, entry }], blocks from up to to. Only entries change places, each into
 * the place of another. The rest, like a heading without a date, stays where it is, and entries stay under the heading over them.
 */
export function entriesOf(blocks) {
  const heads = blocks.flatMap((b, at) => (b.level ? [{ at, level: b.level, date: dateOf(b.text) }] : []));
  const level = [1, 2, 3, 4, 5, 6].find((n) => heads.filter((h) => h.level === n && h.date).length > 1);
  if (!level) return null;
  const parts = [],
    groups = [[]];
  let at = 0;
  const until = (to) => {
    if (to > at) parts.push({ from: at, to, entry: false });
    at = to;
  };
  heads.forEach((h) => {
    if (h.level < level) groups.push([]);
    if (h.level !== level || !h.date) return;
    until(h.at);
    const to = heads.find((x) => x.at > h.at && x.level <= level)?.at ?? blocks.length;
    groups.at(-1).push({ slot: parts.length, date: h.date });
    parts.push({ from: h.at, to, entry: true });
    at = to;
  });
  until(blocks.length);
  const way = groups.reduce(
      (n, g) => n + g.reduce((sum, x, i) => (i ? sum + Math.sign(step(g[i - 1].date, x.date)) : 0), 0),
      0,
    ),
    newest = way < 0;
  return {
    count: groups.flat().length,
    newest,
    order(want) {
      if (want === newest) return parts;
      const out = [...parts];
      for (const g of groups)
        g.forEach((x, i) => {
          out[x.slot] = parts[g[g.length - 1 - i].slot];
        });
      return out;
    },
  };
}
