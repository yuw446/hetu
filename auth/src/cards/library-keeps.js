// The settings of cards that go into the library (library.js): the page asks which of them a new card from there begins with, and nothing goes in that it
// didn't show. The rules by name are those of "Paste settings" (desk/custom/paste-names.js, desk/boards/paste-rules.js).
//
// - One of Hetu's own cards is one row, all its settings or none. Without them it's as a new card.
// - A custom card has a row for each name it saved, since Hetu can't tell a slider from a text there. A sensitive one has none: what it holds stays in it.
// - That a card's content is from outside is kept with it and said of each new card, as for a copy (boards/copies.js). What keeps it from agents is library-marks.js's.
import { joined, namesOf, told } from '../../desk/custom/paste-names.js';
import { tweaksOf } from '../../desk/boards/paste-rules.js';
import { misfit, misfitWords, statedIn } from '../../desk/custom/schema.js';

/** Names under which a card may keep something secret. */
const SECRET = /token|secret|passw|passcode|credential|api_?-?key/i;
/** What a setting of Hetu's own cards is called, where its name in the layout doesn't say it. */
const CALLED = {
  'wave.value': 'speed',
  flip: 'inverted',
  who: 'answered by',
  by: 'decided by',
  hurry: 'speed',
  fine: 'quality',
  evolve: 'evolves',
  tz: 'time zone',
  lang: 'language',
};

export function makeKeeps({ desk, made, uses = null }) {
  /** What a custom card saved, unless that stays in it: undefined then, and null when there's nothing. */
  const stateOf = (e, p, locked) => (locked.has(p.id) ? undefined : made.card(e, p.id).state);
  /** What's asked, one row for each: { card, name, text, size, why, comes, own? }. name '' stands for all of it. */
  function rows(e, panes) {
    const locked = new Set(desk.locks.list(e)),
      marks = desk.marksOf(e),
      out = [];
    for (const p of panes) {
      if (p.app !== 'made') {
        const names = tweaksOf(p),
          text = names.map((k) => `${CALLED[`${p.app}.${k}`] || CALLED[k] || k} ${told(k, p[k]).text}`).join(', ');
        if (names.length) out.push({ card: p.id, name: '', own: true, text, size: text.length, why: '', comes: 1 });
        continue;
      }
      const state = stateOf(e, p, locked);
      if (state === null || state === undefined) continue;
      const closed = Object.keys(marks(p)).some((k) => k !== 'filmed'), // that's only about how it looks
        all = namesOf(state);
      for (const name of all || ['']) {
        const t = told(name, all ? state[name] : state),
          why = t.why || (SECRET.test(name) ? 'secret' : closed ? 'private' : all ? '' : 'whole');
        out.push({ card: p.id, name, ...t, why, comes: 1 });
      }
    }
    return out;
  }
  /** keep: what they ticked, as [card, name]. Answers { states: { card: { state, kind, outside? } }, fresh: the ids of Hetu's own cards that go in as new }, or { error }. */
  function chosen(e, panes, keep) {
    const out = { states: {}, fresh: new Set() };
    if (!Array.isArray(keep)) return out;
    const locked = new Set(desk.locks.list(e)),
      asked = new Map();
    for (const k of keep) {
      if (!Array.isArray(k)) continue;
      const card = String(k[0]);
      if (!asked.has(card)) asked.set(card, new Set());
      asked.get(card).add(String(k[1]));
    }
    for (const p of panes) {
      const names = asked.get(p.id);
      if (p.app !== 'made') {
        if (!names && tweaksOf(p).length) out.fresh.add(p.id);
        continue;
      }
      const was = names && stateOf(e, p, locked);
      if (was === null || was === undefined) continue;
      const all = namesOf(was),
        some = all?.filter((n) => names.has(n));
      if (all ? !some.length : !names.has('')) continue;
      const state = all ? joined(was, null, some) : was,
        kind = made.kindSaved(e, p.id),
        a = made.get(e, p.made),
        stated = a && statedIn(a.code),
        no = misfit(stated, state, kind);
      // Its code said what it can't do without: a new card would begin with a problem.
      if (no && !misfit(stated, was, kind))
        return {
          error: `“${p.title || a.name}” can’t begin with only these: ${misfitWords(no)}. Tick that too, or none of its settings.`,
        };
      out.states[p.id] = { state, kind, ...(uses?.outside(e, p.id) ? { outside: true } : {}) };
    }
    return out;
  }
  /** Give a new card what was kept, before its board is saved. */
  function give(e, card, { state, kind, outside }) {
    made.begin(e, card, state, kind);
    if (outside) uses?.mark(e, card);
  }
  return { rows, chosen, give };
}
