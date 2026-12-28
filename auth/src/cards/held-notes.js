// Notes on sensitive cards (locks.js) are kept by the pieces service, where agents read and write notes without passing here. So it's told which
// ones they are, and refuses its agents' tools those. It keeps the list itself: when this service is down, they stay held.
// Hetu's graph, which agents search, has copies of those notes and of every board's cards. It's told next, so it lets go of what was closed.
import { notesOf } from '../../desk/cards/open-rules.js';
import { leadsTo } from './lights.js';
import { unread } from '../boards/unread.js';

const AGAIN = 30_000,
  ANYWAY = 10 * 60_000; // ms until it's told again: what it may not know, and what it did (its database may have been put back)

/** Whose notes agents may not change: notes, those they don't read either, and locked, with the cards and artifacts that are closed. */
export function heldNotesOf(desk, email) {
  const { cards, notes, artifacts } = unread(desk, email),
    marked = desk.locks.kinds(email),
    lives = desk.locks.lives(email),
    // What leads to a Live card is changed by an agent only with a yes to just that, and pieces has no such question: so there it isn't at all.
    fed = lives.size ? leadsTo(desk.all(email), lives).cards : new Set(),
    panes =
      marked.size || fed.size ? [...desk.all(email).flatMap((b) => b.layout.panes), ...desk.closed.panes(email)] : [],
    // Those that are read by agents and not changed: on a locked card, or one that leads to a Live card.
    locked = new Set(
      panes
        .filter((p) => marked.has(p.id) || fed.has(p.id) || lives.has(p.id))
        .flatMap(notesOf)
        .filter((n) => !notes.has(n)),
    );
  return { cards, notes, artifacts, locked };
}

/** pieces: { url, token }, email: whose notes it keeps. spaces(): the Work spaces whose notes it keeps too (src/people/profiles.js). graph: { url, token }, or
 *  null without one. It has Personal's alone, so nothing of a space is said to it. */
export function makeHeldNotes({
  desk,
  pieces,
  email,
  spaces = () => [],
  graph = null,
  fetchImpl = fetch,
  every = AGAIN,
  now: clock = Date.now,
}) {
  const told = new Map(); // whose → { all, at }: what was heard last
  let last = Promise.resolve();
  const now = (whose) => {
    const { cards, notes, artifacts, locked } = heldNotesOf(desk, whose);
    const [ids, held, ...rest] = [notes, locked, cards, artifacts].map((x) => [...x].sort());
    return { ids, locked: held, all: JSON.stringify([ids, held, ...rest]) };
  };
  async function say(url, method, token, body, headers = {}) {
    const r = await fetchImpl(url, {
      method,
      body: JSON.stringify(body),
      headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json', ...headers },
      signal: AbortSignal.timeout(10_000),
    });
    await r.body?.cancel();
    return r.ok;
  }
  async function tell(whose) {
    const { ids, locked, all } = now(whose),
      was = told.get(whose);
    if (all === was?.all && clock() - was.at < ANYWAY) return true;
    told.delete(whose); // it may take this and its answer be lost
    try {
      // The notes' own service first: from then on it gives none of them to the graph either.
      if (!(await say(`${pieces.url}/desk/held`, 'PUT', pieces.token, { ids, locked }, { 'x-pieces-email': whose })))
        return false;
      if (graph && whose === email && !(await say(`${graph.url}/api/boards`, 'POST', graph.token, {}))) return false;
      told.set(whose, { all, at: clock() });
      return true;
    } catch {
      return false;
    }
  }
  async function send() {
    let all = true;
    for (const whose of [email, ...spaces()]) all = (await tell(whose)) && all; // one that isn't heard doesn't keep the rest from it
    return all;
  }
  /** Tell them what's held now, one at a time. Answers whether they know. */
  const sync = () => (last = last.then(send, send));
  desk.onChange(() => {
    sync();
  }, 'acts');
  const again = setInterval(sync, every);
  again.unref();
  sync();
  /** Whether something of theirs was marked that an agent may still find: one of the two hasn't heard. It's told again until it has. */
  const behind = (whose = email) => told.get(whose)?.all !== now(whose).all;
  return { sync, behind, stop: () => clearInterval(again) };
}
