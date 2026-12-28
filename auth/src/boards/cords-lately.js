// The cords of a board that were plugged in or unplugged in the last day, for an agent that looks at it (cords_changed of board_get).
// People see the same on the cords themselves (desk/cords/lately.js). Read from the board's versions (history.js), so what one person
// changed within two minutes is one change, and a cord plugged in and pulled again in that time isn't here.
import { cordFor } from './unread.js';

const DAY = 86_400_000,
  VERSIONS = 8, // looked at, so that a board with a long history stays quick to read
  MOST = 20; // cords

/** newestOf(email, id, most): a board's versions, newest first, unpacked. changes(was, now): history.js. */
export function makeCordsLately({ changes, now, newestOf }) {
  /** Newest first: [{ did, cord, by, at }]. closed: the cards no AI reads, whose cords say only what they join. */
  return function cordsLately(email, id, closed) {
    const rows = newestOf(email, id, VERSIONS + 1);
    return rows
      .slice(0, -1) // the oldest is only what the one after it is compared with
      .flatMap((r, i) => (now() - r.at < DAY ? changes(rows[i + 1].doc, r.doc).map((c) => ({ ...c, r })) : []))
      .filter((c) => c.kind === 'plugged' || c.kind === 'unplugged')
      .slice(0, MOST)
      .map((c) => ({
        did: c.kind,
        cord: cordFor({ from: c.card.id, out: c.out, to: c.to.id, in: c.in }, closed),
        by: c.r.by === 'claude' ? 'an agent' : 'a person',
        at: new Date(c.r.at).toISOString(),
      }));
  };
}
