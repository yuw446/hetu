// card_saves (../../../src/pictures.js): what a custom card had in it before, for a connected AI that Fran let read it. Who may is in histories.js, and what's in the answer in saves-told.js.
//
// - Reading one counts as reading from outside Hetu, for every card, before the AI gets the words: what it writes counts as text from outside, and what reaches out asks first
//   (app-after.js). When that can't be told everywhere, it gets nothing.
// - Its yes is looked at before that, and once more in the same step as the read.
// - A connected AI has no run with an end, so each gets A_DAY characters in 24 hours.
import { ABOUT, CAN_ASK, listOf, partOf, textOf } from './saves-told.js';

export const A_DAY = 1_000_000;
const DAY = 24 * 3600_000;

/** outside(email, conn): as in page-reads.js. secret(email, text): whether one of this person's own keys is in it. */
export function makeSaveReads({ db, histories, outside, secret = () => false, trail, now = Date.now }) {
  db.exec(
    'CREATE TABLE IF NOT EXISTS desk_histories_read (email TEXT NOT NULL, conn TEXT NOT NULL, at INTEGER NOT NULL, size INTEGER NOT NULL)',
  );
  const q = {
    had: db.prepare(
      'SELECT coalesce(sum(size), 0) AS n FROM desk_histories_read WHERE email = ? AND conn = ? AND at > ?',
    ),
    add: db.prepare('INSERT INTO desk_histories_read (email, conn, at, size) VALUES (?, ?, ?, ?)'),
    old: db.prepare('DELETE FROM desk_histories_read WHERE at <= ?'),
  };
  const no = (message, status = 400) => ({ status, message });
  /** One part of one version, for whoever has a yes now: { out } or { no }. Nothing in here waits. */
  function read(email, conn, card, n, part) {
    const state = histories.one(email, conn, card, n)?.state;
    if (state === undefined) {
      const s = histories.stands(email, conn, card);
      if (s.no) return { no: s.no };
      if (!s.may) return { no: CAN_ASK };
      return {
        no: s.newer.some((x) => x.n === n)
          ? 'That version is newer than what Fran let you read. If you need it, ask again with ask: true.'
          : 'There’s no such version, or it isn’t kept any more. Call without version for the list.',
      };
    }
    if (secret(email, state))
      return {
        no: 'One of Fran’s own keys is in that version, so it isn’t given to an AI. Say so, and go on without it.',
      };
    const got = partOf(textOf(state), part);
    if (!got) return { no: 'That version has no such part.' };
    trail?.act({ do: 'history-read', who: email, conn, card, version: n, part: got.part }); // throws when it can't be written down
    return {
      out: {
        card,
        version: n,
        about: ABOUT,
        ...got,
        ...(got.part < got.parts ? { next: `part: ${got.part + 1} gives the next one.` } : {}),
      },
    };
  }
  async function tool(owner, args, from) {
    const email = String(owner).toLowerCase(),
      conn = from?.conn || '',
      { card, version, part = 1, ask, why } = args && typeof args === 'object' ? args : {};
    const s = histories.stands(email, conn, card);
    if (s.no) return no(s.no);
    if (ask === true)
      return s.may && !s.newer.length
        ? no('You may read all there is already. Call without ask.')
        : histories.ask(email, conn, card, why);
    if (!s.may) return no(CAN_ASK);
    if (version === undefined) return { status: 200, card, ...listOf(s) };
    if (!Number.isInteger(version)) return no('version is a number from the list.');
    const full = () => q.had.get(email, conn, now() - DAY).n >= A_DAY,
      FULL = 'That’s as much of older content as you may read in a day. Go on with what you have.';
    if (full()) return no(FULL);
    if (!s.saves.some((x) => x.n === version)) return no(read(email, conn, card, version, part).no);
    if (!outside || !(await outside(email, conn)))
      return no('Hetu couldn’t get ready for what may be other people’s words just now. Try again in a moment.', 503);
    if (full()) return no(FULL);
    try {
      const got = read(email, conn, card, version, part);
      if (got.no) return no(got.no);
      q.old.run(now() - DAY);
      q.add.run(email, conn, now(), got.out.text.length);
      return { status: 200, ...got.out };
    } catch (err) {
      if (err.unwritten) return no(err.message, 503);
      throw err;
    }
  }
  return { read, tool };
}
