// Small parts of X-ray (xray.js) that stand by themselves: how an answer names things, what one costs, where the numbers go, and the edge the panel is
// resized from.
import { dollars } from './usage.js';
import { sizeGrip, sizeOf } from '../shared/leaf.js';

const SHORT = /\[\[([a-z]\d{1,4}|more)\]\]/g;
export const cordId = (c) => [c.from, c.out, c.to, c.in].join('|');
/** The short names in an answer, in the order they're first said. */
export const saidIn = (text) => [...new Set([...text.matchAll(SHORT)].map((m) => m[1]))];
/** An answer as it can be sent along with a later question, when the short names may have changed. */
export const kept = (text, names) =>
  text.replace(SHORT, (_, k) =>
    names.cards[k]
      ? `[[card:${names.cards[k]}]]`
      : names.cords[k]
        ? `[[cord:${cordId(names.cords[k])}]]`
        : names.inside?.[k]
          ? `a ${names.inside[k].is} of [[card:${names.inside[k].card}]]`
          : 'a part of it',
  );
/** An answer while it's being written, without a name that has only begun. */
export const whole = (text) => text.replace(/\[{1,2}[a-z]?\d*\]?$/, '');
/** Who answers, and how that's paid for. */
const WAYS = { plan: 'On your plan', own: 'On your computer, free', metered: 'Paid by use' };
/** What's under who answers: how it's paid, or what to do when nobody is chosen. any: there's an AI to choose. */
export const wayOf = (m, any) =>
  m ? WAYS[m.way] : any ? 'Choose who answers.' : 'Add an AI in Settings to ask about this board.';
const OFF = {
  away: (on) => `${on} isn’t connected`,
  limit: (on) => `Claude Code reached today’s limit on ${on}`,
  missing: (on) => `Claude Code isn’t installed on ${on}`,
  old: (on) => `Claude Code is too old on ${on}`,
  signin: (on) => `Claude Code isn’t signed in on ${on}`,
};
/** What has to be known about who answers before anything is sent: what it may read by itself, or why it isn't Claude Code when that couldn't come. known: { first, missed } from the server. pointed: how many cards are pointed at, whose settings go along (settings-told.js). */
export function aboutMind(m, { first, missed }, pointed = 0) {
  if (missed && first && idOf(m) === idOf(first))
    return `${OFF[missed.why]?.(missed.on) || `Claude Code can’t answer on ${missed.on}`}, so another AI is chosen.`;
  if (m.looks) return 'It can read any card on this board that isn’t closed to AIs.';
  return pointed ? `How ${pointed === 1 ? 'the card is' : 'the cards are'} set goes along with your question.` : '';
}
export const idOf = (m) => `${m.who} ${m.model}`;
/** Who is chosen once the list is there, or there anew: who it was, else the one the server starts with. had: the list before. When one that cost nothing more is gone, nobody is: they aren't moved to one that's paid by use. */
export function chosen(who, { minds, first }, had) {
  if (minds.some((m) => idOf(m) === who)) return who;
  if (had && !who) return '';
  const old = had?.minds.find((m) => idOf(m) === who),
    next = first && minds.find((m) => idOf(m) === idOf(first));
  return !next || (old && old.way !== 'metered' && next.way === 'metered') ? '' : idOf(next);
}
/** What they read as the name of who answers. */
export const named = (m) =>
  m.model && m.way === 'metered'
    ? m.name === 'Claude'
      ? m.model.replace(
          /^claude-(\w)(\w*)-(\d+)-(\d+).*$/,
          (_, a, b, x, y) => `Claude ${a.toUpperCase()}${b} ${x}.${y}`,
        )
      : `${m.name}, ${m.model}`
    : m.name;
/** What stands beside the name of one that can't be asked. */
const notReady = (m) => ({ client: 'Not connected', agent: 'Can’t answer now' })[m.who] || 'No key yet';
/** Those who could answer, as lines of a menu. who: the one that does. One that can't now is there too, and says why. */
export const mindLines = (minds, who, pick) =>
  minds.map((m) => ({
    label: named(m),
    says: m.ready ? '' : notReady(m),
    disabled: !m.ready,
    icon: idOf(m) === who ? 'check' : null,
    checked: idOf(m) === who,
    one: true,
    onSelect: () => pick(idOf(m)),
  }));
/** What's said over them in a board's chat. */
export const ONLY_ANSWERS = { label: 'It only answers, and Hetu doesn’t keep the talk.', hint: true };
/** What one of them costs, once it's known. */
export const costLine = (way, cost) =>
  way !== 'metered'
    ? ''
    : cost === null || cost === undefined
      ? 'Cost not known'
      : cost < 0.01
        ? 'Under $0.01'
        : `About ${dollars(cost)}`;

/** How code that's highlighted is called: by its lines. */
export const linesOf = ([a, b]) => (a === b ? `Line ${a}` : `Lines ${a} to ${b}`);

/** Where numbers go so that none lies on another. items: [{ points }], the corners a cord runs through, or [{ at }], a set place. size: how wide
 *  and high one is, in the same units. A cord's number is in its middle, or else further along it, or beside it where the cord is too short. */
export function numberSpots(items, { w, h }) {
  const taken = [],
    free = (p) => !taken.some((t) => Math.abs(t.x - p.x) < w && Math.abs(t.y - p.y) < h);
  const along = (points, part) => {
    const runs = points
      .slice(1)
      .map((q, i) => ({ p: points[i], q, len: Math.hypot(q.x - points[i].x, q.y - points[i].y) }));
    let left = part * runs.reduce((n, r) => n + r.len, 0);
    for (const { p, q, len } of runs) {
      if (left <= len && len) return { x: p.x + ((q.x - p.x) * left) / len, y: p.y + ((q.y - p.y) * left) / len };
      left -= len;
    }
    return points.at(-1);
  };
  for (const { at } of items) if (at) taken.push(at);
  return items.map(({ at, points }) => {
    if (at) return at;
    const mid = along(points, 0.5),
      spot =
        [0.5, 0.4, 0.6, 0.3, 0.7, 0.2, 0.8]
          .map((x) => along(points, x))
          .concat([1, -1, 2, -2, 3, -3].map((n) => ({ x: mid.x + n * w, y: mid.y })))
          .find(free) || mid;
    taken.push(spot);
    return spot;
  });
}

/**
 * The edge the panel is resized from: its left one, and on a phone its top one (low). Each has its own size on this device, in --xray-w and --xray-h on the
 * page, since the board's room ends where the panel begins. desk.css says how small and large it gets, and which of the two is there.
 */
export function edgeGrip(el, root, low) {
  const at = low ? 1 : 0,
    name = low ? '--xray-h' : '--xray-w',
    kind = low ? 'xray-low' : 'xray',
    look = document.body.style;
  const give = (size) => {
    if (size) look.setProperty(name, `${size[at]}px`);
    else look.removeProperty(name);
  };
  give(sizeOf(kind));
  return sizeGrip({
    el,
    kind,
    what: 'X-ray',
    class: `edge-grip xray-grip${low ? ' is-low' : ''}`,
    edge: true,
    now: () => [root.offsetWidth, root.offsetHeight],
    reach: () => (low ? [0, -1] : [-1, 0]),
    show: give,
  });
}
