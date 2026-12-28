// The System board, which Hetu keeps for its owner, and the cards that show Hetu itself (system.js), without the page: the server reads this too.
export const SYSTEM = 'system'; // the board's id: every other board's is random

/** What a System card can show: its name, icon and a line for the + panel, the page of Settings that has the same, if one does, and its size. */
export const SHOWS = {
  mods: {
    name: 'Mods',
    icon: 'pointer',
    about: 'Cards that change Hetu itself, on or off',
    page: 'Mods',
    w: 408,
    h: 312,
  },
  performance: {
    name: 'Performance',
    icon: 'pulse',
    about: 'How your server is doing',
    page: 'Performance',
    w: 648,
    h: 312,
  },
  trust: { name: 'Trusted agents', icon: 'shield', about: 'Whose cards open without asking you', w: 408, h: 312 },
  mappings: { name: 'Mappings', icon: 'cord', about: 'What your cards turn into what', w: 408, h: 312 },
  computers: {
    name: 'Computers',
    icon: 'screen',
    about: 'What’s paired with Hetu, and what it shares',
    page: 'Computers',
    w: 408,
    h: 312,
  },
};
export const isShow = (x) => typeof x === 'string' && Object.hasOwn(SHOWS, x);
/** The boards by position, with the System board last. */
export const inPlace = (a, b) => (a.id === SYSTEM) - (b.id === SYSTEM) || a.position - b.position;

/** Whether a card stays on the System board. No agent is told whether it's trusted, and that board is the one agents get nothing of. */
export const homeOnly = (p) => p?.app === 'system' && p.shows === 'trust';
/** A sent layout with the cards that show a side its page didn't know yet, as they were. */
export function keepSide(sent, stored, shows) {
  const ids = new Set((stored.panes || []).filter((p) => p.app === 'system' && p.shows === shows).map((p) => p.id));
  return ids.size && Array.isArray(sent.panes)
    ? { ...sent, panes: sent.panes.map((p) => (p?.app === 'system' && ids.has(p.id) ? { ...p, shows } : p)) }
    : sent;
}
/** A layout without those, for any other board. */
export const withoutHome = (l) =>
  l.panes.some(homeOnly)
    ? {
        ...l,
        panes: l.panes.filter((p) => !homeOnly(p)),
        deck: l.deck.filter((id) => !homeOnly(l.panes.find((p) => p.id === id))),
      }
    : l;

/** The cards the board starts with. id(): a new one for each. */
export function systemCards(id) {
  const show = (shows, x, y) => ({ id: id(), app: 'system', shows, x, y, w: SHOWS[shows].w, h: SHOWS[shows].h });
  return [
    show('mods', 0, 0),
    show('performance', 432, 0),
    show('computers', 0, 336),
    show('trust', 432, 336),
    { id: id(), app: 'ais', x: 1104, y: 0, w: 408, h: 312 },
    { id: id(), app: 'usage', what: 'cost', of: 'all', x: 1104, y: 336, w: 408, h: 312 },
  ];
}

/** Where the Trusted agents card goes on a System board from before there was one: its place among the first cards if that's free, or else under all of them. */
export function trustCard(panes, id) {
  const { w, h } = SHOWS.trust,
    at = { x: 432, y: 336 },
    over = panes.some(
      (p) => p.x < at.x + w + 24 && at.x < p.x + p.w + 24 && p.y < at.y + h + 24 && at.y < p.y + p.h + 24,
    );
  const spot = over ? { x: Math.min(...panes.map((p) => p.x)), y: Math.max(...panes.map((p) => p.y + p.h)) + 24 } : at;
  return { id, app: 'system', shows: 'trust', ...spot, w, h };
}
