// What Fran sees of their board, for an agent that's helping them with it (board_view, ../../src/boards.js): which board, how far it's zoomed
// in and where, and which cards are in view, in part, behind others, in a closed stack or out of sight. No picture, and no words from a card.
// desk/boards/view.js works it out.
//
// Nothing about it reaches this server until an agent asks: then the page that's in view hears of it with its usual look for changes, and
// answers once. The one exception is when they turn to another window or put the page away, since that's how they get to the agent they'll
// ask. That last view is kept in memory for an hour, the newest one only. With the switch in Settings off (seeView), the page tells
// nothing and what was kept is dropped.
import { nameFor, unread } from './unread.js';

const OPEN = 12_000,
  WAIT = 10_000,
  KEEP = 60 * 60_000; // ms: a page looks every 4 seconds (desk.js)
const CARD = /^[\w-]{1,64}$/,
  MAX = 400,
  LEVELS = ['cards', 'shapes', 'groups', 'boards'],
  FOLDS = ['open', 'essentials', 'bar'],
  SIDES = /^(?:above|below)?(?:-?(?:left|right))?$/;
const LOOKS = {
  cards: 'cards',
  shapes: 'zoomed out: each card is a plain shape with its icon and name',
  groups: 'zoomed far out: only groups of cards and their names',
  boards: 'zoomed out past this board: all the boards beside each other',
};
const id = (v) => typeof v === 'string' && CARD.test(v),
  text = (v, max) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, max) : '');
const num = (v, least = -1e6) => (Number.isFinite(v) ? Math.max(least, Math.min(1e6, Math.round(v))) : 0),
  part = (v) => Math.min(100, num(v, 0));
const box = (b) => ({ x: num(b?.x), y: num(b?.y), width: num(b?.w, 0), height: num(b?.h, 0) });

export function makeView({ desk, made, now = Date.now, wait = WAIT }) {
  const people = new Map(); // email → { seenAt, told: { at, … }, waits: those that wait for a page to answer }
  const of = (email) => {
    const e = String(email).toLowerCase();
    if (!people.has(e)) people.set(e, { seenAt: -Infinity, told: null, waits: new Set() });
    return people.get(e);
  };
  const allowed = (email) => desk.settings(email).seeView !== false;

  /** An open page looks for changes. Answers whether it should say what's in view. */
  function heard(email) {
    const P = of(email);
    P.seenAt = now();
    return P.waits.size > 0;
  }

  /** What the page says. left: said as they turned away, and not because an agent asked. */
  function tell(email, b) {
    if (
      !b ||
      !id(b.board) ||
      !LEVELS.includes(b.level) ||
      !Array.isArray(b.cards) ||
      b.cards.length > MAX ||
      !b.cards.every((c) => c && id(c.id))
    )
      return { status: 400, error: 'That isn’t a view.' };
    const P = of(email);
    if (!allowed(email)) {
      P.told = null;
      return { status: 200 };
    }
    const p = b.page || {},
      shut = desk.isLocked(email, b.board);
    P.told = {
      at: now(),
      board: b.board,
      level: b.level,
      zoom: num(b.zoom, 0),
      shows: box(b.shows),
      fills: id(b.fills) ? b.fills : '',
      window: b.window === true,
      behind: Array.isArray(b.behind) ? b.behind.filter(id).slice(0, 8) : [],
      page: {
        width: num(p.width, 0),
        height: num(p.height, 0),
        layout: p.phone === true ? 'phone: one column' : 'board',
        touch: p.touch === true,
        dark: p.dark === true,
        pixel_ratio: Number.isFinite(p.ratio) ? Math.max(0, Math.min(10, Math.round(p.ratio * 100) / 100)) : 1,
        browser: text(p.browser, 250),
        version: text(p.version, 20),
      },
      cards: shut
        ? []
        : b.cards.map((c) => ({
            id: c.id,
            ...(id(c.in) ? { in: c.in, front: c.front === true } : {}),
            fold: FOLDS.includes(c.fold) ? c.fold : 'open',
            seen: part(c.seen),
            side: typeof c.side === 'string' && SIDES.test(c.side) ? c.side : '',
            ...(c.at ? { at: box(c.at) } : {}),
            behind: part(c.behind),
            under: Array.isArray(c.under) ? [...new Set(c.under.filter(id))].slice(0, 6) : [],
          })),
    };
    for (const go of [...P.waits]) go();
    return { status: 200 };
  }

  /** board_view, as this person. Answers { status, ...result }. */
  async function tool(email) {
    const P = of(email),
      off = () => ({
        status: 200,
        state: 'off',
        next: 'Fran turned this off (Settings, Board, “Let AIs see your view”). Don’t ask to have it on again: ask what Fran sees, or use board_selected.',
      });
    if (!allowed(email)) {
      P.told = null;
      return off();
    }
    const live =
      now() - P.seenAt < OPEN &&
      (await new Promise((done) => {
        const end = (yes) => {
            clearTimeout(timer);
            P.waits.delete(go);
            done(yes);
          },
          go = () => end(true),
          timer = setTimeout(() => end(false), wait);
        P.waits.add(go);
      }));
    if (!allowed(email)) {
      P.told = null;
      return off();
    } // turned off meanwhile
    if (P.told && now() - P.told.at > KEEP) P.told = null;
    const t = P.told;
    if (!t)
      return {
        status: 200,
        state: 'unknown',
        next: 'No open desk has said what’s in view in the last hour. Ask Fran to open hetu.home.test at the board, then try again.',
      };
    const ago = Math.max(0, Math.round((now() - t.at) / 1000)),
      base = { state: live ? 'now' : 'before', seen_at: new Date(t.at).toISOString(), seconds_ago: ago, page: t.page };
    if (!desk.list(email).some((b) => b.id === t.board))
      return {
        status: 200,
        ...base,
        state: 'unknown',
        next: 'The board that was in view is closed or deleted by now, or isn’t saved yet. board_get lists the ones that are there.',
      };
    const going = desk.look(email).filter((x) => t.behind.includes(x.id)),
      also = going.length
        ? { running_in_background: going.map((x) => ({ id: x.id, name: nameFor(x, unread(desk, email).cards) })) }
        : {};
    const { status, ...got } = await made.use(email, 'board_get', { board: t.board });
    if (status !== 200) return { status, ...got };
    const { cards: all, cords, ...board } = got.board;
    if (board.private)
      return {
        status: 200,
        ...base,
        ...also,
        board,
        next: 'What’s on this board stays on the desk, so you only hear that it’s open.',
      };
    const named = (card) => {
      const c = all.find((x) => x.id === card);
      return c
        ? {
            card,
            kind: c.kind,
            ...(c.title ? { title: c.title } : {}),
            ...(c.renamed_to ? { renamed_to: c.renamed_to } : {}),
          }
        : { card, kind: 'not saved yet' };
    };
    const inside = t.cards.filter((c) => c.in && !c.front),
      open = t.cards.filter((c) => !c.in || c.front),
      far = t.level !== 'cards';
    const view = {
      drawn_as: LOOKS[t.level],
      zoom_percent: t.zoom,
      ...(t.page.layout === 'board' && t.level !== 'boards' ? { shows: t.shows } : {}),
      ...(t.fills ? { fills_the_window: named(t.fills) } : {}),
      ...(t.window ? { a_window_is_open: 'One of Hetu’s own windows lies over the board, like Settings.' } : {}),
      in_view: open
        .filter((c) => c.seen)
        .map((c) => ({
          ...named(c.id),
          ...(c.seen < 100 ? { percent_in_view: c.seen } : {}),
          ...(c.behind ? { percent_covered: c.behind, ...(c.under.length ? { covered_by: c.under } : {}) } : {}),
          ...(c.fold !== 'open' ? { collapsed_to: c.fold } : {}),
          ...(c.in ? { on_the_front_of: c.in } : {}),
          ...(c.at ? { on_screen: c.at } : {}),
        })),
      out_of_view: open.filter((c) => !c.seen).map((c) => ({ ...named(c.id), ...(c.side ? { where: c.side } : {}) })),
      in_closed_stacks: inside.map((c) => ({ ...named(c.id), in: c.in })),
    };
    return {
      status: 200,
      ...base,
      ...also,
      board,
      view,
      next: [
        live
          ? ''
          : 'This is how it was when Fran last turned away from the desk, or put it away, so it may have changed.',
        far ? 'So far out Fran can’t read what’s on a card.' : '',
        'This is worked out from where things are, not a picture: it can’t show a drawing fault. For one of those, ask Fran for a screenshot in the chat.',
      ]
        .filter(Boolean)
        .join(' '),
    };
  }
  /** The switch was turned off. */
  const forget = (email) => {
    of(email).told = null;
  };
  return { heard, tell, tool, forget };
}
