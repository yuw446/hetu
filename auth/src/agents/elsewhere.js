// What the owner names of another board in a Work chat: with @, or by a link. The Claude Code there may read that, for that message and no longer.
//
// - Only the owner names. The page sends what stands behind the chips of its message, and it counts only if the message has it in its words too. An id
//   in a text that somebody pasted, or that an AI read or wrote, opens nothing.
// - A card opens that card, and not its board. A board opens its cards and cords, and then its cards. Never what its cords carry now.
// - The right hangs on the message the owner typed, and goes along when that message moves to another card. With a plan or a part of handed-out work
//   only what stood under it when the owner pressed goes along (rights in handed.js). The next message has none. A Job card's run never has one.
// - What's closed to AIs stays closed, and what came from somebody else isn't read from another board at all. Both are looked at again at each read.
// - Nothing is changed there. Work for that board is left as a plan (plans.js), which the owner sends to its chat.
// - A chat that read something this way counts as having heard text from outside (heard.js), so what it suggests for its board waits for a press.
import { NO_TRAIL } from '../system/trail.js';
import { calledOf } from '../custom/made.js';
import { chatOf } from './board-chat.js';
import { makeNamed } from './named.js';
import { line } from './xray.js';

export const MOST = 6;
const THEIRS = 'It came from someone else, so it can only be read in its own board’s chat. Say so in your answer.',
  CLOSED = 'It’s closed to you: what’s on it stays on the desk. Say in your answer what Fran could check there.';
/** Whether the message itself has it: a card as [[card:ID]], a board or a card by its address. */
const inWords = (words, what, id) =>
  (what === 'card' && words.includes(`[[card:${id}]]`)) || new RegExp(`[?&]${what}=${id}(?![\\w-])`).test(words);

/** talks, made: as in agent.js. No: the error whose words the AI gets. */
export function makeElsewhere({ db, talks, made, No, trail = NO_TRAIL, now = Date.now }) {
  db.exec(`CREATE TABLE IF NOT EXISTS desk_talk_named (
      email TEXT NOT NULL, wish TEXT NOT NULL, what TEXT NOT NULL, id TEXT NOT NULL, at INTEGER NOT NULL, PRIMARY KEY (email, wish, what, id));`);
  const q = {
    put: db.prepare('INSERT OR REPLACE INTO desk_talk_named (email, wish, what, id, at) VALUES (?, ?, ?, ?, ?)'),
    of: db.prepare('SELECT what, id FROM desk_talk_named WHERE email = ? AND wish = ? ORDER BY rowid'),
    settle: db.prepare('DELETE FROM desk_talk_named WHERE wish NOT IN (SELECT id FROM desk_wishes)'),
  };
  const lower = (email) => String(email).toLowerCase(),
    { find, theirs, closed, called, open } = makeNamed({ talks, made });
  /** Of a message that's being sent, what it names of other boards: { error } or { named }. body: { card: the chat's, words, elsewhere: [{ card } or { board }] }. */
  function take(email, body) {
    const at = typeof body?.card === 'string' ? talks.at(email, body.card) : null,
      words = String(body?.words ?? ''),
      named = new Map();
    if (!at || !Array.isArray(body.elsewhere)) return { named: [] };
    for (const x of body.elsewhere.slice(0, 40)) {
      const what = typeof x?.card === 'string' ? 'card' : 'board',
        id = x?.[what];
      if (typeof id !== 'string' || !/^[\w-]{1,64}$/.test(id) || !inWords(words, what, id)) continue;
      const to = find(email, { what, id });
      if (to && !!to.board === (what === 'board') && to.b.id !== at.b.id) named.set(`${what} ${id}`, { what, id });
    }
    return named.size > MOST
      ? { error: `One message can name ${MOST} things on other boards. Take some out.` }
      : { named: [...named.values()] };
  }
  /** Before a message is sent: of what it names ('card.ID' or 'board.ID'), what's on other boards than the chat card's, and why that can't be read: { of, why: 'closed', 'theirs' or '' }. */
  function shut(email, card, refs) {
    const at = talks.at(email, card);
    return refs.slice(0, 40).flatMap((of) => {
      const [, what, id] = /^(card|board)\.([\w-]{1,64})$/.exec(of) || [],
        to = at && what ? find(email, { what, id }) : null;
      if (!to || !!to.board !== (what === 'board') || to.b.id === at.b.id) return [];
      return [{ of, why: theirs(email, to) ? 'theirs' : closed(email, to) ? 'closed' : '' }];
    });
  }
  const put = (email, wish, named) => {
    for (const x of named) q.put.run(lower(email), wish, x.what, x.id, now());
  };
  /** What a message names, or the one it came from: [{ what, id }]. */
  function of(email, wish) {
    const { named, typed } = talks.handed.rights(email, wish);
    return named || q.of.all(lower(email), typed).map(({ what, id }) => ({ what, id }));
  }
  /** What a run may read of boards other than to, for a plan or parts that go on from it. */
  const along = (r, to) => open(r.email, of(r.email, r.wish), to);
  /** The same of a run's message, on boards other than this one. */
  const ofRun = (r, at) =>
    r.duty && !r.duty.share
      ? []
      : of(r.email, r.wish).flatMap((x) => {
          const to = find(r.email, x);
          return to && to.b.id !== at.b.id ? [{ ...x, to }] : [];
        });
  function opened(r, x) {
    if (theirs(r.email, x)) throw new No(THEIRS);
    if (closed(r.email, x)) throw new No(CLOSED);
    r.far ||= new Set();
    if (!r.far.has(x.b.id)) trail.tell({ do: 'agent-elsewhere', who: r.email, card: r.card, board: x.b.id });
    r.far.add(x.b.id);
    return x;
  }
  /** A card on another board that the run r may read, as talks.at gives it. Null when Fran didn't name it or its board. */
  function card(r, at, id) {
    const to = typeof id === 'string' ? talks.at(r.email, id) : null;
    return to &&
      !to.board &&
      ofRun(r, at).some((x) => (x.what === 'card' ? x.id === id : x.id === to.b.id)) &&
      to.b.id !== at.b.id
      ? opened(r, to)
      : null;
  }
  /** Another board that it may read. */
  function board(r, at, id) {
    const x = ofRun(r, at).find((n) => n.what === 'board' && n.id === id);
    if (!x)
      throw new No(
        'Fran didn’t name that board in this message, so it’s shut. If you need it, say which, and that Fran can name it with @.',
      );
    return opened(r, x.to);
  }
  /** The board that a plan is for: one that was named, or that a named card is on. */
  function forBoard(r, at, id) {
    const x = ofRun(r, at).find((n) => n.to.b.id === id);
    if (!x) throw new No('for_board is a board from named_elsewhere, or one that a card there is on.');
    const to = talks.at(r.email, chatOf(id));
    if (!to || theirs(r.email, to)) throw new No('No plan can go to that board. Say it in your answer.');
    return to.b;
  }
  /** What's said of them with the message (agent-told.js): { cards: those it names, data }. at: the chat it's in now. */
  function told(email, wish, at) {
    const e = lower(email),
      cards = [];
    const all = of(e, wish).flatMap(({ what, id }) => {
      const to = find(e, { what, id });
      if (to?.b.id === at?.b.id) return [];
      if (!to) return [{ [what]: id, gone: true }];
      if (theirs(e, to)) return [{ [what]: id, from_someone_else: THEIRS }];
      if (closed(e, to)) return [{ [what]: id, closed: true }];
      const on = { board: to.b.id, name: line(to.b.name, 80) };
      if (what === 'board') return [{ ...on, how_many_cards: to.b.layout.panes.length }];
      cards.push(id);
      const { p } = to;
      return [
        {
          card: id,
          name: called(e, to),
          kind: p.app === 'made' ? 'custom card' : calledOf(p.app),
          on,
        },
      ];
    });
    return {
      cards,
      data: all.length
        ? {
            named_elsewhere: all,
            about_named:
              'Fran named these in the message. They’re on other boards, and you may read them for this message: card_read with card: ID for a card, with elsewhere: ID for a board, and then with card: ID for its cards. You can’t change anything there.',
          }
        : {},
    };
  }
  return { take, shut, put, card, board, forBoard, along, told, settle: () => q.settle.run() };
}
