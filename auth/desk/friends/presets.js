// "See all" and "Edit all" in "Share live…" (friends-window.js): one press for the ticks of every card and note, and for what each friend may do. All of it can still be changed one by one after.
import { levelOfPeople } from '../agents/user-levels.js';

/** Why a card stays out (src/friends/words.js), as the end of "2 …": one card, or several. */
const OUT = {
  ai: ['runs an AI', 'run an AI'],
  site: ['uses another site or a key', 'use another site or a key'],
  private: ['is private', 'are private'],
  kind: ['isn’t possible yet', 'aren’t possible yet'],
  other: ['isn’t ready', 'aren’t ready'],
};
/** What the fold of cards that stay out is called: how many, and why. */
export function outSays(cards) {
  const each = Object.keys(OUT)
      .map((k) => [k, cards.filter((c) => (c.out || 'other') === k).length])
      .filter(([, n]) => n),
    head = cards.length === 1 ? '1 card can’t be shown' : `${cards.length} cards can’t be shown`;
  if (each.length === 1)
    return `${head}: ${cards.length > 1 ? 'they ' : 'it '}${OUT[each[0][0]][cards.length > 1 ? 1 : 0]}`;
  return `${head}: ${each.map(([k, n]) => `${n} ${OUT[k][n > 1 ? 1 : 0]}`).join(', ')}`;
}

/**
 * what: the window's choices, changed here. seen(): the last look. live(): how it stands. less(body): take something away at once. lower(who): this friend, who's in, only looks from now on.
 * together(): turn to Work together. soon(ms): look again.
 */
export function makePresets({ el, what, seen, live, less, lower, together, soon }) {
  let last = '', // which was pressed, for a board where both come to the same
    waits = ''; // pressed before the window had the cards it's about
  const can = () => seen().cards.filter((c) => !c.why),
    notes = () => can().filter((c) => c.note),
    isIn = (who) => !!live()?.people?.some((x) => x.who === who);
  /** What this friend may do as it will be with the next press, or as it stands. */
  function levelOf(who, stands = false) {
    const own = seen().people?.persons.find((x) => x.who === `p:${who}`);
    return (
      (!stands && what.levels?.[who]) || (own?.line ? levelOfPeople(own.may) : seen().chosen.levels?.[who] || 'edit')
    );
  }
  const all = (level) => (what.people || []).every((x) => levelOf(x) === level);
  /** Which of the two it comes to now: 'see', 'edit' or ''. */
  function now() {
    if (!seen() || !can().length || can().some((c) => !c.on)) return '';
    const fits = [
      ...(!notes().some((c) => c.writes) && (!what.together || all('look')) ? ['see'] : []),
      ...(what.together && notes().every((c) => c.writes) && all('edit') ? ['edit'] : []),
    ];
    return fits.includes(last) ? last : fits.at(-1) || '';
  }
  async function choose(kind) {
    last = kind;
    if (kind === 'edit' && !what.together) together();
    if (!seen()) return void (waits = kind);
    // The two ways have other cards (src/friends/kinds.js), so after a change of way it goes by the next look.
    if (!!seen().chosen.together !== !!what.together) {
      waits = kind;
      return soon(0);
    }
    const wrote = notes()
      .filter((c) => c.writes)
      .map((c) => c.id);
    what.cards = can().map((c) => c.id);
    what.writes = kind === 'edit' ? notes().map((c) => c.id) : [];
    if (what.together)
      what.levels = Object.fromEntries((what.people || []).map((x) => [x, kind === 'edit' ? 'edit' : 'look']));
    if (kind === 'see' && live()) {
      // Less counts at once, as with every tick here. More waits for Update.
      if (wrote.length) await less({ writes: wrote });
      if (what.together) for (const who of what.people || []) if (isIn(who)) await lower(who);
    }
    soon(0);
  }
  const one = (kind, name, says) =>
    el(
      'label',
      { class: 'show-way' },
      el('input', {
        type: 'radio',
        name: 'show-preset',
        value: kind,
        'data-key': `preset ${kind}`,
        checked: now() === kind,
        onchange: () => choose(kind),
      }),
      el('span', {}, el('b', {}, name), el('small', {}, says)),
    );
  /** Whether this friend, who's in, may do more once Update is pressed. */
  const rises = (who) => what.levels?.[who] === 'edit' && levelOf(who, true) !== 'edit';
  /** What was set and holds by now is no wish any more, so that a level lowered elsewhere isn't raised again by the next Update. */
  function settle() {
    for (const who of Object.keys(what.levels || {}))
      if (isIn(who) && levelOf(who, true) === what.levels[who]) delete what.levels[who];
  }
  return {
    now,
    rises,
    settle,
    /** What was pressed before the cards it's about were here. */
    go() {
      const kind = waits;
      waits = '';
      if (kind) choose(kind);
    },
    row() {
      const n = can().length,
        cards = n === 1 ? '1 card' : `${n} cards`;
      return el(
        'div',
        { class: 'show-ways', role: 'radiogroup', 'aria-label': 'What friends get' },
        one('see', 'See all', `${cards}, to look at.`),
        one('edit', 'Edit all', `${cards}, to edit.`),
      );
    },
  };
}
