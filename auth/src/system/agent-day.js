// How the day stands with Claude Code on a computer: the client counts its answers, a number for cards' chats and one for questions about a board, and says
// with its offer how many are used (client/CONTRACT.md, "Agent"). Hetu only waits by it and shows it. What holds the limit is the client.
const KINDS = ['card', 'look'],
  MOST = 10_000;

const pair = (x) => Array.isArray(x) && x.length === 2 && x.every((n) => Number.isInteger(n) && n >= 0 && n <= MOST);
/** What an offer says of it, checked: { day: { card: [used, most], look: …, full, opens: it can show the owner where the numbers are } }, or nothing from an app that doesn't say. */
export function dayIn(o) {
  const d = o.day;
  if (!d || typeof d !== 'object') return {};
  const day = Object.fromEntries(KINDS.filter((k) => pair(d[k])).map((k) => [k, [...d[k]]]));
  return { day: { ...day, ...(d.full === true ? { full: true } : {}), ...(d.opens === true ? { opens: true } : {}) } };
}
/** Whether no more of that kind can be asked there today. */
export const spent = ({ day }, kind) => !!day && (day.full === true || (!!day[kind] && day[kind][0] >= day[kind][1]));
/** For the page: { used, most, opens }, or { full } when the plan itself said no more. */
export const dayFor = ({ day }, kind) =>
  !day
    ? null
    : day.full
      ? { full: true }
      : day[kind]
        ? { used: day[kind][0], most: day[kind][1], ...(day.opens ? { opens: true } : {}) }
        : null;
/** A computer refused a run because of it. Older apps say so in words alone. */
export const refusedByDay = (s) =>
  s.needs === 'limit' || /^Today’s limit of \d+ answers? with Claude Code /.test(s.error);
