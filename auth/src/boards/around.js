// What's around a card on a board, for X-ray (desk/agents/xray.js): the other boards the same card is on, and what Hetu's graph links it to,
// or links to the notes on its board. look() is for its owner's eyes. forAi() is what may go along with one X-ray question, once its owner added it,
// and forAgent() what an agent gets that asks what's around the selected card (picked.js). Those two hold less: only what's linked to the card itself,
// and nothing that's on a card or board closed to agents, or named by a stranger.
//
// The graph holds one person's apps, so only that person hears what it says. Another owner of this Hetu gets what's on their own boards.
// Every answer is names and reasons, as plain text. Where a thing opens is worked out here from its kind and id, and never taken from the graph's answer.
import { createHash } from 'node:crypto';
import { calledIn } from '../../desk/cards/dress.js';
import { closedTo, line, withoutKeys } from '../agents/xray.js';

export const MOST = 60,
  NOTES = 20,
  FOR_AI = 30; // things in one answer, notes of one board that are looked at, and things an AI gets
const ID = '([A-Za-z0-9_-]{1,80})';
/** Each kind of thing: the app it's in, its id there, and its place in that app. */
const PLACES = [
  ['invento', `^invento:item:${ID}$`, (id) => `#/item/${id}`],
  ['garden', `^garden:thought:${ID}$`, (id) => `#/t/${id}`],
  ['todo', `^todo:task:${ID}$`, (id) => `#task/${id}`],
  ['todo', `^todo:list:${ID}$`, (id) => `#list/${id}`],
  ['erb', `^erb:herb:${ID}$`, (id) => `#/herb/${id}`],
  ['erb', `^erb:formula:${ID}$`, (id) => `#/formula/${id}`],
].map(([app, id, at]) => ({ app, id: new RegExp(id), at }));
/** Why a thing is there: said of a thing the card or note links to, and of one that links to it. of: the note, when it's not the card itself. */
const WHY = {
  MENTIONS: ['named in', 'names'],
  LINKS_TO: ['linked from', 'links to'],
  ABOUT: ['what it’s about:', 'is about'],
  TAGGED: ['a tag on', 'tagged with'],
  IN_BOX: ['the box that holds', 'kept in'],
  IN_INVENTORY: ['the inventory with', 'part of'],
  IN_LIST: ['the list with', 'on'],
  SUBTASK_OF: ['the task above', 'a step of'],
  CITES: ['a source of', 'cites'],
  LOCATED_AT: ['the place of', 'kept at'],
};
const why = ({ rel, back, inferred }, of) => {
  const [out, into] = WHY[rel] || ['linked from', 'links to'];
  return `${rel === 'ABOUT' && !back ? `what ${of} is about` : `${back ? into : out} ${of}`}${inferred ? ', found by its name' : ''}`;
};

/** read(path): the graph's answer, as { status, body }, or null without a graph. graphOwner(): whose apps it holds. appsFor(email): the apps they may open, { name, url }. aiCalled(email, conn): the name of the AI behind a connection. */
export function makeAround({
  desk,
  made,
  read = null,
  graphOwner = () => '',
  isOwner,
  appsFor = () => [],
  aiCalled = () => '',
  log = console,
}) {
  const bad = (error, status) => ({ status, error }),
    who = (e) => String(e || '').toLowerCase();
  const linkOf = (thing, apps) => {
    const box =
      thing.type === 'box' && /^[A-Z]{1,8}-\d{1,6}$/i.test(thing.code || '')
        ? { app: 'invento', path: `b/${thing.code}` }
        : null;
    const at =
        box ||
        PLACES.map((p) => {
          const id = p.id.exec(thing.id)?.[1];
          return id && { app: p.app, path: p.at(encodeURIComponent(id)) };
        }).find(Boolean),
      app = at && apps.find((a) => a.name === at.app);
    return app ? `${app.url}${at.path}` : '';
  };
  /** What stands for a card in the graph. */
  const seedOf = (p) =>
    p.app === 'note' && p.piece
      ? `pieces:note:${p.piece}`
      : p.app === 'item' && p.item
        ? `invento:item:${p.item}`
        : p.app === 'thought' && p.thought
          ? `garden:thought:${p.thought}`
          : p.app === 'entry' && p.of
            ? p.of
            : `desk:card:${p.id}`;
  const sameCard = (p, x) =>
    p.made
      ? x.made === p.made
      : ['note', 'item', 'thought', 'entry'].includes(p.app) && !p.empty && seedOf(x) === seedOf(p);

  /** board alone: which of its cards came from someone else (strange), and which AI of this person's own sent them, by its name (sent: { card: name }). With a card, also what's around it. */
  async function look(email, board, card = null) {
    if (!isOwner(email)) return bad('Not for you.', 403);
    const boards = desk.list(email),
      b = boards.find((x) => x.id === board);
    if (!b) return bad('That board isn’t saved yet. Try again in a moment.', 404);
    const strangers = desk.given(
      email,
      new Set(
        made
          .list(email)
          .filter((a) => a.given)
          .map((a) => a.id),
      ),
    );
    const strange = b.layout.panes.filter((p) => strangers.card(p, b)).map((p) => p.id),
      sent = Object.fromEntries(
        b.layout.panes
          .map((p) => [p.id, strangers.conn(p, b)])
          .filter(([, conn]) => conn)
          .map(([id, conn]) => [id, aiCalled(email, conn) || 'an AI']),
      );
    if (card === null) return { status: 200, strange, sent };
    const p = b.layout.panes.find((x) => x.id === card);
    if (!p) return bad('That card isn’t saved yet. Try again in a moment.', 404);
    const things = [],
      had = new Set([seedOf(p)]),
      add = (key, x) => {
        if (had.has(key)) return;
        had.add(key);
        things.push(x);
      };
    // The same card elsewhere: the same artifact, note or thing.
    for (const x of boards) {
      const y = x.id !== b.id && x.layout.panes.find((y) => sameCard(p, y));
      if (y)
        add(`desk:board:${x.id}`, {
          type: 'board',
          name: x.name,
          why: 'has this card too',
          board: x.id,
          card: y.id,
          ...(strangers.board(x) ? { strange: true } : {}),
        });
    }
    const answer = (graph) => ({
      status: 200,
      strange,
      sent,
      graph,
      things: things.slice(0, MOST),
      ...(things.length > MOST ? { more: things.length - MOST } : {}),
    });
    if (!read || !who(email) || who(email) !== who(graphOwner())) return answer('none');
    const notes = [
      ...new Map(
        b.layout.panes.filter((x) => x.app === 'note' && x.piece && x.id !== p.id).map((x) => [x.piece, x]),
      ).values(),
    ].slice(0, NOTES);
    let around;
    try {
      const r = await read(`/api/around?${[p, ...notes].map((x) => `id=${encodeURIComponent(seedOf(x))}`).join('&')}`);
      if (r.status !== 200 || !r.body?.around) throw new Error(`the graph answered ${r.status}`);
      around = r.body.around;
    } catch (e) {
      log.warn?.(`what’s around a card not read: ${e.message || e}`);
      return answer('down');
    }
    const apps = appsFor(email),
      places = new Map(
        boards.flatMap((x) =>
          x.layout.panes.map((y) => [seedOf(y), { board: x.id, card: y.id, pane: y, strange: strangers.card(y, x) }]),
        ),
      );
    for (const y of b.layout.panes)
      places.set(seedOf(y), { board: b.id, card: y.id, pane: y, strange: strangers.card(y, b) });
    const put = (links, of, note = null) => {
      for (const l of Array.isArray(links) ? links : []) {
        const t = l?.thing;
        if (typeof t?.id !== 'string' || typeof t.label !== 'string') continue;
        const at = places.get(t.id),
          url = at ? '' : linkOf(t, apps);
        add(t.id, {
          type: String(t.type),
          name: ((at?.pane && t.type === 'card' && calledIn(at.pane)) || t.label).slice(0, 200),
          why: why(l, of),
          ...(note ? { note: note.id } : {}),
          ...(at ? { board: at.board, card: at.card, ...(at.strange ? { strange: true } : {}) } : url ? { url } : {}),
        });
      }
    };
    put(around[seedOf(p)], 'it');
    // What names a board's notes say, or are named in, tells what the board is about. The cards on the board itself are on the map already.
    for (const x of b.layout.panes) if (x.app !== 'note') had.add(seedOf(x));
    for (const n of notes) {
      add(seedOf(n), {
        type: 'note',
        name: String(calledIn(n) || 'A note').slice(0, 200),
        why: 'a note on this board',
        note: n.id,
        board: b.id,
        card: n.id,
        ...(strangers.card(n, b) ? { strange: true } : {}),
      });
      put(around[seedOf(n)], `the note “${String(calledIn(n) || 'Untitled').slice(0, 60)}”`, n);
    }
    return answer('ok');
  }

  /** What's linked to these cards of a board and may go to an AI: { graph, cards: [{ card, things }] }, or { status, error }. Each thing says its id, type, name, why it's there, and strange when its name is a stranger's. */
  async function linked(email, board, ids) {
    const e = who(email);
    if (!isOwner(email)) return bad('Not for you.', 403);
    const boards = desk.list(email),
      b = boards.find((x) => x.id === board);
    if (!b) return bad('That board isn’t saved yet. Try again in a moment.', 404);
    if (desk.shutTo(email, b.id)) return bad('What’s on this board isn’t for an AI to read.', 403);
    const closed = closedTo(desk, made, email),
      strangers = desk.given(
        email,
        new Set(
          made
            .list(email)
            .filter((a) => a.given)
            .map((a) => a.id),
        ),
      ),
      shut = new Set(boards.filter((x) => desk.shutTo(email, x.id)).map((x) => x.id));
    // Every card there is for a thing in the graph. A thing is left out when any of them is closed, on whatever board.
    const places = new Map();
    for (const x of boards)
      for (const p of x.layout.panes) {
        const key = seedOf(p);
        if (!places.has(key)) places.set(key, []);
        places.get(key).push({ x, p });
      }
    const no = (key) => (places.get(key) || []).some(({ x, p }) => shut.has(x.id) || closed(p)),
      theirs = (key) => (places.get(key) || []).some(({ x, p }) => strangers.card(p, x) || strangers.board(x));
    const cards = [...new Set(ids.map(String))]
      .map((id) => b.layout.panes.find((p) => p.id === id))
      .filter((p) => p && !closed(p) && !no(seedOf(p)));
    let graph = 'none',
      got = {};
    if (cards.length && read && e && e === who(graphOwner())) {
      try {
        const r = await read(`/api/around?${cards.map((p) => `id=${encodeURIComponent(seedOf(p))}`).join('&')}`);
        if (r.status !== 200 || !r.body?.around) throw new Error(`the graph answered ${r.status}`);
        got = r.body.around;
        graph = 'ok';
      } catch (err) {
        log.warn?.(`what’s around a card not read: ${err.message || err}`);
        graph = 'down';
      }
    }
    return {
      status: 200,
      graph,
      cards: cards.map((p) => {
        const things = new Map(),
          add = (id, x) => {
            if (id !== seedOf(p) && !things.has(id)) things.set(id, { id, ...x });
          };
        for (const x of boards)
          if (x.id !== b.id && !shut.has(x.id) && x.layout.panes.some((y) => sameCard(p, y) && !closed(y)))
            add(`desk:board:${x.id}`, {
              type: 'board',
              name: x.name,
              why: 'has this card too',
              ...(strangers.board(x) ? { strange: true } : {}),
            });
        const links = got[seedOf(p)];
        for (const l of Array.isArray(links) ? links : []) {
          const t = l?.thing;
          if (typeof t?.id !== 'string' || typeof t.label !== 'string' || no(t.id)) continue;
          // Of the desk itself only what's there now: a board that may be read, or a card, by the name it has on the desk.
          const on = t.id.startsWith('desk:') ? boards.find((x) => t.id === `desk:board:${x.id}`) : null,
            card = places.get(t.id)?.[0]?.p;
          if (t.id.startsWith('desk:') && (on ? shut.has(on.id) : !card)) continue;
          add(t.id, {
            type: /^[a-z]{1,20}$/.test(t.type) ? t.type : 'thing',
            name: on ? on.name : (t.id.startsWith('desk:') && calledIn(card)) || t.label,
            why: why(l, 'it'),
            ...((on ? strangers.board(on) : theirs(t.id)) ? { strange: true } : {}),
          });
        }
        return { card: p.id, things: [...things.values()] };
      }),
    };
  }
  /** How many of its things each card may bring, so that all of them together stay within the limit. */
  const share = (r) => Math.max(1, Math.floor(FOR_AI / Math.max(1, r.cards.length))),
    called = (x) => line(withoutKeys(x.name)) || 'without a name';
  /** The words that go along with a question, a list for each card that has any, and a stamp of them. The page shows these words, and sends back only the stamp. */
  async function forAi(email, board, ids) {
    const r = await linked(email, board, ids);
    if (r.error) return r;
    const each = share(r),
      cards = r.cards
        .map((c) => {
          const mine = c.things.filter((x) => !x.strange),
            more = mine.length - each;
          return {
            card: c.card,
            lines: [
              ...mine.slice(0, each).map((x) => `${x.type} "${called(x)}": ${x.why}`),
              ...(more > 0 ? [`and ${more} more`] : []),
            ],
          };
        })
        .filter((c) => c.lines.length);
    return {
      status: 200,
      graph: r.graph,
      cards,
      stamp: createHash('sha256')
        .update(JSON.stringify([r.graph, cards]))
        .digest('hex')
        .slice(0, 32),
    };
  }
  /** The same for an agent, as { graph, around: card → [{ id, kind, name, why }] }. Only for the person whose apps the graph holds. */
  async function forAgent(email, board, ids) {
    if (!who(email) || who(email) !== who(graphOwner())) return { graph: 'none', around: new Map() };
    const r = await linked(email, board, ids);
    if (r.error) return { graph: 'none', around: new Map() };
    const each = share(r);
    return {
      graph: r.graph,
      around: new Map(
        r.cards.map((c) => [
          c.card,
          c.things.slice(0, each).map((x) => ({
            id: x.id,
            kind: x.type,
            ...(x.strange ? { from_file: true } : { name: called(x) }),
            why: x.why,
          })),
        ]),
      ),
    };
  }
  return { look, forAi, forAgent };
}
