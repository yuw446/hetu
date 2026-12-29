// Whether text from outside Hetu is in a Work chat: something its Claude Code read there on a card that a site, a webhook, a file or somebody else's
// words reach. Such text can tell it what to do, so what it then suggests for the board waits for a press, also with Auto allow on (board-offers.js).
//
// - Which cards such text reaches, uses.js works out along the cords. The card the chat is on always counts, since its words go along with every run.
// - It's noted when a card is read, and looked at again when something is suggested. Cutting the cord in between changes nothing.
// - It stays with the chat, not with a run: the saved conversation goes on from what was read, and a new one reads the answers in the chat. Once the
//   chat is emptied, a new conversation begins without it, unless a change that came after a read on another board still waits. When the work moves on to another card's chat, it goes along.
// - Reading the board itself doesn't count, as that gives names and cords. A card or a board from somebody else does, by r.strange, and so does anything
//   that was read on another board, by r.far (elsewhere.js). A visitor's wish marks its message and the chat before a run begins (../friends/visitor-wishes.js).
// - What a chat can do today is read, test a card sealed, and suggest. A tool that ever acts there by itself, such as a connected app that goes ahead
//   without asking, has to look at this mark (has) first, and ask when it's set.
/** talks: as in server.js. outside(email): the ids of the cards that text from outside reaches (outsideOf in uses.js). waits(email, card): whether something that was suggested in that chat still waits. */
export function makeHeard({ db, talks, outside, waits = () => false, now = Date.now }) {
  db.exec(
    'CREATE TABLE IF NOT EXISTS desk_board_heard (email TEXT NOT NULL, card TEXT NOT NULL, at INTEGER NOT NULL, PRIMARY KEY (email, card));',
  );
  // far: the boards it read from, beside its own, which the owner sees before a press.
  if (!db.prepare("SELECT 1 FROM pragma_table_info('desk_board_heard') WHERE name = 'far'").get())
    db.exec("ALTER TABLE desk_board_heard ADD COLUMN far TEXT NOT NULL DEFAULT '[]'");
  const q = {
    get: db.prepare('SELECT far FROM desk_board_heard WHERE email = ? AND card = ?'),
    put: db.prepare('INSERT OR REPLACE INTO desk_board_heard (email, card, at, far) VALUES (?, ?, ?, ?)'),
    drop: db.prepare('DELETE FROM desk_board_heard WHERE email = ? AND card = ?'),
  };
  // At a work order that another AI added, or commented on, its words are part of every run, so that chat always counts, also once it's emptied (spots.js).
  const planted = (email, card) => {
    const s = talks.spots?.get(email, card);
    return !!s && (!!s.by || talks.spots.notes.byAgents(email, card));
  };
  const has = (email, card) => !!q.get.get(String(email).toLowerCase(), card) || planted(email, card);
  /** The boards that a chat, or a message, brings words from: their IDs. */
  const far = (email, card) => JSON.parse(q.get.get(String(email).toLowerCase(), card)?.far ?? '[]');
  /** A run (agent.js) read what's on these cards. any: what it read is from outside whatever card it's on, like a file. */
  function read(r, cards = [], any = false) {
    if (!r.readOn) {
      r.readOn = new Set();
      if (r.begins && talks.said(r.email, r.card).every((x) => x.id === r.wish))
        if (!far(r.email, r.card).length || !waits(r.email, r.card)) q.drop.run(r.email, r.card);
    }
    for (const id of [r.card, ...cards]) r.readOn.add(id);
    if (!r.wary) {
      const from = any || r.strange || r.far || has(r.email, r.card) || has(r.email, r.wish) ? null : outside(r.email);
      r.wary = !from || [...r.readOn].some((id) => from.has(id));
    }
    r.readFrom = [
      ...new Set([
        ...(r.readFrom || []),
        ...far(r.email, r.card),
        ...far(r.email, r.wish),
        ...(r.duty?.share?.far || []),
        ...(r.far || []),
      ]),
    ];
    if (r.wary) q.put.run(r.email, r.card, now(), JSON.stringify(r.readFrom));
    return r.wary;
  }
  /** A message that brings along what was read elsewhere (plans.js): the chat it's in counts from the run it starts. */
  const mark = (email, wish, boards) =>
    q.put.run(String(email).toLowerCase(), wish, now(), JSON.stringify([...new Set(boards)]));
  return { has, far, read, mark };
}
