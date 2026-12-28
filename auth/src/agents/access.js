// When Hetu refuses an agent something that a yes from Fran could allow, the agent can ask for it (the tool access_ask). The question waits on
// the desk in that AI's row (desk/agents/ais.js). How a question and its yes live is in asks.js; here is what this kind may ask for.
//
// - A refused call has done nothing. Hetu keeps for KEPT what it refused, under a random id, and the agent asks about that id. So what's asked
//   comes from the ids Hetu looked up, in Hetu's words. The agent's own reason stands under it, in quotation marks.
// - RULES has all that can be asked for. Whatever isn't in it stays refused: keys, tools, people's words, real lamps, sensitive cards, shut
//   boards, sites, running code, Start. Those have a yes of their own on the desk, or none.
// - What Fran's own things (rows, items, files) may go to is a list of kinds that keep it here (STAYS). Anything else could send it out, spend
//   something or let an agent read it, so for that Fran plugs the cord in alone. The same holds for what a control could set off.
//   It holds later too: a card that got such things by a yes isn't plugged on to anything else by an agent (byYes in cards/private.js, plugIn in made.js).
// - A yes is for one call, by that connection, within an hour, for these cards, their code and every cord that leads to or from them. When
//   any of that has changed, the question or the yes is gone. It's used up in the same step as the save (whole() in made.js).
// - One question at a time for each AI, MOST for all, A_HOUR an hour. A no lasts an hour for that same thing, whichever AI asks.
// - Only for the owner's own connections.
import { holdsFile } from '../../desk/cards/open-rules.js';
import crypto from 'node:crypto';
import { CONTROL, controlAt, portsOf, refusal, safeControls, withControl } from '../../desk/cords/patch.js';
import { isToolCord } from '../../desk/agents/uses.js';
import { mostOf } from '../../desk/boards/grow-rules.js';
import { cutBy } from '../../desk/boards/move.js';
import { joined } from '../../desk/boards/nest.js';
import { reachOf } from '../../desk/agents/ais-out.js';
import { ASIDE } from './ai-outs.js';
import { LONGEST } from './asks.js';
import { KINDS } from '../custom/kinds.js';
import { calledOf } from '../custom/made.js';
import { plain } from './live.js';

export const MOST = 3,
  A_HOUR = 10,
  MAX_WHY = 200;
const HOUR = 3600_000,
  DAY = 24 * HOUR,
  KEPT = HOUR / 6,
  HELD = 50, // refusals kept at once
  SHOWN = 3; // names in a question about many cards
/** Kinds that hold Fran's own things and give them out. What came to a webhook, a Source card's news and guests' answers aren't Fran's alone. */
const HERS = ['records', 'item', 'items', 'file'];
/** Kinds that keep what they get on the board. */
const STAYS = new Set([
  'made',
  'wave',
  'range',
  'scope',
  'spectrum',
  'osc',
  'env',
  'tone',
  'volume',
  'pads',
  'sample',
  'filter',
  'camera',
]);
/** The cards an agent may ask to put on a board, always empty, how big, and what they're for. */
export const PLACED = {
  happen: { size: [336, 264], does: 'It sets off nothing until you plug it in.' },
  act: { size: [336, 264], does: 'It does nothing until you plug it in.' },
  lights: { size: [480, 384], does: 'It reaches no lamp until you choose one on it.' },
};
const sha = (x) => crypto.createHash('sha256').update(JSON.stringify(x)).digest('hex');
/** Goes in quotation marks, so it has none itself. */
const quoted = (v, max) => `“${plain(plain(v, max).replace(/["“”„‟«»]/g, ' '), max)}”`;
/** What a kind of card is called to them. */
const OWN_NAMES = { happen: 'Desk event', act: 'Desk action' };
const kindName = (app) => {
  const s = OWN_NAMES[app] || calledOf(app).replaceAll('_', ' ');
  return s[0].toUpperCase() + s.slice(1);
};
const count = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** art(email, id): a custom artifact, or null, with the stamp of its code and sites. rowsIn(email, card): how many rows a Records card has.
 *  asks(email): Map(card → its prompt). going(email, board, card): whether that card of a chain is at work. kind: from makeAsks. */
export function makeAccess({
  kind,
  desk,
  art = () => null,
  rowsIn = () => 0,
  asks = () => new Map(),
  going = () => false,
  now = Date.now,
}) {
  const low = (email) => String(email).toLowerCase(),
    refusals = new Map(); // id → { who, conn, want, at }

  // ---------- what may be asked ----------
  const boardOf = (e, id) => (desk.shutTo(e, id) ? null : desk.list(e).find((b) => b.id === id));
  const name = (p) => quoted(p.name || p.title || kindName(p.app), 40);
  const kindOf = (e, p) => {
    if (p.app !== 'made') return kindName(p.app);
    const a = art(e, p.made);
    return `a custom card ${a?.given ? 'someone else wrote' : a?.by === 'you' ? 'you wrote' : 'an AI wrote'}`;
  };
  /** Its name, and what it is where the name doesn't say so. */
  const called = (e, p, more = '') => {
    const is = [kindOf(e, p), more].filter((x) => x && `“${x}”` !== name(p)).join(', ');
    return is ? `${name(p)} (${is})` : name(p);
  };
  /** Everything a yes was for: these cards and all that's joined to them by cords, near or far, as they are and with their code and prompts. */
  function covers(e, boards, ids, prompts = asks(e)) {
    const at = new Map(boards.flatMap((b) => b.layout.panes.map((p) => [p.id, { b, p }]))),
      found = new Set(),
      next = [...ids];
    while (next.length) {
      const id = next.pop(),
        x = at.get(id);
      if (!x || found.has(id)) continue;
      found.add(id);
      for (const b of boards)
        for (const c of b.layout.cables) {
          if (c.from === id) next.push(c.to);
          if (c.to === id) next.push(c.from);
        }
      for (const { b, p } of at.values())
        if ((p.board && p.board === x.b.id) || (x.p.board && x.p.board === b.id)) next.push(p.id);
    }
    return sha(
      [...found].sort().map((id) => {
        const { b, p } = at.get(id);
        return [
          id,
          b.id,
          Object.entries(p)
            .filter(([k]) => !ASIDE.has(k) && k !== 'controls')
            .sort(([a], [z]) => (a < z ? -1 : 1)),
          p.made ? (art(e, p.made)?.stamp ?? null) : '',
          prompts.get(id) || '',
          boards
            .flatMap((y) => y.layout.cables)
            .filter((c) => c.from === id || c.to === id)
            .map((c) => [c.from, c.out, c.to, c.in].join(' '))
            .sort(),
        ];
      }),
    );
  }
  /** What a cord would lead to, with nothing else counted that the first card gives already: the cards after it, or null when it could leave the desk, cost something or do something. */
  function after(e, b, layout, cord) {
    const alone = {
        id: b.id,
        layout: {
          ...layout,
          cables: [...layout.cables.filter((c) => c.from !== cord.from), cord],
        },
      },
      boards = joined(desk.list(e).map((x) => (x.id === b.id ? { ...x, ...alone } : x))),
      hosts = (p) => (p.made && art(e, p.made)?.hosts) || [],
      { need, cards } = reachOf(boards, cord.from, [cord.out], hosts, () => true),
      lamps = desk.lampsFrom(e);
    const stays = ({ board, pane: p }) =>
      STAYS.has(p.app) &&
      !p.api &&
      !lamps.has(p.id) &&
      !desk.locks.agent(e, p.id) &&
      !(p.app === 'made' && (!art(e, p.made) || art(e, p.made).held)) &&
      !board.layout.cables.some((c) => (c.from === p.id || c.to === p.id) && isToolCord(board.layout, c));
    return !need.length && cards.every(stays) ? cards.map((x) => x.pane) : null;
  }

  const RULES = {
    /** Put an empty card on a board that agents don't add. */
    place(e, { board, kind }) {
      const b = Object.hasOwn(PLACED, kind) && boardOf(e, board);
      return (
        b && {
          stamp: sha([board, kind]),
          asks: `Put an empty ${kindName(kind)} card on ${quoted(b.name, 40)}?`,
          does: PLACED[kind].does,
        }
      );
    },
    /** Take a built-in card off a board. */
    remove(e, { board, card }) {
      const b = boardOf(e, board),
        p = b?.layout.panes.find((x) => x.id === card);
      if (
        !p ||
        !Object.hasOwn(KINDS, p.app) ||
        p.app === 'made' ||
        p.on ||
        desk.locks.agent(e, card) ||
        desk.lampsFrom(e).has(card) ||
        going(e, board, card) ||
        (p.app === 'records' && rowsIn(e, card))
      )
        return null;
      const cords = b.layout.cables.filter((c) => c.from === card || c.to === card);
      return {
        stamp: sha([
          Object.entries(p).filter(([k]) => !ASIDE.has(k)),
          cords.map((c) => [c.from, c.out, c.to, c.in].join(' ')).sort(),
        ]),
        asks: `Take ${called(e, p)} off ${quoted(b.name, 40)}${cords.length ? `, with its ${count(cords.length, 'cord')}` : ''}?`,
        does: 'You can bring it back from the board’s closed cards.',
      };
    },
    /** Room for more cards on a full board. Their yes makes it at once, for whoever adds cards there (at). */
    grow(e, { board, most, more = 1 }) {
      const b = boardOf(e, board),
        now = b && mostOf(b.layout);
      return b && now < most && b.layout.panes.length + more > now
        ? {
            stamp: sha([board, now]),
            asks: `Let ${quoted(b.name, 40)} hold ${most} cards?`,
            does: `It holds ${now} and ${b.layout.panes.length >= now ? 'is full' : `has ${b.layout.panes.length}, so ${more} more don’t fit`}. Bigger boards open and move more slowly, most of all with many linked AI cards.`,
            yes: `Hold ${most} cards`,
          }
        : null;
    },
    /** Move cards to another board, all that go along named by their ids (custom/made-carry.js). */
    move(e, { board, to, cards }) {
      const [b, there] = [board, to].map((id) => boardOf(e, id)),
        ids = new Set(cards),
        went = b && b.layout.panes.filter((p) => ids.has(p.id));
      if (!there || went.length !== ids.size || cards.some((id) => desk.locks.agent(e, id))) return null;
      const tops = went.filter((p) => !ids.has(p.folder)),
        cut = cutBy(b.layout, ids).length,
        shown = tops.length > SHOWN + 1 ? tops.slice(0, SHOWN) : tops,
        names = [
          ...shown.map(name),
          ...(shown.length < tops.length ? [count(tops.length - shown.length, 'other')] : []),
        ];
      return {
        stamp: sha([
          board,
          to,
          went.map((p) => Object.entries(p).filter(([k]) => !ASIDE.has(k))),
          b.layout.cables
            .filter((c) => ids.has(c.from) || ids.has(c.to))
            .map((c) => [c.from, c.out, c.to, c.in].join(' '))
            .sort(),
        ]),
        asks: `Move ${went.length === 1 ? called(e, went[0]) : count(went.length, 'card')} from ${quoted(b.name, 40)} to ${quoted(there.name, 40)}?`,
        does:
          (went.length > 1
            ? `${new Intl.ListFormat('en-GB').format(names)}, with what’s in them.`
            : 'It keeps what’s in it.') + (cut ? ` Unplugs ${count(cut, 'cord')} to cards that stay.` : ''),
      };
    },
    /** Plug one cord in: from a card with their things, or into a control. */
    cord(e, { board, cord }) {
      const b = boardOf(e, board),
        [from, to] = [cord.from, cord.to].map((id) => b?.layout.panes.find((p) => p.id === id));
      if (!from || !to || [from, to].some((p) => desk.locks.agent(e, p.id))) return null;
      const hers = HERS.includes(holdsFile(from) ? 'file' : from.app),
        side = controlAt(cord.in);
      if (hers === side) return null; // neither, so it's refused for something else, or both
      const layout = side ? withSide(b.layout, cord) : b.layout;
      if (!layout || refusal(layout, cord)) return null;
      const on = after(e, b, layout, cord);
      if (!on) return null;
      const past = on.length - 1,
        into = side ? ` of ${name(to)}` : ` into ${name(to)}, ${kindOf(e, to)}`,
        what = side
          ? quoted(portsOf(layout.panes.find((p) => p.id === to.id)).in.find((p) => p.name === cord.in).label, 40)
          : '',
        more = past ? `, and so can ${count(past, 'card')} after it` : '';
      return {
        stamp: covers(e, joined(desk.list(e), true), [cord.from, cord.to]),
        asks: side
          ? `Plug ${called(e, from)} into the control ${what}${into}?`
          : `Plug ${called(e, from, from.app === 'records' ? count(rowsIn(e, from.id), 'row') : '')}${into}?`,
        does: side
          ? `It then moves or presses that control by itself.${to.app === 'made' && desk.rowCards(e).has(from.id) ? ' The code of that card can read what comes in there, and that can hold your rows, items or files.' : ''}`
          : `Its code can then read what’s in there${more}. None of these cards sends anything out of Hetu.`,
      };
    },
  };
  const askOf = (e, want) => (Object.hasOwn(RULES, want.rule) && RULES[want.rule](e, want)) || null;
  /** Room on a full board is made by the yes itself, and stays. */
  function roomFor({ rule, board, most }, who) {
    if (rule !== 'grow') return null;
    const g = desk.grow(who, board, most);
    return g.status === 200
      ? { status: 200, said: `It holds ${most} cards now. Tell your AI to try again.` }
      : { status: g.status, error: g.error };
  }
  const own = kind({
    name: 'access',
    table: 'desk_access',
    words: askOf,
    atOnce: roomFor,
    waits: DAY,
    lasts: HOUR,
    noFor: HOUR,
    most: MOST,
    each: 1,
    anHour: A_HOUR,
    check: 'press',
    signOut: 'stays',
  });

  const { use, saved, here } = own;
  own.words = askOf;
  /** Other kinds of question that go by this tool, by their rule (live-asks.js): each { ask, stands, words }. */
  const others = new Map(),
    also = (rule, k) => others.set(rule, k),
    kindFor = (want) => others.get(want.rule) || own;

  // ---------- asking ----------
  /** A tool refused this: { rule, … }. Answers an id the agent can ask about, or ''. */
  function refused(email, conn, { input, ...want }) {
    const who = low(email),
      k = kindFor(want);
    if (!here(who, conn) || !k.words(who, want, input)) return '';
    for (const [k, r] of refusals) if (r.at <= now() - KEPT) refusals.delete(k);
    while (refusals.size >= HELD) refusals.delete(refusals.keys().next().value);
    const id = crypto.randomBytes(9).toString('base64url');
    refusals.set(id, { who, conn, want, input, at: now() });
    return id;
  }
  const no = (message, status = 400) => ({ status, message });
  const NOS = {
    changed: 'That can’t be asked for any more, since the cards changed. Make the call again.',
    'said no': 'Fran said no to that a short while ago. Don’t ask again unless Fran brings it up.',
    busy: 'Fran has a question of yours already. Wait for that answer first: access_ask with asked.',
    long: `That’s too long to ask about: ${LONGEST.toLocaleString('en')} characters at most, since Fran reads all of it.`,
    full: 'As many questions from agents wait for Fran already as may.',
    hour: `Agents asked Fran ${A_HOUR} things like it in the last hour, and that’s as many as they may.`,
  };
  /** The tool: { refusal, why } to ask, { asked } to hear the answer. */
  function tool(email, a = {}, conn = '') {
    const who = low(email);
    if (a.asked !== undefined) {
      const its = [own, ...others.values()].find((k) => k.stands(who, conn, a.asked)),
        r = its?.stands(who, conn, a.asked);
      if (!r) return no('You asked nothing by that id, or it was over a week ago.', 404);
      const asked = String(a.asked);
      if (r.state === 'used' && r.want.rule === 'grow')
        return { status: 200, asked, is: 'allowed', next: 'There’s room now. Make the same call again.' };
      const is = { waits: 'waiting', yes: 'allowed', no: 'not allowed' }[r.state] || r.state;
      return {
        status: 200,
        asked,
        is,
        ...(is === 'allowed'
          ? {
              next: `Make the same call again within ${its === own ? 'the hour' : '5 minutes'}. It’s for that one call.`,
            }
          : {}),
        ...(is === 'gone' ? { next: 'The cards changed, or it’s too old. Make the call again to ask anew.' } : {}),
      };
    }
    const had = refusals.get(String(a.refusal ?? ''));
    if (!had || had.who !== who || had.conn !== conn || had.at <= now() - KEPT || !here(who, conn))
      return no(
        'refusal is the id a tool gave you when it refused a call, in the last 10 minutes. Make that call again for a new one.',
      );
    const why = plain(a.why, MAX_WHY + 1).replace(/["“”„‟«»]/g, '’');
    if (!why || why.length > MAX_WHY)
      return no(`why is needed: what it’s for, in up to ${MAX_WHY} characters. Fran reads it under the question.`);
    const is = kindFor(had.want).ask(who, conn, had.want, { why, input: had.input });
    if (is.no) return no(NOS[is.no], is.no === 'hour' ? 429 : 400);
    refusals.delete(String(a.refusal));
    return {
      status: 200,
      asked: is.id,
      waiting: true,
      message: `Hetu asks Fran: ${is.asks} Nothing is done yet. Fran answers on the desk, from the gold AI icon at the top right, and no tool can answer for Fran. Tell Fran that it waits there. access_ask with asked says how it stands, and once it’s allowed you make the same call again.`,
    };
  }

  /** Whether a cord an agent plugs in, already on this layout, leads only to cards that keep what they get on the desk. */
  const stays = (email, board, layout, cord) => !!after(low(email), { id: board }, layout, cord);
  /** own: own-cards.js, once it's there. */
  return { refused, tool, use, saved, stays, covers, called, also, words: askOf, live: null, own: null };
}

/** The board with the control that a cord goes into among the card's inlets, or null when there's no such control. */
export function withSide(layout, cord) {
  const to = layout.panes.find((p) => p.id === cord.to),
    out = portsOf(layout.panes.find((p) => p.id === cord.from)).out.find((p) => p.name === cord.out);
  if (!to || !out || !CONTROL.test(cord.in)) return null;
  // Only the page knows which controls a custom card has. One it hasn't is a cord that does nothing.
  const [side] = safeControls([{ name: cord.in, type: out.type }], to.app);
  return side ? withControl(layout, to.id, side) : null;
}
