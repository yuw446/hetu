// The boards that come with Hetu, for someone who hasn't signed in: the same ones that a new person finds on their desk (src/boards/ours.js).
// Hetu sends them with the page, ready made (src/boards/shown.js), and this puts them on the open board, once each. From then on they're the visitor's, in this browser like the rest.
// One marked asked is a pack from the shelf (src/shelf/packs.js): it's put there only once they press Play it, which opens /?play=<its key>.
//
// doc.given: what became of each, { [key]: { board, closed? } }: which board it is, and the board itself while it's closed.
// doc.made: what custom cards keep, { [card]: { state, kind, called, outs, turn, at } }. The only custom cards here are those on these boards: their
// pages come from Hetu and are sealed off, and no code of anyone else's runs (src/system/README.md, "Without signing in").
import { copied } from './nest.js';
import { ID, MAX_BOARDS, migrate } from './layout.js';

const CARD = /^[a-z0-9-]{1,80}$/,
  KEY = /^[a-z]{1,20}$/,
  NONE = { boards: [], cards: [] },
  MOST = 300_000, // characters one card may keep: a browser gives a site about 5 million
  DAY = 864e5;
const things = (v) => Object.entries(v && typeof v === 'object' && !Array.isArray(v) ? v : {});
const text = (v, max) => (typeof v === 'string' ? v.slice(0, max) : '');

/** What Hetu sent: { boards, cards }. The page may not fetch it, only import it, so each new try is another address. Without it the open board is still there. */
export async function sent(at = globalThis.document?.documentElement.dataset.open) {
  if (!at) return NONE;
  for (let n = 1; n < 5; n++)
    try {
      return await import(n === 1 ? at : `${at}?again=${n}`);
    } catch {
      await new Promise((go) => setTimeout(go, 700 * n));
    }
  return NONE;
}

/** What custom cards keep, as it was stored or came in a file. */
export const cleanMade = (all) =>
  Object.fromEntries(
    things(all)
      .filter(([id, c]) => CARD.test(id) && c && typeof c === 'object')
      .map(([id, c]) => [
        id,
        {
          state: c.state ?? null,
          kind: text(c.kind, 100),
          called: text(c.called, 60),
          outs: Object.fromEntries(
            things(c.outs)
              .filter(([, t]) => typeof t === 'string')
              .slice(-5),
          ),
          turn: Math.trunc(Number(c.turn)) || 0,
          at: Number(c.at) || 0,
        },
      ]),
  );
/** Which of Hetu's boards they were given. board(): how a stored board is checked (local.js). */
export const cleanGiven = (all, board) =>
  Object.fromEntries(
    things(all)
      .filter(([key, g]) => KEY.test(key) && ID.test(String(g?.board)))
      .map(([key, g]) => {
        const closed = g.closed && board(g.closed);
        return [key, { board: String(g.board), ...(closed ? { closed: { ...closed, id: String(g.board) } } : {}) }];
      }),
  );

/** newId(): a random id. now(): the time. answer(status, body), save(doc, body): local.js's own. */
export function makeGiven({ hetu, newId, now, answer, save }) {
  const boardOf = (key) => hetu.boards.find((b) => b.key === key);
  /** One of them as a new board of the visitor's, with ids of its own: { board, made }. */
  function anew(x, position) {
    const { layout, ids } = copied(x.layout, () => `p-${newId().slice(0, 16)}`);
    return {
      board: { id: `b-${newId().slice(0, 16)}`, name: x.name, position, version: 1, layout: migrate(layout) },
      made: cleanMade(Object.fromEntries(things(x.saved).map(([id, state]) => [ids.get(id), { state, at: now() }]))),
    };
  }
  const after = (doc) => Math.max(0, ...doc.boards.map((b) => b.position)) + 1;
  /** Put this one on the desk. */
  function put(doc, x) {
    const { board, made } = anew(x, after(doc));
    return {
      ...doc,
      boards: [...doc.boards, board],
      made: { ...doc.made, ...made },
      given: { ...doc.given, [x.key]: { board: board.id } },
    };
  }
  /** Those this visitor never had, put after their own boards: { doc, beside: the ids of the new ones }. */
  function give(doc) {
    const beside = [];
    for (const x of hetu.boards)
      if (!x.asked && !doc.given[x.key] && doc.boards.length < MAX_BOARDS) {
        doc = put(doc, x);
        beside.push(doc.given[x.key].board);
      }
    return { doc, beside };
  }
  /** Which boards on the desk are Hetu's: { id: key }. */
  const mine = (doc) =>
    Object.fromEntries(
      things(doc.given)
        .filter(([key, g]) => boardOf(key) && doc.boards.some((b) => b.id === g.board))
        .map(([key, g]) => [g.board, key]),
    );
  /** For the menu, which brings closed ones back. */
  const all = (doc) =>
    hetu.boards.filter((b) => !b.asked || doc.given[b.key]).map(({ key, name, icon }) => ({ key, name, icon }));
  /** What the desk knows of the custom cards there are. */
  const list = () => hetu.cards.map(({ words, heavy, kind, edition, stamp, hosts, ...a }) => a);

  /** …and what it looks at for changes. */
  const versions = () => ({
    made: Object.fromEntries(hetu.cards.map((c) => [c.id, c.version])),
    howtos: Object.fromEntries(hetu.cards.map((c) => [c.id, c.howto])),
  });

  /** Close one, which keeps it. Null when that board isn't one of them. */
  function close(doc, id) {
    const key = mine(doc)[id];
    if (!key) return null;
    const closed = doc.boards.find((b) => b.id === id),
      first = !doc.told,
      next = {
        ...doc,
        told: true,
        boards: doc.boards.filter((b) => b !== closed),
        given: { ...doc.given, [key]: { board: id, closed } },
      };
    return save(next, { ok: true, closed: key, first, ours: mine(next) });
  }
  /** Bring back a closed one as it was left, or with fresh a new one in its place. */
  function open(doc, key, fresh) {
    const x = boardOf(key),
      g = doc.given[key];
    if (!x) return answer(404, { error: 'Hetu has no board like that.' });
    const on = doc.boards.find((b) => b.id === g?.board);
    if (on) return answer(200, { board: on, ours: mine(doc), made: list() });
    if (doc.boards.length >= MAX_BOARDS) return answer(400, { error: `${MAX_BOARDS} boards is the most.` });
    const as = !fresh && g?.closed;
    const next = as
      ? { ...doc, boards: [...doc.boards, g.closed], given: { ...doc.given, [key]: { board: g.board } } }
      : put(doc, x);
    const { board } = next.given[key];
    return save(next, {
      board: next.boards.find((b) => b.id === board),
      ours: mine(next),
      made: list(),
      ...(as ? {} : { fresh: true }),
    });
  }

  /** Without what's kept for cards that have been on no board for a day: until then an undo can bring one back. */
  function tidy(doc) {
    const on = new Set(
      [...doc.boards, ...things(doc.given).flatMap(([, g]) => g.closed || [])].flatMap((b) =>
        b.layout.panes.map((p) => p.id),
      ),
    );
    return Object.fromEntries(Object.entries(doc.made).filter(([id, c]) => on.has(id) || c.at > now() - DAY));
  }
  /** What a card keeps, and what it's emptied of. */
  function card(doc, id, act, method, b) {
    const had = doc.made[id] || cleanMade({ [id]: {} })[id],
      put = (c, body = { ok: true }) =>
        save({ ...doc, made: { ...tidy(doc), [id]: { ...had, ...c, at: now() } } }, body);
    if (method === 'GET' && !act) return answer(200, had);
    if (method === 'DELETE' && act === 'saved/older') return answer(200, { older: 0 }); // none are kept here
    if (method === 'DELETE' && act === 'saved/all') return put({ state: null, turn: had.turn + 1 }, { older: 0 });
    if (method !== 'PUT' || act) return null;
    if (b.state !== undefined) {
      if (typeof b.state !== 'string' || b.state.length > MOST)
        return answer(413, { error: 'That’s more than a card can keep in this browser.' });
      // Another tab emptied it: what this one has is from before that.
      if (had.turn && b.turn !== had.turn)
        return answer(409, { error: 'What this card saved was changed in another tab.', turned: true });
      return put({ state: JSON.parse(b.state) });
    }
    if (typeof b.out?.text === 'string' && b.out.text.length <= MOST)
      return put({ outs: { ...had.outs, [text(b.out.name, 60)]: b.out.text } });
    if (b.called !== undefined) return put({ called: text(b.called, 60) });
    return answer(200, { ok: true }); // how its code went is told to nobody
  }

  /** Answers what the desk asks about custom cards and these boards, or null when it's something that needs signing in. */
  function ask(doc, path, method, b) {
    const its = /^\/desk\/api\/ours\/([a-z]+)$/.exec(path);
    if (its && method === 'POST') return open(doc, its[1], !!b.fresh);
    if (path === '/desk/api/made/backs') return answer(200, { backs: {} });
    const saved = /^\/desk\/api\/made\/cards\/([a-z0-9-]{1,80})(?:\/(.+))?$/.exec(path);
    if (saved) return card(doc, saved[1], saved[2], method, b);
    const one = /^\/desk\/api\/made\/([a-z0-9]{6,40})(\/howto)?$/.exec(path),
      a = one && method === 'GET' && hetu.cards.find((c) => c.id === one[1]);
    if (!a) return one && method === 'GET' ? answer(404, { error: 'This card isn’t part of Hetu any more.' }) : null;
    const { words, ...more } = a;
    return answer(200, one[2] ? { text: words, stamp: a.howto || '', by: 'you' } : more);
  }
  return { give, mine, all, list, versions, close, ask };
}
