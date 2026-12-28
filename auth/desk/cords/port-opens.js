// Which files a custom card opens: a File inlet may state the endings of the files its code reads (opens). A file of such a kind can then be opened in the card
// itself (cards/open-rules.js), and the inlet gets it as if its File card were plugged in.
const END = /^\.?([a-z0-9]{1,10})$/i,
  MOST = 12;

/** The endings a port states, without their dots, made safe. Only a File inlet has them. */
export function portOpens(list, type, side) {
  if (type !== 'file' || side !== 'in' || !Array.isArray(list)) return [];
  const ends = list.map((x) => END.exec(String(x))?.[1].toLowerCase()).filter(Boolean);
  return [...new Set(ends)].slice(0, MOST);
}
/** What's wrong with what someone stated, or ''. */
export function opensTrouble(list, type, side) {
  if (list === undefined) return '';
  if (type !== 'file' || side !== 'in') return 'only a file inlet says which files it opens.';
  return Array.isArray(list) && list.length && list.length <= MOST && list.every((x) => END.test(String(x)))
    ? ''
    : `opens is a list of 1 to ${MOST} endings, like [".ttf", ".otf"].`;
}
/** The inlet of a custom card that takes a file with this ending when it's opened there, or null. */
export const opensAt = (ports, end) => (end && ports?.in?.find((p) => p.opens?.includes(end))) || null;
/** All endings a custom card opens. */
export const opensAll = (ports) => [...new Set((ports?.in || []).flatMap((p) => p.opens || []))];
