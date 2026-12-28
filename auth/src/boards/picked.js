// Which card Fran has selected on the desk, for an agent they're talking with (board_selected, ../../src/boards.js): so that
// "this card" means something to it, and it gets what helps to find a fault. desk/boards/picked.js tells it.
//
// A page tells only when what's selected changed, with its usual look for changes, or as they turn to another window. It's
// kept in memory only, the latest one, and only for an owner. What an agent may read of a card is board_get's to say (made.js);
// here come the card's cords, its last run and what the page noted, which is never an error's own words (desk/custom/trouble.js).
import { TOP } from '../../desk/boards/grow-rules.js';
import { unread, UNREAD } from './unread.js';

const OPEN = 12_000,
  CARD = /^[\w-]{1,64}$/,
  MAX_CARDS = TOP;
const HOW = {
  chosen: 'Fran chose these cards.',
  filled: 'This card fills the window.',
  traced: 'Fran pressed this card’s title bar, so its cords are lit.',
  cord: 'Fran pressed the cord between these two cards.',
  used: 'This is the last card Fran pressed or typed in. It isn’t marked on the desk, so say which card you mean.',
};
const text = (v, max) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, max) : '');
const whole = (v) => (Number.isFinite(v) ? Math.max(0, Math.min(100_000, Math.round(v))) : 0);

export function makePicked({ desk, made, ai = null, around = null, now = Date.now }) {
  const people = new Map(); // email → { seenAt, told }
  const of = (email) => {
    const e = String(email).toLowerCase();
    if (!people.has(e)) people.set(e, { seenAt: -Infinity, told: null });
    return people.get(e);
  };

  /** An open page looks for changes. Answers whether it should say what's selected, since nothing is known here (a restart). */
  function heard(email) {
    const P = of(email);
    P.seenAt = now();
    return !P.told;
  }

  /** What the page says: { board, how, cards, cord, faults: { card id, or '' for the board: what it noted }, unsaved, page }. */
  function tell(email, b) {
    const id = (v) => typeof v === 'string' && CARD.test(v);
    if (
      !b ||
      !id(b.board) ||
      (b.how && !Object.hasOwn(HOW, b.how)) ||
      !Array.isArray(b.cards) ||
      b.cards.length > MAX_CARDS ||
      !b.cards.every(id)
    )
      return { status: 400, error: 'That isn’t a selection.' };
    const P = of(email),
      had = P.told,
      c = b.cord,
      p = b.page || {};
    const picked = {
      board: b.board,
      how: b.cards.length ? b.how || 'used' : '',
      cards: [...new Set(b.cards)],
      cord: c && [c.from, c.out, c.to, c.in].every(id) ? { from: c.from, out: c.out, to: c.to, in: c.in } : null,
    };
    const same = had && JSON.stringify(had.picked) === JSON.stringify(picked);
    P.seenAt = now();
    P.told = {
      picked,
      at: same ? had.at : now(),
      unsaved: b.unsaved === true,
      faults: new Map(
        Object.entries(b.faults && typeof b.faults === 'object' ? b.faults : {})
          .filter(([k, v]) => (!k || id(k)) && text(v, 300))
          .slice(0, MAX_CARDS + 1)
          .map(([k, v]) => [k, text(v, 300)]),
      ),
      page: {
        width: whole(p.width),
        height: whole(p.height),
        layout: p.phone ? 'phone: one column' : 'board',
        touch: p.touch === true,
        zoom: whole(p.zoom),
        browser: text(p.browser, 250),
        version: text(p.version, 20),
      },
    };
    return { status: 200 };
  }

  /** board_selected, as this person. args.around: true also asks what's linked to those cards (around.js). Answers { status, ...result }. */
  async function tool(email, args = {}) {
    const { told, seenAt } = of(email);
    if (!told)
      return {
        status: 200,
        state: 'unknown',
        next: 'No open desk has said yet what’s selected. Ask Fran to open hetu.home.test and press the card, then try again. Or find it by name with board_get.',
      };
    const { picked, faults } = told,
      ago = Math.max(0, Math.round((now() - told.at) / 1000)),
      open = now() - seenAt < OPEN;
    const desk_ = {
      in_view_now: open,
      ...(open ? {} : { last_in_view: new Date(seenAt).toISOString() }),
      ...told.page,
      ...(told.unsaved ? { unsaved: 'The board has changes that weren’t saved yet.' } : {}),
      ...(faults.get('') ? { fault: faults.get('') } : {}),
    };
    if (!desk.list(email).some((b) => b.id === picked.board))
      return {
        status: 200,
        state: 'nothing',
        desk: desk_,
        next: 'The board that was open is gone, or isn’t saved yet. Ask Fran to press the card.',
      };
    const { status, ...got } = await made.use(email, 'board_get', { board: picked.board });
    if (status !== 200) return { status, ...got };
    const { cards: all, cords, ...board } = got.board;
    if (board.private) return { status: 200, state: 'private', board, desk: desk_ };
    const base = { board, selected_at: new Date(told.at).toISOString(), seconds_ago: ago, desk: desk_ };
    const here = picked.cards.map((id) => all.find((c) => c.id === id)).filter(Boolean);
    if (!here.length)
      return {
        status: 200,
        state: 'nothing',
        ...base,
        next: `Nothing is selected on the board that’s open.${picked.cards.length ? ' What was is gone, or isn’t saved yet.' : ''} Ask Fran to press the card, or find it by name with board_get.`,
      };
    const hidden = new Set([...desk.privateCards(email), ...desk.rowCards(email), ...unread(desk, email).cards]),
      runs = ai?.state(email, picked.board)?.cards || [];
    const named = (id) => {
      const c = all.find((x) => x.id === id);
      return c
        ? {
            card: id,
            kind: c.kind,
            ...(c.title ? { title: c.title } : {}),
            ...(c.renamed_to ? { renamed_to: c.renamed_to } : {}),
          }
        : { card: id };
    };
    const near =
      args?.around === true
        ? (await around?.forAgent(
            email,
            picked.board,
            here.map((c) => c.id),
          )) || { graph: 'none', around: new Map() }
        : null;
    const cards = here.map((c) => {
      const run =
        !hidden.has(c.id) && !['webhook', 'source', 'api_call'].includes(c.kind) && runs.find((r) => r.card === c.id);
      return {
        ...c,
        fed_by: cords.filter((x) => x.to === c.id).map((x) => ({ ...named(x.from), out: x.out, into: x.in })),
        feeds: cords.filter((x) => x.from === c.id).map((x) => ({ ...named(x.to), out: x.out, into: x.in })),
        ...(run
          ? {
              run: {
                state: run.state,
                ...(run.answeredAt ? { last_answer: new Date(run.answeredAt).toISOString() } : {}),
                ...(run.problem ? { problem: run.problem } : {}),
              },
            }
          : {}),
        ...(faults.get(c.id) && c.private !== UNREAD ? { fault: faults.get(c.id) } : {}),
        ...(near ? { around: near.around.get(c.id) || [] } : {}),
      };
    });
    return {
      status: 200,
      state: 'selected',
      how: HOW[picked.how],
      ...base,
      cards,
      ...(picked.how === 'cord' && picked.cord ? { cord: picked.cord } : {}),
      ...(near?.graph === 'down'
        ? { around_missing: 'Hetu’s graph didn’t answer, so notes, parts and tasks may be missing.' }
        : {}),
      next: [
        'Say which card you take it to be, by its name, title or kind.',
        here.some((c) => c.note) ? 'pieces_get reads a note card’s text, and pieces_edit_note changes it.' : '',
        here.some((c) => c.artifact) ? 'artifact_get reads a custom card’s code.' : '',
        ago > 600 || !open ? 'This may be old: ask if it doesn’t fit what Fran says.' : '',
      ]
        .filter(Boolean)
        .join(' '),
    };
  }
  /** Whether a page is in view, and the board it last said it shows (null: not known). */
  const openOn = (email) => {
    const { seenAt, told } = of(email);
    return { open: now() - seenAt < OPEN, board: told?.picked.board ?? null };
  };
  return { heard, tell, tool, openOn };
}
