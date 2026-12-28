// A card marked as Live (locks.js), or one that sends out by itself, isn't fed anything new by an agent without Fran's yes to exactly that. This is
// about changes: what leads to such a card, near or far, over the boards too. Using one is asked about in uses.js.
//
// - An agent's change to a board comes past here before it's saved (layout, from desk.change), and so does a prompt (prompt). One that leads to a
//   Live card is refused, and the agent can ask about it with access_ask. After a yes it makes the same call again.
// - What's asked is worked out by Hetu from the boards before and after, and never from the agent's words. All of it is shown whole: what's new,
//   and what's there today. The yes is for just that, and ends when anything that leads there has changed (covers in access.js).
// - Words and values want a press. A new cord, a new card and any other setting want the fresh check.
// - What can't be shown that way isn't asked, only refused: new code (reaches in made.js), a style, a clip, and a note's words, which are refused by
//   the notes' own service (held-notes.js).
// - Nothing is sent by a change. The steps Fran laid out and the timers Fran started go on after it, with no question.
import { holdsFile } from '../../desk/cards/open-rules.js';
import { leadsTo, LOOKS } from '../cards/lights.js';
import { isItemCard } from '../../desk/cards/items-rules.js';
import { joined } from '../../desk/boards/nest.js';
import { hostsAsked } from '../../desk/cards/api-rules.js';
import { LONGEST } from './asks.js';

const MINUTE = 60_000,
  DAY = 24 * 60 * MINUTE;
/** What a card holds as a plain value, so that before and after say all there is to say. */
const VALUES = new Set(['value', 'text']);
/** Kinds whose words, rows or files are kept beside the board, where this can't show them. So is whatever holds a note (piece). */
const UNSEEN = new Set(['style', 'shot', 'pd', 'flyer', 'records', 'inventory', 'notes', 'guide', 'file', 'apppage']);
const hidden = (p) => UNSEEN.has(p.app) || !!p.piece || holdsFile(p) || isItemCard(p);
const text = (v) => (v === undefined ? '' : typeof v === 'string' ? v : JSON.stringify(v));
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

/** What a card has to give besides its settings: { saved: what a custom card's code saved, as text, outs: what it gave out last, by outlet }. An AI card's
 *  answer is its only one. null: it's a picture, which can't be shown. */
export const givesOf = (made, ai) => (email, p) => {
  if (p.made) {
    const { state, outs } = made.card(email, p.id);
    return { saved: state === null ? '' : JSON.stringify(state), outs };
  }
  const last = ai()?.answerOf?.(email, p.id);
  return { outs: last ? { '': p.app === 'paint' ? null : last } : {} };
};

/** kind: from makeAsks. access: access.js, whose tool these questions go by. art(email, id): a custom artifact, with its code. ai, sends: what keeps
 *  the cards' prompts, and the addresses of Send webhook cards; both come later, and may be null. gives: from givesOf. */
export function makeLiveAsks({
  db,
  kind,
  desk,
  access,
  art = () => null,
  ai = () => null,
  sends = () => null,
  gives = () => ({ outs: {} }),
}) {
  const low = (email) => String(email).toLowerCase(),
    { covers, called } = access,
    asks = (e) => ai()?.asks(e) ?? new Map(),
    hosts = (e, p) =>
      p.app === 'api'
        ? hostsAsked(p)
        : p.app === 'send'
          ? [sends()?.info(e, p.id)?.host].filter(Boolean)
          : (p.made && art(e, p.made)?.hosts) || [],
    today = new Map(); // what the fields of a question have today. In memory, as what they'd get is (asks.js)
  let call = null; // the agent's call that's under way: { who, conn, boards, prompts }. It's one step, so there is one at most.

  const paneIn = (boards, id) => boards.flatMap((b) => b.layout.panes).find((p) => p.id === id);
  const names = (e, boards, ids) => ids.map((id) => called(e, paneIn(boards, id))).join(', ');
  const onlyHers = (e, boards, live) =>
    `This leads to ${names(e, boards, live)}, which is Live, so only Fran makes this change, on the desk. Nothing was changed.`;
  /** What a yes was for, as it is now. Within a call that's as it was before the call changed anything. */
  function words(e, want, input) {
    const boards = call?.boards || desk.list(e),
      lives = desk.locks.lives(e),
      ids = want.live.filter((id) => lives.has(id) && paneIn(boards, id));
    if (ids.length < want.live.length || want.cards.some((id) => !paneIn(boards, id))) return null;
    const to = [...new Set(ids.flatMap((id) => hosts(e, paneIn(boards, id))))];
    return {
      stamp: covers(e, joined(boards, true), [...want.live, ...want.cards], call?.prompts || asks(e)),
      asks: `Change what ${names(e, boards, ids)} gets?`,
      does: `The change sends nothing by itself. ${to.length ? `What comes out of it later goes to ${to.join(', ')}, outside Hetu. ` : ''}Your own steps and timers use it from then on, without asking again.`,
      was: today.get(JSON.stringify([want, input])),
    };
  }
  const shape = {
    words,
    waits: DAY,
    lasts: 5 * MINUTE,
    noFor: 10 * MINUTE,
    most: 5,
    each: 2,
    anHour: 10,
    signOut: 'ends',
    input: true,
    longest: LONGEST,
    same: ({ live, cards }) => ({ live, cards }),
  };
  const kinds = {
    live: kind({ ...shape, name: 'live', table: 'desk_live_asks', check: 'press' }),
    livecord: kind({ ...shape, name: 'livecord', table: 'desk_live_cords', check: 'fresh' }),
  };

  /** The refusal for these fields, or null when Fran said yes to just this, which uses that up. */
  function need(e, { fields, had, fresh, cards, live }, boards) {
    const error = `This leads to ${names(e, boards, live)}, which is Live: Fran has to say yes to each change to what it gets. Nothing was changed.`;
    if (!fields) return { error: `${error} This kind of change is only Fran’s to make, on the desk.` };
    const want = { rule: fresh ? 'livecord' : 'live', cards: [...cards].sort(), live: [...live].sort() },
      input = Object.fromEntries(fields);
    call.boards ||= boards;
    call.prompts ||= new Map(asks(e));
    if (kinds[want.rule].use(e, call.conn, want, input)) return null;
    if (today.size > 200) today.clear();
    today.set(JSON.stringify([want, input]), Object.fromEntries(had));
    return { error, want: { ...want, input } };
  }

  /** What's different in what leads to a Live card: { fields, had, fresh, cards, live }, or null for nothing. fields null: it can't be shown. */
  function between(e, was, next) {
    const lives = desk.locks.lives(e),
      before = new Map(was.flatMap((b) => b.layout.panes.map((p) => [p.id, p]))),
      // A card that waits for Start is no change to what it is.
      after = next.map((b) => ({
        ...b,
        layout: {
          ...b.layout,
          panes: b.layout.panes.map((p) => {
            const { wait, ...rest } = p,
              old = before.get(p.id);
            return wait && old ? { ...rest, ...(old.wait ? { wait: old.wait } : {}) } : p;
          }),
        },
      })),
      then = new Map(after.flatMap((b) => b.layout.panes.map((p) => [p.id, p])));
    // One that comes new has nowhere to send to until Fran gives it an address.
    const touched = [...lives].filter((id) => before.has(id) && leadsTo(was, [id]).says !== leadsTo(after, [id]).says);
    if (!touched.length) return null;
    const [a, z] = [was, after].map((l) => leadsTo(l, touched).cards),
      ids = [...new Set([...touched, ...a, ...z])],
      fields = new Map(),
      had = new Map(),
      cards = new Set();
    let fresh = false,
      unseen = false;
    const put = (field, value, old) => {
      let f = field;
      for (let n = 2; fields.has(f); n++) f = `${field} (${n})`;
      fields.set(f, text(value));
      if (old !== undefined) had.set(f, text(old));
    };
    // Cards of one name are told apart by their board, and there by their place among them.
    const all = [...after, ...was].flatMap((b) => b.layout.panes.map((p) => ({ p, b }))),
      calls = new Map(all.map(({ p, b }) => [p.id, { is: called(e, then.get(p.id) || p), b }]));
    const name = (id) => {
      const x = calls.get(id);
      if (!x) return 'a card';
      const same = [...calls].filter(([, y]) => y.is === x.is),
        here = same.filter(([, y]) => y.b.id === x.b.id);
      if (same.length < 2) return x.is;
      return `${x.is} on “${x.b.name}”${here.length > 1 ? `, number ${here.findIndex(([k]) => k === id) + 1} there` : ''}`;
    };
    /** A setting as it's shown: a board by its name. */
    const says = (k, v) =>
      k === 'board' && v ? `“${[...after, ...was].find((b) => b.id === v)?.name ?? 'a board'}”` : v;
    const settings = (p) =>
      Object.entries(p)
        .filter(([k]) => !LOOKS.has(k) && !['id', 'made', 'wait'].includes(k))
        .map(([k, v]) => [k, says(k, v)])
        .sort(([x], [y]) => (x < y ? -1 : 1));
    // All there is to a card that didn't lead there before, whether it's new or was on a board already: an agent may have written it a moment ago.
    const whole = (id, p) => {
      const is = before.has(id) ? 'card that newly leads here,' : 'new card',
        prompt = asks(e).get(id),
        code = p.made && art(e, p.made)?.code;
      unseen ||= hidden(p);
      put(`${is[0].toUpperCase()}${is.slice(1)} ${name(id)}`, JSON.stringify(Object.fromEntries(settings(p))));
      if (prompt) put(`Prompt of the ${is} ${name(id)}`, prompt);
      if (code) put(`Code of the ${is} ${name(id)}`, code);
      const { saved, outs } = gives(e, p);
      // Its code may do no more than pass on what it saved before.
      if (saved) put(`What the ${is} ${name(id)} has saved`, saved);
      // What it gave out last goes on with the next run.
      for (const [out, words] of Object.entries(outs))
        if (words === null) unseen = true;
        else if (words) put(`What the ${is} ${name(id)} gives now${out ? `, ${out}` : ''}`, words);
    };
    for (const id of ids) {
      const old = before.get(id),
        now = then.get(id);
      if (old && !now) {
        put('Taken off the board', name(id));
        fresh = true;
        cards.add(id);
      } else if (now && (!old || (!a.has(id) && !touched.includes(id)))) {
        whole(id, now);
        fresh = true;
        if (old) cards.add(id);
      } else if (now)
        for (const k of new Set([...Object.keys(old), ...Object.keys(now)]))
          if (!LOOKS.has(k) && !same(old[k], now[k])) {
            unseen ||= k === 'piece' || k === 'made';
            put(`${k} of ${name(id)}`, says(k, now[k]), says(k, old[k]) ?? '');
            fresh ||= !VALUES.has(k) || touched.includes(id);
            cards.add(id);
          }
    }
    const cords = (boards) =>
        new Map(
          boards
            .flatMap((b) => b.layout.cables)
            .filter((c) => ids.includes(c.to.split('.').at(-1)) || ids.includes(c.to.split('.')[0]))
            .map((c) => [JSON.stringify([c.from, c.out, c.to, c.in, c.nth, c.as, c.style]), c]),
        ),
      [c0, c1] = [cords(was), cords(after)],
      line = (c) =>
        `${name(c.from.split('.').at(-1))}, ${c.out} → ${name(c.to.split('.').at(-1))}, ${c.in}${c.nth ? `, number ${c.nth} there` : ''}${c.as ? `, as ${c.as}` : ''}${c.style ? ', only its style' : ''}`;
    for (const [word, some, others] of [
      ['New cords', c1, c0],
      ['Cords taken out', c0, c1],
    ]) {
      const list = [...some].filter(([k]) => !others.has(k)).map(([, c]) => c);
      if (!list.length) continue;
      put(word, list.map(line).sort().join('\n'));
      fresh = true;
      for (const c of list) for (const end of [c.from, c.to]) if (before.has(end)) cards.add(end);
    }
    return {
      fields: unseen || !fields.size ? null : fields,
      had,
      fresh,
      cards,
      live: touched,
    };
  }

  /** An agent's board, about to be saved. was, next: all the boards as they are and as they'd be. save(): saves it. asked: this is Fran's own, or a use Fran
   *  said yes to (uses.js). A change that comes from anywhere else, outside an agent's call, is refused. Answers what save does, or { status, error, want }. */
  function layout(email, was, next, save, asked = false) {
    const e = low(email),
      mine = call?.who === e;
    if (!mine && asked) return save();
    const x = between(e, was, next);
    if (!x) return save();
    if (!mine) return { status: 400, error: onlyHers(e, was, x.live) };
    // Used up in the same step as the save, or not at all.
    db.exec('SAVEPOINT live');
    try {
      const no = need(e, x, was),
        r = no ? { status: 400, ...no } : save();
      db.exec(r.status === 200 ? 'RELEASE live' : 'ROLLBACK TO live; RELEASE live');
      return r;
    } catch (err) {
      db.exec('ROLLBACK TO live; RELEASE live');
      throw err;
    }
  }
  /** The Live cards that this card is or leads to. */
  function ahead(email, card) {
    const e = low(email),
      boards = desk.list(e);
    return [...desk.locks.lives(e)].filter(
      (id) => paneIn(boards, id) && (id === card || leadsTo(boards, [id]).cards.has(card)),
    );
  }
  /** An agent's new prompt for a card, before it's saved. Answers { error, want } or null. */
  function prompt(email, card, words) {
    const e = low(email),
      boards = desk.list(e),
      p = paneIn(boards, card),
      live = p ? ahead(e, card) : [],
      old = asks(e).get(card) || '';
    if (!live.length || words === old) return null;
    if (call?.who !== e) return { error: onlyHers(e, boards, live) };
    const field = `Prompt of ${called(e, p)}`;
    return need(
      e,
      { fields: new Map([[field, words]]), had: new Map([[field, old]]), fresh: false, cards: [card], live },
      boards,
    );
  }
  /** What an agent hears that would change something this can't show, or ''. */
  const only = (email, cards) => {
    const live = [...new Set(cards.flatMap((id) => ahead(email, id)))];
    return live.length ? onlyHers(low(email), desk.list(email), live) : '';
  };
  /** The same for new code of a custom card, on any board that's open. */
  const code = (email, made) =>
    only(
      email,
      desk.list(low(email)).flatMap((b) => b.layout.panes.filter((p) => p.made === made).map((p) => p.id)),
    );

  /** Do an agent's call. What it changes comes past here while it runs. */
  function during(email, conn, fn) {
    if (call) return fn();
    call = { who: low(email), conn: String(conn || ''), boards: null, prompts: null };
    let ok = false;
    try {
      const r = fn();
      ok = true;
      return r;
    } finally {
      call = null;
      for (const k of Object.values(kinds)) k.saved(ok);
    }
  }
  desk.fedBy(layout);
  for (const [rule, k] of Object.entries(kinds)) access.also(rule, { ...k, words });
  return (access.live = { during, prompt, only, code });
}
