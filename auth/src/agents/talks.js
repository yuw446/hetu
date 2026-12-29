// The chat of a card: what Fran and their AIs say about it, kept with the card (desk/agents/talks.js shows it). What Fran writes in it is a wish on that
// card (wishes.js), so it waits, is taken by one agent and is answered as any wish is; Hetu can call a Claude for it (caller.js). This file keeps the
// other half: the answers, and what an AI that talks or works on a card with Fran elsewhere leaves here, what Fran asked and what it did.
//
// Hetu knows only what an AI sends it. So a chat is never said to be all of it, and what an AI says Fran asked is shown as its account, never as
// Fran's words: only a wish, typed on the desk by an owner who's signed in, is that. Agents add; they never change or take away. To an AI that
// reads it later, what an AI wrote is data. A chat goes by the card's id and isn't in the board's layout: a board or a card that's shared never
// takes it along, a stranger's never brings one, and it's there again when a card is moved or brought back.
import { chatsOf, withBoards } from './board-chat.js';
import { LEFT_OUT, MAX_FOUND, VISITOR, XRAY, closedNow, makeHanded, cameAs } from './handed.js';
import { ABOUT, boardSince, chatsSince, typed } from './talks-since.js';
import { makeMark } from './talk-mark.js';

export const FOR_AGENTS = ['card_chat', 'card_chat_add'];
export const MAX_ANSWER = 4000,
  MAX_ASKED = 500,
  LONGEST = 5000,
  LAST = 100,
  A_DAY = 200; // LONGEST: messages in a chat; LAST: how many of them a page gets at first; A_DAY: what agents add
const SHOWN = 20,
  DAY = 86_400_000,
  CARD = /^[\w-]{1,64}$/;
class No extends Error {
  constructor(message, status = 400) {
    super(message);
    this.status = status;
  }
}

const some = (o) => Object.fromEntries(Object.entries(o).filter(([, v]) => v));
/** files: talk-files.js, or null. wishes: wishes.js on this desk. promptOf(email, card): the prompt of a chain's card, or ''. versionOf(email, artifact): the version its cards show. shut(email): which cards an AI knows by their kind only (closedTo in xray.js), and none is open where that isn't said. readers(): who may read boards' own chats (chat-readers.js). */
export function makeTalks({
  db,
  desk,
  wishes,
  files = null,
  promptOf = () => '',
  versionOf = () => 0,
  shut = () => () => true,
  readers = () => null,
  now = Date.now,
}) {
  // asked: what the AI says Fran asked. wish: the wish it answers. was: what the card was then, to say when it has changed since.
  db.exec(`CREATE TABLE IF NOT EXISTS desk_talks (
      id INTEGER PRIMARY KEY AUTOINCREMENT, email TEXT NOT NULL, card TEXT NOT NULL, conn TEXT NOT NULL DEFAULT '', wish TEXT NOT NULL DEFAULT '', asked TEXT NOT NULL DEFAULT '',
      words TEXT NOT NULL, version INTEGER NOT NULL DEFAULT 0, was TEXT NOT NULL DEFAULT '', seen INTEGER NOT NULL DEFAULT 0, at INTEGER NOT NULL);
    CREATE INDEX IF NOT EXISTS desk_talks_card ON desk_talks (email, card, id);`);
  // fault: the problem of the card that Hetu called this AI for, in Hetu's own words (broken.js). went: the card whose chat this went on in (handOver). looked: the other cards that were read for it. steps: what it did on the way, for the owner's eyes only (run-steps.js).
  for (const name of ['fault', 'went', 'looked', 'steps'])
    if (!db.prepare("SELECT 1 FROM pragma_table_info('desk_talks') WHERE name = ?").get(name))
      db.exec(`ALTER TABLE desk_talks ADD COLUMN ${name} TEXT NOT NULL DEFAULT ''`);
  const handed = makeHanded({ db, now });
  const q = {
    all: db.prepare('SELECT * FROM desk_talks WHERE email = ? ORDER BY id'),
    any: db.prepare('SELECT 1 FROM desk_talks WHERE email = ? LIMIT 1'),
    add: db.prepare(
      'INSERT INTO desk_talks (email, card, conn, wish, asked, words, version, was, at, fault, went, looked, steps) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
    ),
    today: db.prepare('SELECT count(*) AS n FROM desk_talks WHERE email = ? AND at > ?'),
    seen: db.prepare('UPDATE desk_talks SET seen = 1 WHERE email = ? AND card = ? AND id <= ?'),
    drop: db.prepare('DELETE FROM desk_talks WHERE email = ? AND card = ? AND id = ?'),
    people: db.prepare('SELECT DISTINCT email FROM desk_talks'),
    cards: db.prepare('SELECT DISTINCT card FROM desk_talks WHERE email = ?'),
    clear: db.prepare('DELETE FROM desk_talks WHERE email = ? AND card = ?'),
  };
  const began = now(); // turn changes with every change here, and after a restart, so that an open page knows when to ask again
  let turn = began;
  const lower = (email) => String(email).toLowerCase(),
    cards = (email) => chatsOf(desk, email, wishes.spots.all(email)); // every card and board that can have a chat: id → { p, b, closed, board }
  /** The chats of the cards that are there: [{ card, said, p, b, closed }]. In said, what Fran wrote has text, and what an AI wrote has words. */
  function here(email, there = cards(email)) {
    const by = new Map(),
      put = (card, m) => {
        if (there.has(card)) {
          if (!by.has(card)) by.set(card, []);
          by.get(card).push(m);
        }
      };
    for (const w of wishes.onCards(email)) put(w.place.card, { ...w, at: w.created_at });
    for (const m of q.all.all(lower(email))) put(m.card, m);
    return [...by].map(([card, said]) => ({
      card,
      said: said.sort((a, b) => a.at - b.at || (a.text === undefined) - (b.text === undefined)),
      ...there.get(card),
    }));
  }

  const markOf = makeMark({ promptOf, versionOf });
  const text = (v, name, max, need = true) => {
    const t =
      typeof v === 'string'
        ? v
            .replace(/\r\n?/g, '\n')
            .replace(/\u0000/g, '')
            .trim()
        : '';
    if (!t && need) throw new No(`${name} is needed.`);
    if (t.length > max)
      throw new No(
        `${name} can be ${max.toLocaleString('en-US')} characters at most, and this is ${t.length.toLocaleString('en-US')}. Keep it short.`,
      );
    return t;
  };

  // ---------- for the desk ----------
  const unseen = (m) => (m.text === undefined ? !m.seen : m.state === 'ready' && !m.made);
  /** much: { card, last }, to get more than the last ones of that chat. What waits or wasn't seen yet always comes along. */
  function list(email, much = {}) {
    const there = cards(email),
      has = files?.byWish(email) ?? new Map(),
      came = handed.all(email),
      then = handed.thens(
        email,
        () => q.all.all(lower(email)),
        () => wishes.onCards(email),
      );
    return {
      rev: rev(email),
      closed: [...there].filter(([, c]) => c.closed).map(([id]) => id),
      ...some({ readers: readers()?.shown(email) }),
      talks: here(email, there).map((t) => {
        const last = t.said.findLast((m) => m.text === undefined),
          wish = (s) => t.said.some((m) => m.text !== undefined && m.state === s),
          from = t.said.length - (t.card === much.card && much.last > LAST ? much.last : LAST),
          sent = t.said.filter((m, i) => i >= from || unseen(m) || ['waiting', 'taken'].includes(m.state));
        return {
          card: t.card,
          stands: t.said.some(unseen) ? 'unseen' : wish('taken') ? 'taken' : wish('waiting') ? 'waiting' : '',
          ...(last && last.was !== markOf(email, t) ? { changed: last.id } : {}),
          ...some({ earlier: t.said.length - sent.length }),
          said: sent.map((m) =>
            m.text !== undefined
              ? {
                  wish: m.id,
                  words: m.text,
                  at: m.at,
                  state: m.state,
                  ...wishes.readOf(m),
                  ...(has.has(m.id) ? { files: has.get(m.id) } : {}),
                  ...(came.has(m.id) ? { came: came.get(m.id) } : {}),
                  ...(m.conn ? { conn: m.conn } : {}),
                  ...(m.made ? { made: m.made } : {}),
                }
              : {
                  id: m.id,
                  words: m.words,
                  at: m.at,
                  conn: m.conn,
                  ...(m.seen ? {} : { fresh: true }),
                  ...some({
                    asked: m.asked,
                    fault: m.fault,
                    version: m.version,
                    went: m.went,
                    then: m.went && then(m),
                  }),
                  ...(m.steps ? { to: m.wish, steps: JSON.parse(m.steps) } : {}),
                },
          ),
        };
      }),
    };
  }
  const wished = (r) => {
    if (r.status !== 200) throw new No(r.error, r.status);
    return r;
  };
  const DOES = {
    /** held: its files, which are this person's and stay (talk-files.js). */
    POST(email, a, at, held) {
      if ((here(email).find((t) => t.card === a.card)?.said.length || 0) >= LONGEST)
        throw new No(`A chat holds ${LONGEST} messages. Take some off first.`);
      const { id } = wished(
        wishes.act(email, 'POST', {
          board: at.b.id,
          text: a.words,
          bare: held.length > 0,
          place: { x: at.p.x, y: at.p.y, card: a.card },
        }),
      );
      if (held.length) files.put(email, id, held);
    },
    /** They have seen it: what an AI wrote up to this one, and the wishes that were done then. */
    PUT(email, a) {
      q.seen.run(lower(email), a.card, Number.isInteger(a.seen) ? a.seen : 0);
      for (const w of wishes.onCards(email))
        if (w.place.card === a.card && unseen(w) && Array.isArray(a.wishes) && a.wishes.includes(w.id))
          wished(wishes.act(email, 'PUT', { id: w.id, state: 'kept' }));
    },
    /** The whole chat, or one thing an AI wrote. A wish of theirs goes as any wish does (wishes.js). */
    DELETE(email, a) {
      if (a.all === true) {
        q.clear.run(lower(email), a.card);
        wishes.forget(email, a.card);
      } else q.drop.run(lower(email), a.card, Number.isInteger(a.id) ? a.id : 0);
    },
  };
  const tried = (fn) => {
    try {
      return { status: 200, ...fn() };
    } catch (e) {
      if (e instanceof No) return { status: e.status, error: e.message, message: e.message };
      throw e;
    }
  };
  const act = (email, method, body, held = [], much = {}) =>
    tried(() => {
      const a = body && typeof body === 'object' ? body : {},
        at = typeof a.card === 'string' && cards(email).get(a.card);
      if (!at) throw new No('That card isn’t on the board any more.', 404);
      DOES[method](email, a, at, held);
      if (method === 'DELETE') handed.settle();
      turn++;
      return list(email, much);
    });

  // ---------- for agents ----------
  /** A card an agent may read. No title is ever given here: a card's name can be a stranger's words. */
  function openCard(email, id) {
    const at = typeof id === 'string' && CARD.test(id) && cards(email).get(id);
    if (!at) throw new No(NONE, 404);
    if (at.closed)
      throw new No(
        'What’s on that card stays on the desk, so no AI reads or adds to its chat. Answer Fran where you’re talking.',
        403,
      );
    return at;
  }
  function add(email, card, conn, { answer, asked = '', wish = '', fault = '', went = '', looked = [], steps = '' }) {
    const at = openCard(email, card),
      e = lower(email),
      words = text(answer, 'answer', MAX_ANSWER),
      ask = text(asked, 'asked', MAX_ASKED, false).replace(/\s+/g, ' ');
    const said = here(email).find((t) => t.card === card)?.said || [],
      last = said.at(-1);
    if (
      last &&
      last.text === undefined &&
      last.words === words &&
      last.asked === ask &&
      last.fault === fault &&
      last.conn === conn
    )
      return; // sent twice, it's kept once
    if (said.length >= LONGEST)
      throw new No(`A chat holds ${LONGEST} messages, and this one is full. Tell Fran, who can take some off.`);
    if (q.today.get(e, now() - DAY).n >= A_DAY)
      throw new No(`Agents add ${A_DAY} messages a day at most, and that’s reached. Answer Fran where you’re talking.`);
    q.add.run(
      e,
      card,
      conn,
      wish,
      ask,
      words,
      at.p.made ? versionOf(e, at.p.made) || 0 : 0,
      markOf(email, at),
      now(),
      fault,
      went,
      JSON.stringify(looked),
      steps,
    );
    turn++;
  }
  /** What an agent answers to a wish it holds (wish_done). went: the card where it goes on; looked: other cards that were read for it. Says what's wrong, or ''. */
  function answer(email, w, conn, words, { went = '', looked = [], steps = '' } = {}) {
    try {
      add(email, w.place.card, conn, { answer: words, wish: w.id, went, looked, steps });
      return '';
    } catch (e) {
      if (e instanceof No) return e.message;
      throw e;
    }
  }
  /**
   * Hand work on to another card's chat, where an agent then takes it up as any message there. to: that card. from: the card it comes from, or 'xray'. words: what the
   * owner wrote, as it was typed. found: what the AI found. looked: the cards that were read for it, as Hetu noted them. wish: the message it goes on from, whose files come along. note: what found is about, in a line for the owner.
   * Whoever calls this makes sure of the owner's ask: a press in X-ray, or, for a card's own agent, the message it works on. Answers { status, id (the new message), found }, or { status, error }.
   */
  const handOver = (
    email,
    { to, from, words, found, looked = [], wish = '', part = '', note = '', named, who, talk },
  ) =>
    tried(() => {
      const at = (['back', 'plan', VISITOR].includes(part) ? openCard : cardOnly)(email, to),
        account = text(found, 'found', MAX_FOUND, from !== XRAY); // in X-ray it can be left out
      if (from !== XRAY && !CARD.test(from)) throw new No('It has to come from a card, or from X-ray.');
      if (shut(email)(at.p)) throw new No('That card is closed to AIs, so no work can go there.', 403);
      if (!room(email, to)) throw new No('That card’s chat is full. Take some messages off first.');
      const { id } = wished(
        wishes.act(email, 'POST', {
          board: at.b.id,
          text: words,
          bare: !!wish && brings(email, { id: wish }).length > 0,
          place: { x: at.p.x, y: at.p.y, card: to },
        }),
      );
      handed.add(email, id, { from, before: wish, found: account, looked, part, note, named, who, talk });
      if (wish) files?.share(email, wish, id);
      turn++;
      return { id, found: account };
    });
  /** What a called Claude says of a problem that Hetu noticed. Says what's wrong, or ''. */
  function noticed(email, card, conn, words, fault) {
    try {
      add(email, card, conn, { answer: words, fault });
      return '';
    } catch (e) {
      if (e instanceof No) return e.message;
      throw e;
    }
  }
  /** For agent.js and story.js: a card that's there, { p, b, closed }, or null, and what's in its chat. */
  const at = (email, card) => cards(email).get(card) || null,
    said = (email, card) => here(email).find((t) => t.card === card)?.said || [];
  /** The cards this person has a chat for, also those that aren't on a board now but can come back. */
  const withChats = (email) => new Set([...q.cards.all(lower(email)).map((r) => r.card), ...wishes.cardsWith(email)]);
  /** Whether an agent may still add to a card's chat: { board }, or null. */
  function room(email, card) {
    const at = cards(email).get(card);
    return at && !at.closed && (here(email).find((t) => t.card === card)?.said.length || 0) < LONGEST
      ? { board: at.b.id }
      : null;
  }
  const closedAny = (email, ids) => ids.length > 0 && closedNow(ids, cards(email), shut(email));
  /** Where a message was handed on from, for an AI: without what was found when a card it's about is closed by now (closed). From X-ray there may have been none. */
  function cameWith(email, id) {
    const c = handed.of(email, id),
      closed = !!c?.found && closedAny(email, [c.from, ...c.looked]);
    return closed ? { from: c.from, found: '', looked: [], closed } : c;
  }
  const brings = (email, m) => files?.names(email, m.id) ?? [];
  /** What an AI reads of the last of a chat: whose words are whose. */
  const read = (email, said) =>
    said.slice(-SHOWN).map((m) => {
      const at = new Date(m.at).toISOString();
      return m.text !== undefined
        ? {
            at,
            fran_wrote: m.text,
            ...cameAs(cameWith(email, m.id)),
            ...((f) => (f.length ? { attached: f } : {}))(brings(email, m)),
            wish: m.id,
            stands: { waiting: 'waiting', taken: 'taken by an agent' }[m.state] || 'done',
          }
        : {
            at,
            ...(m.asked ? { fran_asked: m.asked } : {}),
            ...(m.fault ? { hetu_noticed: m.fault } : {}),
            ...(closedAny(email, JSON.parse(m.looked || '[]')) ? { left_out: LEFT_OUT } : { an_ai_wrote: m.words }),
            ...(m.went ? { went_on_in: m.went } : {}),
            ...(m.version ? { version: m.version } : {}),
          };
    });
  /** The chats as a place that caller.js calls a Claude for. A change it says is needed waits on, with the answer beside it. */
  const place = {
    changes: true,
    has: (id) => /^wish-/.test(id),
    /** own: for agent.js, on the owner's own computer. Only that one answers in the chats of boards, and only that one gets a visitor's words (handed.js). */
    waiting: (email, own = false) =>
      here(email)
        .filter((t) => !t.closed && t.said.length < LONGEST && (own || !t.board))
        .flatMap((t) =>
          t.said
            .filter((m) => m.text !== undefined && m.state === 'waiting' && (own || !handed.visitor(email, m.id)))
            .map((m) => ({
              id: m.id,
              card: t.card,
              board: t.b.id,
              at: m.at,
              get tells() {
                const said = read(
                  email,
                  t.said.filter((x) => x !== m),
                ).map(({ wish, ...x }) => x);
                const n = brings(email, m).length;
                return { fran_wrote: m.text, ...(n ? { files: n } : {}), ...(said.length ? { earlier: said } : {}) };
              },
            })),
        ),
    take: (email, id, conn) =>
      !handed.visitor(email, id) && wishes.hold(email, id, conn) ? '' : 'It doesn’t wait any more.',
    back: (email, id) => {
      wishes.letGo(email, id, false);
    },
    answer(email, id, conn, words, change) {
      const w = wishes.onCards(email).find((x) => x.id === id && x.state === 'taken' && x.conn === conn);
      if (!w) return 'You don’t have that message any more: Fran may have taken it back.';
      const no = answer(email, w, conn, words);
      if (no) return no;
      wishes.letGo(email, id, !change, conn);
      return '';
    },
  };
  const NONE = 'There’s no card by that id on Fran’s boards. board_get shows them.';
  /** For the tools and hand-overs: a board's own chat isn't a card's, so they don't know of it. */
  const cardOnly = (email, id) => {
    const at = openCard(email, id);
    if (at.board) throw new No(NONE, 404);
    return at;
  };
  const TOOLS = {
    card_chat(email, a, conn) {
      if (a.card === undefined && a.since !== undefined) {
        const mine =
            readers()
              ?.given(email)
              .filter((r) => r.conn === conn) ?? [],
          boards = new Map(mine.map((r) => [r.board, (m) => typed(m, handed.of(email, m.id))]));
        if (a.board === undefined) return chatsSince(here(email), shut(email), a.since, No, boards);
        const got = boardSince(here(email), a.board, a.since, No, boards);
        readers().was(email, conn, a.board, got.said.length);
        return got;
      }
      cardOnly(email, a.card);
      const said = here(email).find((t) => t.card === a.card)?.said || [];
      if (a.file !== undefined) {
        const m = said.find((x) => x.text !== undefined && brings(email, x).some((f) => f.file === a.file));
        if (!m) throw new No('That file isn’t in this chat.', 404);
        return { card: a.card, wish: m.id }; // server.js puts what's in the file beside this (talk-files.js)
      }
      return {
        card: a.card,
        ...(said.length > SHOWN ? { earlier: said.length - SHOWN } : {}),
        said: read(email, said),
        about: ABOUT,
      };
    },
    card_chat_add(email, a, conn) {
      cardOnly(email, a.card);
      add(email, a.card, conn, a);
      return {
        card: a.card,
        kept: true,
        next: 'It’s in the card’s chat. If you and Fran go on about this card, add that too, an exchange at a time.',
      };
    },
  };
  /** Hetu's MCP, as this person. conn: the agent's connection, from the call and never from what it wrote. */
  const tool = (email, name, args, conn = '') =>
    tried(() => {
      if (!FOR_AGENTS.includes(name)) throw new No('There’s no such tool.', 404);
      return TOOLS[name](email, args && typeof args === 'object' ? args : {}, String(conn ?? ''));
    });
  /** What an open page compares: nothing for someone who has none, unless one was here since the start and is gone. */
  function rev(email) {
    const w = wishes.rev(email);
    return w !== undefined || turn !== began || q.any.get(lower(email)) ? `${w ?? 0}.${turn}` : undefined;
  }
  /** Once a day, whoever is here: a chat goes for good when its card can't come back, by undo or by going back to a version of a board (desk.canCome). */
  async function tidy() {
    for (const email of new Set([...q.people.all().map((r) => r.email), ...wishes.people()])) {
      const mine = q.cards.all(email).map((r) => r.card),
        on = withBoards(desk, email, desk.cardsOn(email), wishes.spots.all(email));
      if ([...mine, ...wishes.cardsWith(email)].every((id) => on.has(id))) continue; // so versions are read only when a card is missing
      const stays = withBoards(desk, email, await desk.canCome(email), wishes.spots.all(email)),
        over = mine.filter((id) => !stays.has(id));
      for (const id of over) q.clear.run(email, id);
      wishes.clear(email, stays);
      if (over.length) turn++;
    }
    handed.settle();
  }
  const it = {
    spots: wishes.spots,
    at,
    said,
    whole: (email, there = cards(email)) => ({ there, said: here(email, there) }), // all at once, for who looks at many (agent-note.js)
    shut,
    handOver,
    cameWith,
    closedAny,
    handed,
    read,
    withChats,
    list,
    act,
    tool,
    rev,
    answer,
    noticed,
    room,
    tidy,
    place,
  };
  return wishes.withTalks(it);
}
