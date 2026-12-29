// A Work chat whose saved conversation got long. Claude Code sums the earlier part up by itself once it's full, which on the big models is near 400,000 tokens,
// and the owner can ask for it sooner: "Summarize and go on" in the menu of the chat's field (desk/agents/talk-who.js). The computer does it (client/CONTRACT.md).
//
// - The messages in Hetu stay as they are. Only what Claude Code works from is a summary then, and that can leave out what was said once, long ago.
// - So what must not get lost goes along again, word for word, with the next message after one, or with the message that asks for one, which Claude Code keeps
//   whole: how the owner wants work done (instructions.js), what was said in the chat, and the last agent's note. What it is and may do goes with every run.
// - Asking takes effect with the next message, as "Start fresh" does, so it costs no run of its own.
// - A computer that doesn't say how much a conversation takes can't be asked either.

/** From how many tokens on it can be asked for: Claude Code sums up nothing smaller, at the smallest size it can be set to. */
export const ENOUGH = 70_000;
const MOST = 1e9;
const count = (v) => (Number.isInteger(v) && v > 0 && v <= MOST ? v : 0);

/** live: run-steps.js, where it shows. moved(email): something changed for an open page. */
export function makeSums({ db, live, moved, now = Date.now }) {
  // By the saved conversation, which can go on in another card's chat. held: how many tokens it takes. renew: it was summed up, and the next message brings all that again.
  db.exec(`CREATE TABLE IF NOT EXISTS desk_agent_sums (chat TEXT PRIMARY KEY, held INTEGER NOT NULL DEFAULT 0, asked INTEGER NOT NULL DEFAULT 0,
    renew INTEGER NOT NULL DEFAULT 0, at INTEGER NOT NULL)`);
  const q = {
    get: db.prepare('SELECT * FROM desk_agent_sums WHERE chat = ?'),
    of: db.prepare(
      'SELECT s.* FROM desk_agent_sums s JOIN desk_agent_chats c ON c.chat = s.chat WHERE c.email = ? AND c.card = ?',
    ),
    all: db.prepare(
      'SELECT c.card, s.held, s.asked FROM desk_agent_sums s JOIN desk_agent_chats c ON c.chat = s.chat WHERE c.email = ?',
    ),
    put: db.prepare('INSERT OR REPLACE INTO desk_agent_sums (chat, held, asked, renew, at) VALUES (?, ?, ?, ?, ?)'),
    old: db.prepare('DELETE FROM desk_agent_sums WHERE chat NOT IN (SELECT chat FROM desk_agent_chats)'),
  };
  const set = (chat, to) => {
    const x = { held: 0, asked: 0, renew: 0, ...q.get.get(chat), ...to };
    q.put.run(chat, x.held, x.asked, x.renew, now());
  };

  /** A run begins on a conversation that goes on, or on none (''). Answers what the run keeps: { chat, sum: it's asked to sum up first, renew: its message brings all again }. */
  function begin(chat, goesOn) {
    const x = goesOn ? q.get.get(chat) : null;
    return { chat, sum: !!x?.asked, renew: !!(x?.asked || x?.renew) };
  }
  /** What the computer says of a summary: { sums: 'begins', 'done' or 'failed', from, to }, in tokens. */
  function heard(r, s) {
    if (r.over || !['begins', 'done', 'failed'].includes(s.sums)) return;
    // One at the very start of a run keeps its message whole. A later one sums that up too.
    const kept = r.renew && !r.late && !r.calls && !r.steps.some((x) => x.do === 'say');
    live.sum(r, { how: s.sums, from: count(s.from), to: count(s.to) });
    if (s.sums === 'begins') return;
    if (s.sums === 'done' && !kept) r.late = true;
    set(r.chat, { asked: 0, ...(r.late ? { renew: 1 } : {}), ...(s.sums === 'done' ? { held: count(s.to) } : {}) });
  }
  /** It answered. held: what the conversation takes now, or nothing from an app that doesn't say. */
  function ended(r, held) {
    if (count(held) || r.renew)
      set(r.chat, { held: count(held), asked: 0, ...(r.late || !r.renew ? {} : { renew: 0 }) });
  }
  /** The owner's press: with the next message, or not after all. Answers what's wrong, or ''. */
  function press(e, card, on) {
    const x = q.of.get(e, String(card));
    if (on && !(x?.held >= ENOUGH)) return 'This chat isn’t long enough to summarize yet.';
    if (x) set(x.chat, { asked: on ? 1 : 0 });
    moved(e);
    return '';
  }
  /** The chats that are long enough: { card: { held, asked } }. */
  const list = (e) =>
    Object.fromEntries(
      q.all
        .all(e)
        .filter((x) => x.held >= ENOUGH)
        .map((x) => [x.card, { held: x.held, asked: !!x.asked }]),
    );
  return { begin, heard, ended, press, list, tidy: () => q.old.run() };
}
