// Changes to a note that the Claude Code in a Work chat suggests: passages of it, not the whole text. Nothing in the note changes until the owner
// presses Apply.
//
// - The edits are made by the pieces service (pieces/src/edits.js), on the note as it is at that moment, so what was written elsewhere in it stays.
//   What they'd do comes from there too, in whole lines, and an Apply says what was read: when it would come out different by now, nothing is saved
//   and the owner reads it anew.
// - It's saved as a version by Claude, and Undo goes back to the one before for a day, while nothing came after it.
// - Whether an agent may change a note at all is asked in one place, refusal(), when it suggests and again at the press. The pieces service refuses the
//   notes on sensitive cards by itself as well, to these and to the MCP's tools (free() in pieces/src/tools.js).
// - It always waits for the press: "Auto allow board changes" is for the board.
// - One waits for each note in a chat, and another takes its place. It goes after a week, with its card, with the note's, with the computer the agent
//   ran on, and when everything is stopped (halt.js).
import crypto from 'node:crypto';
import { heldNotesOf } from '../cards/held-notes.js';
import { CONN } from './agent.js';
import { lined, sentences } from './board-lines.js';

const DAY = 86_400_000,
  WHY = 600,
  SIZE = 40_000,
  MOST = 10; // that wait, for one person
const GONE = { status: 409, error: 'That doesn’t wait any more.' },
  EMOJI_OR_HIDDEN =
    /\p{Extended_Pictographic}\p{Emoji_Modifier}?\ufe0f?(?:\u200d\p{Extended_Pictographic}\p{Emoji_Modifier}?\ufe0f?)*|[\t\n]|[\p{Cc}\p{Cf}\p{Default_Ignorable_Code_Point}\u2028\u2029]/gu,
  HIDDEN = /^[\p{Cc}\p{Cf}\p{Default_Ignorable_Code_Point}\u2028\u2029]$/u,
  /** A note's words as they're shown before a yes: what can't be seen, or turns the words round it, is spelled out. Not so in an emoji, nor tabs and line ends. */
  plainly = (s) =>
    s.replace(EMOJI_OR_HIDDEN, (c) =>
      HIDDEN.test(c) && !/[\t\n]/.test(c) ? `[U+${c.codePointAt(0).toString(16).toUpperCase().padStart(4, '0')}]` : c,
    ),
  plainPart = (p) => Object.fromEntries(Object.entries(p).map(([k, v]) => [k, typeof v === 'string' ? plainly(v) : v])),
  CHANGED = 'The note changed since, so nothing was done. Look at it again.',
  AWAY = 'The notes can’t be reached just now. Try again in a moment.';

/** desk, talks, trail, clients, halted: as in board-offers.js, and fromOf: its read-from.js. edit(email, note, act, body): the pieces service's 'edit' or 'restore'
 *  (noteEditor in readers.js), or null. waits: how long one stands. told(email): something changed for an open page. wrote(email, note): the note did.
 *  mayNote(email, note): whether the boards it's on let Work chats write in it (board-users.js). */
export function makeNoteOffers({
  db,
  desk,
  talks,
  trail,
  clients,
  halted,
  fromOf,
  edit,
  waits,
  told,
  wrote,
  now,
  mayNote = () => true,
}) {
  // card: the chat it's in. at: the note's card. state: waits, broken (its passages aren't there any more), applied or cancelled. was, is: the note's versions before and after it.
  db.exec(`CREATE TABLE IF NOT EXISTS desk_note_offers (email TEXT NOT NULL, card TEXT NOT NULL, note TEXT NOT NULL, id TEXT NOT NULL, note_card TEXT NOT NULL, board TEXT NOT NULL,
      computer TEXT NOT NULL, name TEXT NOT NULL, asks TEXT NOT NULL, parts TEXT NOT NULL, why TEXT NOT NULL DEFAULT '', state TEXT NOT NULL,
      was INTEGER NOT NULL DEFAULT 0, now INTEGER NOT NULL DEFAULT 0, at INTEGER NOT NULL, PRIMARY KEY (email, card, note));`);
  const q = {
    put: db.prepare(
      "INSERT OR REPLACE INTO desk_note_offers (email, card, note, id, note_card, board, computer, name, asks, parts, why, state, at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'waits', ?)",
    ),
    all: db.prepare('SELECT * FROM desk_note_offers WHERE email = ? ORDER BY at'),
    byId: db.prepare('SELECT * FROM desk_note_offers WHERE email = ? AND id = ?'),
    turn: db.prepare('UPDATE desk_note_offers SET state = ?, at = ? WHERE email = ? AND id = ?'),
    done: db.prepare(
      "UPDATE desk_note_offers SET state = 'applied', was = ?, now = ?, at = ? WHERE email = ? AND id = ?",
    ),
    parts: db.prepare('UPDATE desk_note_offers SET parts = ? WHERE email = ? AND id = ?'),
    fixed: db.prepare('UPDATE desk_note_offers SET was = 0 WHERE email = ? AND id = ?'),
    drop: db.prepare('DELETE FROM desk_note_offers WHERE email = ? AND id = ?'),
    old: db.prepare('DELETE FROM desk_note_offers WHERE at < ?'),
  };
  const lower = (email) => String(email).toLowerCase(),
    pending = (r) => ['waits', 'broken'].includes(r.state),
    stampOf = (r) => crypto.createHash('sha256').update(r.parts).digest('hex').slice(0, 16);

  /** Why an agent may not change this note, or ''. Every way by which a chat changes one asks here. done: it was applied already, and may be taken back whatever a board says now. */
  function refusal(e, note, done = false) {
    const held = heldNotesOf(desk, e),
      on = desk
        .list(e)
        .flatMap((b) => b.layout.panes)
        .filter((p) => p.piece === note)
        .map((p) => p.id);
    if (held.notes.has(note) || talks.closedAny(e, on))
      return 'That note is also on a card that’s closed to you, so it stays as it is.';
    if (held.locked.has(note))
      return 'That note is on a card that Fran locked, or that leads to a Live one, so only Fran changes it. Say in your answer what you’d change.';
    if (!done && !mayNote(e, note))
      return 'Fran doesn’t let agents write in the notes of a board it’s on. Say in your answer what you’d change.';
    return '';
  }
  /** Whether one still stands. Else it's gone for good, with the words in it. */
  function stands(e, r) {
    const chat = talks.at(e, r.card),
      its = talks.at(e, r.note_card);
    if (
      chat &&
      !chat.closed &&
      chat.b.id === r.board &&
      its &&
      !its.closed &&
      its.p.piece === r.note &&
      now() - r.at <= (pending(r) ? waits : DAY) &&
      (!pending(r) || clients.has(e, r.computer)) &&
      !(pending(r) && halted.at(e)) &&
      !refusal(e, r.note, !pending(r))
    )
      return true;
    q.drop.run(e, r.id);
    return false;
  }
  /** The pieces service's answer, or { status: 502 } when it can't be reached. */
  const ask = async (...a) => {
    try {
      return await edit(...a);
    } catch {
      return { status: 502, error: AWAY };
    }
  };

  /** A run r, in the chat of the card at { p, b }, suggests a change to the note on the card to. Answers { n: how many changes } or { problem }. */
  async function suggest(r, at, to, { title, edits, why }) {
    const e = r.email,
      note = to.p.app === 'note' && to.p.piece;
    if (!edit || !note) return { problem: 'That card holds no note. edit_note is for the text of a note card.' };
    const no = refusal(e, note);
    if (no) return { problem: no };
    const asks = JSON.stringify({ title, edits });
    if (asks.length > SIZE) return { problem: 'That’s too much for one suggestion. Suggest fewer edits.' };
    const others = q.all
      .all(e)
      .filter((x) => pending(x) && !(x.card === at.p.id && x.note === note) && stands(e, x)).length;
    if (others >= MOST) return { problem: `${MOST} changes to notes wait for Fran already.` };
    const got = await ask(e, note, 'edit', { title, edits, try: true });
    if (got.status !== 200) return { problem: got.error || AWAY };
    if (r.over) return { problem: 'This run is over.' };
    if (!got.parts.length) return { problem: 'The note says that already, so there’s nothing to change.' };
    const id = crypto.randomBytes(12).toString('hex');
    trail.act({ do: 'note-suggested', who: e, conn: CONN, card: at.p.id, board: at.b.id, id, n: got.parts.length });
    q.put.run(
      ...[e, at.p.id, note, id, to.p.id, at.b.id, r.computer, got.note.title, asks],
      ...[JSON.stringify(got.parts), sentences(why, WHY), now()],
    );
    told(e);
    return { n: got.parts.length };
  }
  /** What became of the last ones from this chat, for its agent: only its own words. */
  function forAgent(email, card) {
    const all = q.all.all(lower(email)).filter((r) => r.card === card && now() - r.at <= waits);
    return all.length
      ? {
          suggested_for_notes: all.map((r) => ({
            card: r.note_card,
            ...JSON.parse(r.asks),
            now: {
              waits: 'It still waits for Fran.',
              broken: 'The note is different by now, so it can’t be made any more.',
              applied: 'Fran applied it.',
              undone: 'Fran applied it and took it back.',
              away: 'Fran applied it.',
              cancelled: 'Fran cancelled it. Don’t suggest it again unless Fran asks.',
            }[r.state],
          })),
        }
      : {};
  }
  /** For the desk: those that wait, { id, card, note, at: the note's card, name, parts, why, stamp, from }, and for a day those that were applied, { …, done, undo }. */
  const list = (email) => {
    const e = lower(email);
    return q.all
      .all(e)
      .filter((r) => (pending(r) || r.state === 'applied') && stands(e, r))
      .map((r) => ({
        id: r.id,
        card: r.card,
        note: r.note,
        at: r.note_card,
        name: plainly(r.name),
        parts: JSON.parse(r.parts).map(plainPart),
        ...(r.state === 'applied'
          ? { done: true, undo: r.was > 0 }
          : {
              ...(r.why ? { why: lined(r.why) } : {}),
              ...(r.state === 'broken' ? {} : { stamp: stampOf(r) }),
              ...fromOf(e, r.card),
            }),
      }));
  };

  const busy = new Set(); // whose answer is on its way
  /** The owner's press: { do: 'apply', id, stamp }, { do: 'cancel', id }, { do: 'undo', id } or { do: 'away', id }. The first answer counts. */
  async function answer(email, a) {
    const e = lower(email),
      r = q.byId.get(e, String(a.id));
    if (
      !r ||
      busy.has(r.id) ||
      (['undo', 'away'].includes(a.do) ? r.state !== 'applied' : !pending(r)) ||
      !stands(e, r)
    ) {
      told(e);
      return GONE;
    }
    busy.add(r.id);
    try {
      return await { apply, cancel, undo, away }[a.do](e, r, a.stamp);
    } finally {
      busy.delete(r.id);
      told(e);
    }
  }
  async function apply(e, r, stamp) {
    if (r.state !== 'waits' || stamp !== stampOf(r)) return { status: 409, error: CHANGED };
    const about = { who: e, conn: CONN, card: r.card, board: r.board };
    let entry;
    try {
      entry = trail.act({ do: 'note-applied', phase: 'begin', ...about, of: r.id });
    } catch (err) {
      if (err.unwritten) return { status: 503, error: err.message };
      throw err;
    }
    const got = await ask(e, r.note, 'edit', { ...JSON.parse(r.asks), seen: JSON.parse(r.parts) });
    trail.tell({ id: entry, do: 'note-applied', phase: 'end', ended: got.status === 200 ? 'done' : 'failed' });
    if (got.status === 200) {
      q.done.run(got.before, got.note.version, now(), e, r.id);
      wrote(e, r.note);
      return { status: 200 };
    }
    if (got.status === 409 && got.parts?.length) q.parts.run(JSON.stringify(got.parts), e, r.id);
    else if ([400, 404, 409].includes(got.status)) {
      q.turn.run('broken', r.at, e, r.id);
      return { status: 200, broken: true }; // its box in the chat says so from now on
    } else return { status: got.status, error: got.error || AWAY };
    return { status: 409, error: CHANGED };
  }
  function cancel(e, r) {
    q.turn.run('cancelled', now(), e, r.id);
    trail.tell({ do: 'note-cancelled', who: e, conn: CONN, card: r.card, board: r.board, id: r.id });
    return { status: 200 };
  }
  /** The owner has seen what was done: it goes from the chat, and the note's versions keep it. */
  function away(e, r) {
    q.turn.run('away', r.at, e, r.id);
    return { status: 200 };
  }
  async function undo(e, r) {
    const got = r.was ? await ask(e, r.note, 'restore', { version: r.was, only: r.now }) : { status: 409 };
    if (got.status !== 200) {
      if (![404, 409].includes(got.status)) return { status: got.status, error: got.error || AWAY };
      q.fixed.run(e, r.id);
      return { status: 409, error: 'The note was changed since. Its versions can take it back.' };
    }
    q.turn.run('undone', now(), e, r.id);
    trail.tell({ do: 'note-undone', who: e, card: r.card, board: r.board, id: r.id });
    wrote(e, r.note);
    return { status: 200 };
  }
  /** Everything was stopped: none waits any more. */
  function drop(email) {
    const e = lower(email);
    for (const r of q.all.all(e)) if (pending(r)) q.drop.run(e, r.id);
  }
  return {
    suggest,
    forAgent,
    list,
    answer,
    drop,
    has: (email, id) => !!q.byId.get(lower(email), String(id ?? '')),
    tidy: () => q.old.run(now() - 2 * waits),
  };
}
