// How one of Hetu's own cards is set, for an agent that may be asked to change it: by the names that board_set_card takes (../custom/made-settings.js).
// Only for a card that isn't closed to agents, which whoever asks has looked at.

/** For each kind of card: the names an agent sets it by, each with what the board calls it. */
const SET = {
  paint: { shape: 'frame' },
  loop: { rounds: 'rounds' },
  route: { question: 'question', ways: 'ways', by: 'by' },
  timer: { every: 'every', daily: 'daily', tz: 'tz', on: 'on', busy: 'busy' },
  arrival: { watch: 'watch', on: 'on', busy: 'busy' },
  spot: { look: 'look', on: 'on', busy: 'busy' },
  listen: { lang: 'lang', on: 'on', busy: 'busy' },
  usage: { counts: 'what', limit: 'limit' },
};
/** { name: value } of what's set on this card, or null. */
export function howSet(p) {
  const names = Object.hasOwn(SET, p.app) ? Object.entries(SET[p.app]) : [],
    set = names.filter(([, k]) => p[k] !== undefined && p[k] !== '').map(([name, k]) => [name, p[k]]);
  return set.length ? Object.fromEntries(set) : null;
}
