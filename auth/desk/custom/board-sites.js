// Which sites the cards of one board may ask: its setting, its own list and what's blocked there. No page in here, only the rules, for the server
// (src/custom/board-sites.js), which decides, and for the desk, which shows the same.
//
// - WAYS: 'usual', Hetu's lists and the board's count together; 'listed', only what's on the board's own list; 'none', nothing.
// - Blocked wins over allowed, and a board can't open what's blocked for all of Hetu.
// - A card can be on several boards at once: its own, and those that have that board as a card or run it. Each has a say, so the strictest counts.
export const WAYS = ['usual', 'listed', 'none'];
/** How strict each is. */
export const strictness = (way) => {
  const at = WAYS.indexOf(way);
  return at < 0 ? WAYS.length : at; // one that isn't known here is no looser than any that is
};
export const coversSite = (list, host) => list.some((x) => host === x || host.endsWith(`.${x}`));

/** upFrom(id): a board and all that hold it, however far: Set(board ids), those that have a say about its cards. boards: [{ id, layout }], all of a person's. */
export function boardsOver(boards) {
  const over = new Map(); // board → those with a card that stands for it
  for (const b of boards)
    for (const p of b.layout.panes) if (p.board) over.set(p.board, (over.get(p.board) || new Set()).add(b.id));
  return (id) => {
    const up = new Set([id]);
    for (const x of up) for (const y of over.get(x) || []) up.add(y); // a Set takes in what's added on the way
    return up;
  };
}
/** Which boards have a say about each card: Map(card → [board ids]). */
export function boardsOfCards(boards) {
  const all = new Map(),
    upFrom = boardsOver(boards);
  for (const b of boards) {
    const up = upFrom(b.id);
    for (const p of b.layout.panes) all.set(p.id, new Set([...(all.get(p.id) || []), ...up]));
  }
  return new Map([...all].map(([card, ids]) => [card, [...ids]]));
}

/** How a site stands on these boards together: 'blocked', 'none', 'unlisted', 'open' (each of them has it on its list) or '' (they leave it to the card and to Settings). said(id): { way, open, blocked } of a board, or nothing for one as usual. */
export function onBoards(ids, host, said) {
  const all = ids.map((id) => said(id) || { way: 'usual', open: [], blocked: [] });
  if (all.some((x) => coversSite(x.blocked, host))) return 'blocked';
  if (all.some((x) => !['usual', 'listed'].includes(x.way))) return 'none';
  if (all.some((x) => x.way === 'listed' && !x.open.includes(host))) return 'unlisted';
  return all.length && all.every((x) => x.open.includes(host)) ? 'open' : '';
}
/** Why a card there can't ask it, or ''. */
export const whyNot = (how, host) =>
  ({
    blocked: `${host} is blocked on this board, in Access, under Sites.`,
    none: 'Cards on this board ask nothing on the internet. That’s set in Access, under Sites.',
    unlisted: `${host} isn’t on this board’s list, in Access, under Sites.`,
  })[how] || '';
/** What a site on the list means, said wherever one is added. */
export const LISTED =
  'Every custom card on this board can read a listed site, also ones an AI adds, and what it asks for can carry what it holds.';
