// The order that a board's cards run in, worked out before anything runs, so that each card can show its number. Only the rules, so tests
// can run them. It goes by the same ones as src/agents/ai.js: a card starts once those that feed it are done, three of a board side by side, and
// a computer of theirs does one at a time. How long each takes isn't known, so where that decides, the numbers are what usually happens.
import { AT_ONCE, STEPS, nextInLine, ready, roundOf, setOff } from '../cords/patch.js';

/** Cards that can set off others without being a step themselves. */
const STARTS = new Set([
  'button',
  'timer',
  'arrival',
  'hook',
  'usage',
  'spot',
  'listen',
  'enter',
  'midi',
  'pd',
  'made',
  'ais',
]);
/** Those with triggers of their own, each for something else: what one sets off is a run by itself. */
const APART = new Set(['pd', 'made', 'ais']);
/** The computer a card's work goes to, or '' when an AI company does it. */
const computerOf = (p) =>
  ['ai', 'paint'].includes(p.app) && p.who === 'client' && p.model ? String(p.model).split('/')[0] : '';

/** What these cards set off, in the order it happens: Map(card → its number). Cards with the same number run side by side. */
export function follow(layout, first) {
  const panes = new Map(layout.panes.map((p) => [p.id, p])),
    at = new Map(),
    rounds = new Map(),
    waiting = new Set(first),
    seen = new Set(first),
    running = new Set(),
    lines = new Map();
  const outs = (id) => [...new Set(layout.cables.filter((c) => c.from === id && c.out !== 'failed').map((c) => c.out))];
  const next = (id, by) => {
    if (by.length)
      for (const x of nextInLine(layout, id, by))
        if (!seen.has(x)) {
          seen.add(x);
          waiting.add(x);
        }
  };
  for (let n = 1; waiting.size || running.size || rounds.size; n++) {
    for (const id of ready(layout, waiting, running)) {
      if (running.size >= AT_ONCE) break;
      waiting.delete(id);
      running.add(id);
      const pc = computerOf(panes.get(id));
      if (pc) lines.set(pc, [...(lines.get(pc) || []), id]);
    }
    const now = [...running].filter((id) => {
      const line = lines.get(computerOf(panes.get(id)));
      return !line || line[0] === id;
    });
    for (const id of now) {
      at.set(id, n);
      running.delete(id);
      lines.get(computerOf(panes.get(id)))?.shift();
      // A loop goes round first. What comes after its last round waits until its cards are done.
      if (panes.get(id).app === 'loop') {
        rounds.set(id, roundOf(layout, id));
        next(id, ['round']);
      } else next(id, outs(id));
    }
    let over = false;
    for (const [id, steps] of rounds)
      if (![...steps].some((x) => waiting.has(x) || running.has(x))) {
        rounds.delete(id);
        next(id, ['done']);
        over = true;
      }
    if (!now.length && !over) break; // cords in a circle, on a stored board
  }
  return at;
}

/** A, B… Z, then AA. */
export const letterOf = (i) => (i >= 26 ? letterOf(Math.floor(i / 26) - 1) : '') + String.fromCharCode(65 + (i % 26));

/**
 * The chains of a board that are more than one card long, as [{ by: the cards that start it, letter, cards: [{ id, n }] in their order }].
 * letter is '' when there's only one chain. A step that nothing on the board sets off starts its own, as number one.
 */
export function chainsOf(layout) {
  const found = new Map(),
    took = new Set(),
    steps = layout.panes.filter((p) => STEPS.has(p.app));
  const add = (by, first) => {
    if (!first.length) return;
    const key = [...first].sort().join(' '),
      had = found.get(key),
      at = had?.at || follow(layout, first);
    for (const id of at.keys()) took.add(id);
    if (had) {
      if (by && !had.by.includes(by)) had.by.push(by);
    } else found.set(key, { by: by ? [by] : [], at });
  };
  if (!steps.length) return [];
  for (const p of layout.panes)
    if (STARTS.has(p.app)) {
      if (!APART.has(p.app)) add(p.id, setOff(layout, p.id));
      else
        for (const out of new Set(
          layout.cables.filter((c) => c.from === p.id && ['run', 'freeze'].includes(c.in)).map((c) => c.out),
        ))
          add(p.id, setOff(layout, p.id, out));
    }
  const after = new Set(steps.flatMap((p) => nextInLine(layout, p.id)));
  for (const p of steps) if (!took.has(p.id) && !after.has(p.id)) add('', [p.id]);
  const all = [...found.values()].filter((c) => c.at.size > 1);
  return all.map((c, i) => ({
    by: c.by,
    letter: all.length > 1 ? letterOf(i) : '',
    cards: [...c.at].map(([id, n]) => ({ id, n })),
  }));
}

const word = (n) => `${n}${n % 100 > 10 && n % 100 < 14 ? 'th' : ['th', 'st', 'nd', 'rd'][n % 10] || 'th'}`;
/** What each card shows: Map(id → { text: 'A2', says }). name(id): what a card is called. */
export function numbersOf(chains, name) {
  const all = new Map(),
    put = (id, text, says) => all.set(id, [...(all.get(id) || []), { text, says }]);
  for (const { by, letter, cards } of chains) {
    if (letter) for (const id of by) put(id, letter, `Starts chain ${letter}: ${cards.length} cards`);
    for (const { id, n } of cards) {
      const beside = cards.filter((x) => x.n === n && x.id !== id).map((x) => name(x.id));
      put(
        id,
        `${letter}${n}`,
        `Runs ${word(n)}${beside.length ? `, beside ${beside.length > 2 ? `${beside.length} others` : beside.join(' and ')}` : ''}${by.length ? `, once ${by.map(name).join(' or ')} goes off` : ''}`,
      );
    }
  }
  return new Map(
    [...all].map(([id, x]) => [
      id,
      {
        text: x.length > 2 ? `${x[0].text} +${x.length - 1}` : x.map((y) => y.text).join(' '),
        says: x.map((y) => y.says).join('\n'),
      },
    ]),
  );
}

/** How far a chain is that one of these cards is at work in: { id, i, of }, or null. The last one at work counts, with its place among the cards. */
export function placeIn(chains, ids, works) {
  for (const { cards } of chains) {
    const i = cards.findLastIndex((x) => works(x.id));
    if (i >= 0 && ids.includes(cards[i].id)) return { id: cards[i].id, i: i + 1, of: cards.length };
  }
  return null;
}

/** The cards of every chain that goes through one of these: what "Stop the whole chain" on it means. */
export const alongWith = (chains, ids) =>
  new Set([
    ...ids,
    ...chains
      .filter((c) => c.by.some((x) => ids.includes(x)) || c.cards.some((x) => ids.includes(x.id)))
      .flatMap((c) => c.cards.map((x) => x.id)),
  ]);
