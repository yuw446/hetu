// Settings that go from one custom card to another when the cards are divided anew: an agent names which saved name goes where (../agents/board-offers.js), and never a
// value. Hetu reads the values itself, shows them beside what the other card has there now, and does it with the owner's Apply.
//
// - The rules are those of "Paste settings" (made-paste.js): nothing from or to a sensitive card, what a card had is kept as an older save first, and marks go along.
// - A card's new code may have saved over what the old code kept. Then it's read from the save just before that code, which "Versions…" has too.
// - The line says when a value comes from an older save, and by name where it could go from the other card: a site its code asks, or a card after it that sends out.
// - Not from or to a Live card, or one that somebody else had a hand in.
// - What the new code of a card has no use for, and what goes nowhere, is told as left. It stays in that card's Versions.
import { KEY } from '../../desk/cards/shape-rules.js';
import { statedIn } from '../../desk/custom/schema.js';
import { shapeOf, differs } from '../../desk/custom/fits.js';
import { namesOf, told, isOwn } from '../../desk/custom/paste-names.js';
import { shown, whole } from '../agents/board-lines.js';
import { leadsTo } from '../cards/lights.js';

const MOVES = 8,
  NAMES = 40,
  LARGE = 20_000, // characters of one value: more can't be read before a yes
  ALL = 60_000, // of all of them: the desk gets them whole with each look at the chats
  WAYS = 4, // places a value could go that are named, and then how many more
  has = (x, n) => !!x && typeof x === 'object' && !Array.isArray(x) && Object.hasOwn(x, n),
  word = (n) => `“${String(n).slice(0, 60)}”`;
/** Whether a card's code has this name in it, as a word of its own. */
const knows = (code, name) =>
  new RegExp(`(?<![\\p{L}\\p{N}_$])${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![\\p{L}\\p{N}_$])`, 'u').test(code);
/** A value as it's read before a yes: { text, whole }, whole when the text doesn't say all of it. */
const reads = (name, v) => {
  const text = whole(told(name, v).text),
    simple = v === null || typeof v === 'boolean' || (typeof v === 'number' ? String(v) === text : false);
  return {
    text,
    ...(simple || (typeof v === 'string' && v.length <= 60)
      ? {}
      : { whole: whole(typeof v === 'string' ? v : JSON.stringify(v, null, JSON.stringify(v).length > 200 ? 1 : 0)) }),
  };
};
/** The names in what a card saved that this code doesn't have, so they'd have no use there. Code that turns older data into its own form (hetu.convert) sees to that itself. */
export const dropsOf = (state, code) =>
  statedIn(code)?.converts
    ? []
    : (namesOf(state) || []).filter((n) => n !== 'hetu:kept' && n !== KEY && !knows(code, n));

/** pastes: makePaste. No: the error whose words the agent gets. */
export function makeMoves({ desk, made, pastes, No }) {
  /** What an agent asked for, as it's kept: [{ from, to, names: [[old, new]] }]. */
  function check(v) {
    if (!Array.isArray(v) || !v.length || v.length > MOVES)
      throw new No(`settings is a list of 1 to ${MOVES}, each { from, to, names }.`);
    const taken = new Set();
    return v.map((x) => {
      const names = Object.entries(x?.names && typeof x.names === 'object' ? x.names : {});
      if (typeof x?.from !== 'string' || typeof x.to !== 'string' || x.from === x.to)
        throw new No('settings: from and to are the IDs of two cards.');
      if (Object.keys(x).some((k) => !['from', 'to', 'names'].includes(k)))
        throw new No('settings takes from, to and names only. Hetu reads the values itself.');
      if (!names.length || names.length > NAMES || Array.isArray(x.names))
        throw new No('settings: names says which saved name goes to which, like { "from": "start" }.');
      for (const [a, b] of names) {
        if (typeof b !== 'string' || !b || b.length > 100 || b === '__proto__')
          throw new No(`settings: ${word(a)} needs the name it gets in the other card.`);
        if (isOwn(a) || isOwn(b)) throw new No(`settings: ${word(a)} tells one card from another, so it stays.`);
        if (taken.has(`${x.to} ${b}`)) throw new No(`settings: two go to ${word(b)} in one card.`);
        taken.add(`${x.to} ${b}`);
      }
      return { from: x.from, to: x.to, names };
    });
  }
  /** What a card saved with the code before: { state: name → value, had }. had: its new code is used, so this is from before that, whether or not that saved since. codes: the new code that goes along, as [{ id, had, waits }], had being the version there was before it. */
  function before(e, card, codes) {
    const id = made.onCard(e, card)?.id,
      now = made.card(e, card).state,
      c = codes.find((x) => x.id === id);
    if (!c || c.waits) return { state: now };
    let newer = false;
    const was = made.savedAs(e, card, (x) => {
      if (x.made === id && x.code > c.had) newer = true;
      else return newer;
    });
    return { state: was ? was.state : now, had: true };
  }
  /** Where what this card holds could leave Hetu, by name: the sites its code may ask, and the cards after it that ask one or are Live. { sites, cards, more }, or null. */
  function goesOut(e, id, cardOf) {
    const boards = desk.list(e),
      lives = desk.locks.lives(e),
      hosts = (p) => (p.made && made.get(e, p.made)?.hosts) || [],
      panes = boards.flatMap((b) => b.layout.panes),
      sites = hosts(panes.find((p) => p.id === id)),
      after = panes.filter(
        (p) => p.id !== id && (lives.has(p.id) || hosts(p).length) && leadsTo(boards, [p.id]).cards.has(id),
      );
    if (!sites.length && !after.length) return null;
    return {
      sites: sites.slice(0, WAYS),
      cards: after.slice(0, WAYS).map(cardOf),
      more: Math.max(0, sites.length - WAYS) + Math.max(0, after.length - WAYS),
    };
  }
  /** As the board and the cards are now: { lines, left, give }. give: for put. here(id): whether a card is on this board once the steps are done. shut(id): whether it's closed to agents. cardOf(id): a card for a line, by its ID or its pane. */
  function plan(e, list, codes, { here, shut, cardOf }) {
    const locked = new Set(desk.locks.list(e)),
      lives = desk.locks.lives(e),
      lines = [],
      give = [];
    let size = 0;
    for (const x of list) {
      for (const id of [x.from, x.to]) {
        if (!here(id) || !made.onCard(e, id))
          throw new No('settings: both have to be custom cards that stay on this board.');
        if (shut(id)) throw new No('settings: one of those cards is closed to AIs.');
        if (locked.has(id)) throw new No('settings: a sensitive card’s settings stay in it, and it gets none.');
        if (lives.has(id)) throw new No('settings: one of those cards is Live, so only Fran moves its settings.');
        if (pastes.strange(e, id))
          throw new No('settings: one of those cards came from someone else, so only Fran moves its settings.');
      }
      const old = before(e, x.from, codes),
        is = made.card(e, x.to).state,
        { code } = made.get(e, made.onCard(e, x.to).id),
        shape = statedIn(code)?.shape,
        rows = [],
        values = {};
      if (is !== null && !namesOf(is)) throw new No('settings: the other card doesn’t keep its settings by name.');
      for (const [a, b] of x.names) {
        const from = has(old.state, a) ? old : codes.length ? null : made.savedAs(e, x.from, (s) => has(s.state(), a));
        if (!has(from?.state, a)) throw new No(`settings: that card has saved nothing by the name ${word(a)}.`);
        const v = from.state[a],
          json = JSON.stringify(v),
          there = has(is, b);
        if (json.length > LARGE)
          throw new No(`settings: ${word(a)} is too large to show before a yes, so only Fran moves it.`);
        size += json.length;
        if (size > ALL)
          throw new No('settings: that’s too much to show before a yes, so suggest fewer, or leave the rest to Fran.');
        if (!there && !knows(code, b))
          throw new No(`settings: the other card’s code has no ${word(b)}, so it wouldn’t know it.`);
        const want = shape ? shape.n?.[b] : there ? shapeOf(is[b]) : null;
        if (want && differs(want, shapeOf(v), !!shape).kinds.length)
          throw new No(`settings: ${word(a)} is of another kind than ${word(b)} in the other card.`);
        const same = there && JSON.stringify(is[b]) === json;
        values[b] = v;
        rows.push({
          name: shown(a, 100),
          as: shown(b, 100),
          ...reads(a, v),
          ...(same ? { same } : there ? { was: reads(b, is[b]).text } : {}),
          ...(from.at && !same ? { at: from.at } : {}),
        });
      }
      const names = Object.keys(values),
        out = goesOut(e, x.to, cardOf);
      lines.push({
        do: 'give',
        from: cardOf(x.from),
        to: cardOf(x.to),
        rows,
        ...(old.had ? { had: true } : {}),
        ...(out ? { out } : {}),
        sums: [values, is].map((s) => pastes.sumOf(s, names)), // of the whole values, for the stamp
      });
      give.push({ from: x.from, to: x.to, values });
    }
    const left = codes.flatMap((c) => {
      const on = made.onCard(e, c.card);
      if (!on || on.id !== c.id || !here(c.card) || shut(c.card) || locked.has(c.card)) return [];
      const { state } = before(e, c.card, codes),
        moved = new Set(list.filter((x) => x.from === c.card).flatMap((x) => x.names.map(([a]) => a))),
        rows = dropsOf(state, made.get(e, c.id).code)
          .filter((n) => !moved.has(n))
          .map((n) => ({ name: shown(n, 100), text: reads(n, state[n]).text }));
      return rows.length ? [{ ...cardOf(c.card), rows }] : [];
    });
    return { lines, left, give };
  }
  /** Do it, inside whatever takes it back when it fails. Answers what undo needs: [{ id, n, names, sum }]. */
  function put(e, give) {
    const cards = [];
    for (const to of new Set(give.map((g) => g.to))) {
      const values = Object.assign({}, ...give.filter((g) => g.to === to).map((g) => g.values)),
        names = Object.keys(values),
        next = { ...made.card(e, to).state, ...structuredClone(values) },
        r = made.replace(e, to, next, 'claude'); // an agent's, also with Apply: it was shown for this board alone (boards/linked.js)
      if (r.error) throw Object.assign(new No(r.error), { says: true });
      cards.push({ id: to, n: r.n, names, sum: pastes.sumOf(next, names) });
    }
    for (const g of give) pastes.along(e, g.from, [g.to]);
    return cards;
  }
  return { check, plan, put, undo: (e, cards) => pastes.undo(e, { cards }) };
}
