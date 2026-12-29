// Real lamps for a Lights card. They hang on the owner's own computer at home (../client/CONTRACT.md, "Lights"), which decides which
// card, which lamps, how bright and how fast. This passes colours on and keeps none. No client offers it yet, so nothing here does anything so far.
//
// Which cards reach something real is what the computers say: a card allowed there is an offer with that card's id. Agents are kept from
// what leads to those (leadsTo, and lightsKept in desk.js). A card that isn't allowed yet asks at the computer, by the offer called "new".
import { ways } from '../../desk/agents/uses.js';
import { ownId } from '../../desk/boards/nest.js';
import { calledIn } from '../../desk/cards/dress.js';
import { ClientTrouble } from '../system/clients.js';
import { NO_TRAIL } from '../system/trail.js';

const MOST = 8,
  QUIET = 10_000,
  EVERY = 900; // lamps for one card, ms without a word from the page until the lamps are let go, and between two sets of colours

// ---------- what leads to a card ----------
// What says nothing about what a card gives out: where it is and how it looks.
export const LOOKS = new Set([
  'x',
  'y',
  'w',
  'h',
  'fits',
  'collapsed',
  'sockets',
  'folded',
  'column',
  'arrange',
  'folder',
  'icon',
  'colour',
  'edge',
  'edgeColour',
  'open',
  'view',
  'faces',
  'front',
  'names',
  'keeps',
  'title',
  'name',
]);

/** Everything that gets to these cards, near or far, over the boards too: { cards: a Set of ids, says: text that's the same as long as nothing in it changes }.
 *  boards: [{ id, layout }]. A trigger counts, since it can put the lights out. */
export function leadsTo(boards, ids) {
  const panes = boards.flatMap((b) => b.layout.panes.map((p) => ({ p, on: b.id }))),
    at = new Map(panes.map((x) => [x.p.id, x]));
  const cords = boards.flatMap((b) => ways(b.layout)).map((c) => ({ ...c, from: ownId(c.from), to: ownId(c.to) }));
  const cards = new Set(),
    next = [...ids].filter((id) => at.has(id)),
    into = [];
  const add = (id) => {
    if (!cards.has(id)) {
      cards.add(id);
      next.push(id);
    }
  };
  const own = new Set(next);
  while (next.length) {
    const id = next.pop(),
      { p, on } = at.get(id) || {};
    if (!p) continue;
    for (const c of cords)
      if (c.to === id) {
        into.push(JSON.stringify([c.from, c.out, c.to, c.in]));
        add(c.from);
      }
    // What comes in by a board's In card is what the Chain cards that hold it get, and a Chain card gives out what gets to its board's Out cards.
    if (p.app === 'enter') for (const x of panes) if (x.p.app === 'chain' && x.p.board === on) add(x.p.id);
    if (p.app === 'chain') for (const x of panes) if (x.p.app === 'leave' && x.on === p.board) add(x.p.id);
  }
  const plain = ({ p }) =>
    JSON.stringify(
      Object.entries(p)
        .filter(([k]) => !LOOKS.has(k))
        .sort(([a], [b]) => (a < b ? -1 : 1)),
    );
  return {
    cards,
    says:
      [...new Set(into)].sort().join() +
      [...new Set([...own, ...cards])]
        .sort()
        .map((id) => (at.has(id) ? plain(at.get(id)) : ''))
        .join(),
  };
}
/** What the computer shows beside its question about a lamp: what gets to that card. Answers feeds(email, card): [{ app, name, agent, used }]. */
export const feedsOf =
  ({ desk, made, opened }) =>
  (email, id) => {
    const boards = desk.list(email),
      { cards } = leadsTo(boards, [id]),
      open = new Set(opened(email));
    return boards
      .flatMap((b) => b.layout.panes)
      .filter((x) => cards.has(x.id))
      .map((x) => {
        const a = x.made && made.get(email, x.made);
        return {
          app: x.app,
          name: String(calledIn(x) || a?.name || '').slice(0, 60),
          agent: a?.by === 'claude' || !!a?.given,
          used: x.app !== 'slider' && open.has(x.id),
        };
      });
  };

/** Why an agent may not make this change, or ''. ids: the cards with real lights. */
export const lightsKept = (was, next, ids) =>
  ids.size && leadsTo(was, ids).says !== leadsTo(next, ids).says
    ? 'That leads to a card with real lamps or a real strip, so only Fran can change it, on the desk.'
    : '';

// ---------- the lamps ----------
/** A set of colours from the page, made safe, or null: { "<lamp>": [r, g, b] }, each 0 to 1. on: the lamps there are. */
function coloursOf(all, on) {
  if (!all || typeof all !== 'object' || Array.isArray(all)) return null;
  const lamps = Object.entries(all).filter(([id]) => on.has(id));
  if (
    !lamps.length ||
    !lamps.every(
      ([, c]) => Array.isArray(c) && c.length === 3 && c.every((v) => Number.isFinite(v) && v >= 0 && v <= 1),
    )
  )
    return null;
  return Object.fromEntries(lamps.map(([id, c]) => [id, c.map((v) => Math.round(v * 1000) / 1000)]));
}

/** Which cards reach something real, lamps or a strip (strip.js), as this person's computers say. */
export function makeReal({ db, clients }) {
  /** What the computers offer to light with. engine: 'light' for lamps, 'strip' for an LED strip. pc: the computer. card: whose card it's for, or 'new'. */
  const offers = (email, engine) =>
    clients
      .list(email, engine)
      .filter((o) => !o.id.startsWith('any/'))
      .map((o) => ({ ...o, pc: o.id.slice(0, o.id.indexOf('/')), card: o.id.slice(o.id.indexOf('/') + 1) }));
  // Once a card was allowed at home it counts as real until they say otherwise here, also while that computer is off or was removed: or an
  // agent could change its cords in the meantime.
  db.exec('CREATE TABLE IF NOT EXISTS desk_lit (email TEXT NOT NULL, card TEXT NOT NULL, PRIMARY KEY (email, card))');
  const q = {
    all: db.prepare('SELECT card FROM desk_lit WHERE email = ?'),
    add: db.prepare('INSERT OR IGNORE INTO desk_lit (email, card) VALUES (?, ?)'),
    drop: db.prepare('DELETE FROM desk_lit WHERE email = ? AND card = ?'),
  };
  const allowed = (email) =>
    new Set(
      ['light', 'strip']
        .flatMap((engine) => offers(email, engine))
        .map((o) => o.card)
        .filter((c) => c !== 'new'),
    );
  /** The cards with something real. */
  function real(email) {
    const e = String(email).toLowerCase(),
      all = new Set(q.all.all(e).map((r) => r.card));
    for (const c of allowed(e))
      if (!all.has(c)) {
        q.add.run(e, c);
        all.add(c);
      }
    return all;
  }
  /** Not real any more. Answers whether it could: a card that is still allowed at a computer stays. */
  const forget = (email, card) => {
    if (allowed(email).has(card)) return false;
    q.drop.run(String(email).toLowerCase(), card);
    return true;
  };
  /** What a card can start: what was allowed for it, or else asking for it. */
  const there = (email, engine, card) => {
    const on = offers(email, engine).filter((o) => o.on);
    return on.find((o) => o.card === card) || on.find((o) => o.card === 'new') || null;
  };
  /** The name of a computer that's there and has some, but where someone stopped them: it offers them as switched off. Only someone there lets them go on. */
  const stopped = (email, engine) => {
    const all = offers(email, engine);
    return all.some((o) => o.on)
      ? ''
      : clients.computers(email).find((c) => c.on && all.some((o) => o.pc === c.id))?.name || '';
  };
  const nameOf = (email, pc) => clients.computers(email).find((c) => c.id === pc)?.name || 'your computer';
  /** What a card says before anything is on. */
  const base = (email, engine, card) => {
    const at = there(email, engine, card),
      shut = at ? '' : stopped(email, engine);
    return {
      status: 200,
      can: !!at,
      on: at ? nameOf(email, at.pc) : '',
      note: '',
      ...(shut ? { stopped: shut } : {}),
      ...(real(email).has(card) ? { real: true, ...(allowed(email).has(card) ? {} : { old: true }) } : {}),
    };
  };
  return { real, forget, there, nameOf, base };
}

/** clients: clients.js. cardOf(email, id): { name, board } of a Lights card on one of their own saved boards, or null. feeds(email, id): the names of the
 *  cards that lead to it, each { app, name, agent: made by an AI, used: agents can use it }, for them to see before they say yes at home. */
export function makeRoomLights({
  db,
  clients,
  cardOf,
  feeds = () => [],
  trail = NO_TRAIL,
  now = Date.now,
  quiet = QUIET,
  home = makeReal({ db, clients }),
}) {
  const held = new Map(); // email → the one card and page that has the lamps: { card, by, state, lamps, line, note, heard, sent }
  const { real, nameOf } = home,
    there = (email, card) => home.there(email, 'light', card);

  function letGo(email, h, note = '') {
    if (held.get(email) !== h || h.state === 'off') return;
    const line = h.line;
    if (line) trail.tell({ do: 'lights-stopped', who: email, computer: h.pc, card: h.card });
    Object.assign(h, { state: 'off', line: null, lamps: new Map(), note });
    line?.close();
  }
  async function start(email, h, at, card) {
    const mine = () => held.get(email) === h && h.state !== 'off';
    try {
      const line = await clients.live(
        email,
        at.id,
        { card: h.card, name: card.name, board: card.board },
        {
          engine: 'light',
          card: h.card,
          onAsks: () => {
            if (mine()) h.state = 'asking';
          },
          onEvent: (e) => {
            if (!mine() || e.kind !== 'lamp' || !/^[\w-]{1,40}$/.test(e.text)) return;
            if (e.why === 'on') {
              if (h.lamps.size < MOST) h.lamps.set(e.text, true);
            } else h.lamps.delete(e.text);
          },
          onEnd: (message) => {
            if (!mine()) return;
            h.line = null;
            trail.tell({ do: 'lights-stopped', who: email, computer: h.pc, card: h.card });
            Object.assign(h, {
              state: 'off',
              lamps: new Map(),
              note: message || (h.night ? 'Good night.' : 'The lamps are back to how they were.'),
            });
          },
        },
      );
      if (!mine()) {
        line.close();
        return;
      }
      Object.assign(h, { state: 'on', line });
      trail.tell({ do: 'lights-started', who: email, computer: h.pc, card: h.card });
    } catch (e) {
      if (!(e instanceof ClientTrouble)) console.error('lights:', String(e?.message || e).slice(0, 300));
      if (mine())
        Object.assign(h, {
          state: 'off',
          note: e instanceof ClientTrouble ? e.message : 'The lamps didn’t start. Try again.',
        });
    }
  }

  /** What the card shows: { can: there's a computer with lamps, on: its name, state: 'off', 'starting', 'asking', 'on', 'night' or 'away', lamps: ids, note,
   *  stopped: the computer where someone stopped the lights,
   *  real: it was allowed at home, old: and isn't offered there now, from: while someone is asked at home, what leads to it }. */
  function told(email, card, by) {
    const h = held.get(email),
      base = { ...home.base(email, 'light', card), lamps: [] };
    if (!h || (h.state === 'off' && (h.card !== card || h.by !== by))) return { ...base, state: 'off' };
    if (h.card !== card || h.by !== by)
      return {
        ...base,
        state: 'away',
        note: h.card === card ? 'Another device drives the lamps from this card.' : 'Another card drives the lamps.',
      };
    return {
      ...base,
      on: h.pc ? nameOf(email, h.pc) : base.on,
      state: h.night && h.state === 'on' ? 'night' : h.state,
      lamps: [...h.lamps.keys()],
      note: h.note,
      ...(h.state === 'asking' ? { from: feeds(email, card).slice(0, 40) } : {}),
    };
  }
  /** From the page: { do: 'look', 'start' (they pressed it), 'colours' (lamps), 'night', 'stop' or 'forget' (a pretend room again), by: which page, as it says itself }. */
  function act(email, card, b) {
    const by = String(b?.by || '').slice(0, 64),
      h = held.get(email),
      mine = h && h.card === card && h.by === by && h.state !== 'off';
    tidy();
    if (!by) return { status: 400, error: 'That isn’t something a Lights card does.' };
    if (b.do === 'forget') {
      if (!home.forget(email, card))
        return { status: 409, error: 'Take the card off the list at that computer first.' };
    } else if (b.do === 'start') {
      if (held.get(email) && held.get(email).state !== 'off') return told(email, card, by);
      const at = there(email, card),
        on = cardOf(email, card);
      if (!on) return { status: 404, error: 'That card isn’t on one of your boards yet. Try again in a moment.' };
      if (!at) return { status: 409, error: 'The computer with your lamps isn’t there just now.' };
      const next = {
        card,
        by,
        pc: at.pc,
        state: 'starting',
        lamps: new Map(),
        line: null,
        note: '',
        heard: now(),
        sent: -Infinity,
        night: false,
      };
      held.set(email, next);
      start(email, next, at, on);
    } else if (mine) {
      h.heard = now();
      if (b.do === 'stop') letGo(email, h);
      else if (b.do === 'night') {
        if (h.line && !h.night) {
          h.night = true;
          h.line.do({ type: 'end', how: 'night' });
        }
      } else if (b.do === 'colours' && h.line && !h.night && h.lamps.size) {
        const lamps = coloursOf(b.lamps, h.lamps);
        if (!lamps) return { status: 400, error: 'Those aren’t colours for your lamps.' };
        if (now() - h.sent >= EVERY) {
          h.sent = now();
          h.line.do({ type: 'light', lamps });
        }
      }
    }
    return told(email, card, by);
  }
  /** A page that closed says nothing any more: the lamps go back. A good night goes on by itself, at home. */
  function tidy() {
    for (const [email, h] of held) {
      if (h.state !== 'off' && now() - h.heard > (h.state === 'on' ? quiet : 6 * quiet))
        letGo(email, h, 'The card was closed, so the lamps went back.');
      if (h.state === 'off' && now() - h.heard > 60 * quiet) held.delete(email);
    }
  }
  const timer = setInterval(tidy, Math.min(quiet, 3000));
  timer.unref();
  return {
    act,
    real,
    heard: real,
    tidy,
    close: () => {
      clearInterval(timer);
      for (const [email, h] of held) letGo(email, h);
      held.clear();
    },
  };
}
