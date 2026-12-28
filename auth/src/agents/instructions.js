// What a board's agent is told besides Hetu's own rules (agent-words.js): the Instruction cards on the board "How agents work" (process.js), put together
// here (rules in desk/agents/step-rules.js).
//
// - Only cards on that one board count, by its id. A card like them anywhere else does nothing, and no board from a file can become that board.
// - Only the owner changes them (desk.guard in process.js). The text goes to the owner's own page and with a run of the owner's, and to no tool, X-ray or search.
// - It's no message: it starts no run, gives no work on, uses nothing up and allows nothing. agent-told.js puts it apart from what the owner wrote.
// - Text over the limit isn't taken: what counted before goes on counting, and the card says so.
// - Without the board, or with nothing plugged in there, the words that Hetu comes with count, and the chat says why.
import crypto from 'node:crypto';
import {
  MOST_ALL,
  fits,
  longest,
  partsOf,
  readerOf,
  textOf,
  usualParts,
  withOne,
  withTold,
} from '../../desk/agents/step-rules.js';

/** boardOf(email): the board that says how agents work, or null. */
export function makeInstructions({ db, desk, boardOf }) {
  // The last cards of it that fit, since those count while the board has too much on it.
  db.exec('CREATE TABLE IF NOT EXISTS desk_told (email TEXT PRIMARY KEY, good TEXT NOT NULL)');
  const get = db.prepare('SELECT good FROM desk_told WHERE email = ?'),
    put = db.prepare('INSERT OR REPLACE INTO desk_told (email, good) VALUES (?, ?)'),
    drop = db.prepare('DELETE FROM desk_told WHERE email = ?');
  const lower = (email) => String(email).toLowerCase(),
    good = (e) => JSON.parse(get.get(e)?.good || 'null');
  /** The cards that count now: those on the board if they fit, else the last that did. */
  function heard(e) {
    const b = boardOf(e);
    if (!b) return { why: get.get(e) ? 'gone' : 'none', layout: null };
    if (!readerOf(b.layout)) {
      drop.run(e); // taken off by hand, so nothing of it is missed
      return { why: 'none', layout: null };
    }
    if (!fits(b.layout)) return { why: 'long', layout: good(e) };
    const ids = new Set(b.layout.panes.filter((p) => p.app === 'told').map((p) => p.id)),
      now = JSON.stringify({
        panes: b.layout.panes.filter((p) => ids.has(p.id)),
        cables: b.layout.cables.filter((c) => ids.has(c.from) && ids.has(c.to)),
      });
    if (get.get(e)?.good !== now) put.run(e, now);
    return { why: '', layout: b.layout };
  }
  desk.onChange((email) => {
    const e = lower(email);
    if (get.get(e) || boardOf(e)) heard(e);
  }, 'acts');

  /** What the agent of this board is told: { parts, text, hash, why }. why: '' when it's all from the cards, else long, gone, none or empty. */
  function now(email, board) {
    const { why, layout } = heard(lower(email)),
      own = layout ? partsOf(layout, board) : [],
      parts = own.length ? own : usualParts(),
      text = textOf(parts);
    return {
      parts,
      text,
      hash: crypto.createHash('sha256').update(text).digest('hex'),
      why: why || (own.length ? '' : 'empty'),
    };
  }
  /** For the owner's page. board: the one whose agent it's about, or '' for what counts everywhere. */
  function shown(email, board = '') {
    const e = lower(email),
      { parts, text, why } = now(e, board),
      b = boardOf(e);
    return {
      status: 200,
      board: b?.id || null,
      parts,
      why,
      used: b && readerOf(b.layout) ? longest(b.layout) : text.length,
      most: MOST_ALL,
    };
  }
  /** Put the cards on that board, those that are missing. more: an empty one as well, plugged in. Answers { status, added: its id }. */
  function add(email, more = false) {
    const b = boardOf(lower(email)),
      had = readerOf(b.layout) ? b.layout : withTold(b.layout),
      id = more ? `t-${crypto.randomBytes(6).toString('hex')}` : '',
      layout = more ? withOne(had, id) : had;
    if (!layout) return { status: 400, error: 'That’s as many instructions as there can be.' };
    if (layout === b.layout) return { status: 200 };
    const r = desk.put(email, b.id, { ...b, layout });
    return r.status === 200 ? { status: 200, ...(id ? { added: id } : {}) } : r;
  }
  return { now, shown, add };
}
