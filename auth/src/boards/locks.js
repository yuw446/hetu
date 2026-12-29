// Cards marked as sensitive. Changing one needs a fresh check that it's really them (check.js, the step 'unlock'), which opens the
// sensitive cards of one board for a while, for the browser it was made in.
//
// - There are two kinds. A locked card is read by AIs and changed only by its owner. A private one isn't read either: unread.js says what that takes in.
//   A row of a kind that isn't known here counts as private, and so does one from before there were kinds.
// - Beside its kind a card can be Live: an agent's use of it, and an agent's change to what feeds it, waits for a yes to just that (agents/live-asks.js,
//   agents/uses.js). Its owner's own changes ask nothing. A card that sends out of Hetu is Live by itself.
// - A stack can be marked. Then each card in it is, and one that's put in later (entering), and they stay so when they're taken out.
// - The mark is kept here, by the card's id, and not in the board: so no older page, version or file can take it off by saving one without it.
// - What changes a card asks here first: desk.js for the board, and ai.js, made.js, patches.js, records.js and server.js for what's kept
//   beside it. The answer is a refusal unless a request from the desk stands behind it and passes the check (during). So an agent, a chain
//   or a timer never gets through, also not while the board is open in a browser.
// - A change is what the card is: its text, prompt, code, settings and cords, and whether it's there. Where it sits, how it looks, running it,
//   its answers and what comes in by a cord are not.
import { AsyncLocalStorage } from 'node:async_hooks';
import { migrate } from '../../desk/boards/layout.js';
import { notesOf } from '../../desk/cards/open-rules.js';
import { flowing } from '../../desk/boards/layers.js';
import { saidOf } from '../../desk/boards/front-rules.js';

/** Where a card sits and how it looks, and that it was started: none of these is a change. */
export const LOOKS = new Set([
  'x',
  'y',
  'w',
  'h',
  'fits',
  'collapsed',
  'sockets',
  'folded',
  'column',
  'arrange',
  'folder',
  'icon',
  'colour',
  'edge',
  'edgeColour',
  'open',
  'view',
  'faces',
  'front',
  'names',
  'wait',
  'frozen',
  'keeps',
]);
/** What the desk writes into the board by itself, from what is kept (and guarded) elsewhere: a note's title, a custom card's name and ports. */
const COPIED = {
  note: ['title'],
  file: ['title', 'file'],
  item: ['title'],
  items: ['title'],
  made: ['title', 'ports', 'api'],
  pd: ['title', 'ports'],
  chain: ['title'],
  folder: ['title'],
  part: ['title'],
  listen: ['on'],
  spot: ['on'],
};
/** Whether the desk writes this into a card of that kind by itself. */
export const copiedOn = (app, key) => !!COPIED[app]?.includes(key);
/** A card as text, without how it only looks or lies, and what it copies from elsewhere. */
export const sense = (p) =>
  JSON.stringify(
    Object.entries(p)
      .filter(([k]) => !LOOKS.has(k) && !COPIED[p.app]?.includes(k))
      .sort(([a], [b]) => (a < b ? -1 : 1)),
  );
/** What feeds it stays the same question while a card is frozen, since it's back the moment it's unfrozen. */
const asIfAwake = (layout) =>
  layout.panes.some((p) => p.frozen) ? { ...layout, panes: layout.panes.map(({ frozen, ...p }) => p) } : layout;
/** The cords at a card, and those past a card beside it that's passed by (desk/boards/layers.js), also from outside the board card that it's in ('<card>.<inner card>'). */
const cordsAt = (layout, id) =>
  [...new Set([...layout.cables, ...(layout.panes?.length ? flowing(asIfAwake(layout)).cables : [])])]
    .filter((c) => [c.from, c.to].some((x) => x.split('.').includes(id)))
    .map(
      (c) =>
        `${c.from} ${c.out} ${c.to} ${c.in}${c.nth || c.as || c.style ? ` ${c.nth || ''} ${c.as || ''} ${c.style || ''}` : ''}`,
    )
    .sort()
    .join('\n');

/** What a row says: its kind, and whether it's Live. One that isn't known here is both: private, as an older Hetu reads it, and Live. */
const SAYS = {
  '': ['private', false],
  locked: ['locked', false],
  private: ['private', false],
  live: ['', true],
  'locked live': ['locked', true],
  'private live': ['private', true],
};
const read = (kind) => (Object.hasOwn(SAYS, kind) ? SAYS[kind] : ['private', true]),
  /** Kinds of cards that reach something outside Hetu that can't be taken back. */
  ALWAYS_LIVE = new Set(['send', 'api']);
/** Which kind closes more. */
export const RANK = { locked: 1, private: 2 };
/** The ids of the cards in a stack, and in the stacks in it. */
export function within(panes, stack) {
  const all = new Set([stack]);
  for (const id of all) for (const p of panes) if (p.folder === id) all.add(p.id); // a Set takes in what's added on the way
  all.delete(stack);
  return [...all];
}
const inside = (panes, stack) => within(panes, stack).sort().join(' ');

export const MOST_SENSITIVE = 500;
const FOR_AGENT =
  'Fran marked this card as sensitive, so only Fran changes it, on the desk. Nothing was changed. Say what you’d change, and go on without it.';

/** boards(email): their boards, [{ id, name, layout }]. told(email): marks were put on or taken off. */
export function makeLocks({ db, boards, told = () => {}, now = Date.now }) {
  db.exec(
    'CREATE TABLE IF NOT EXISTS desk_sensitive (email TEXT NOT NULL, card TEXT NOT NULL, at INTEGER NOT NULL, PRIMARY KEY (email, card))',
  );
  if (!db.prepare("SELECT 1 FROM pragma_table_info('desk_sensitive') WHERE name = 'kind'").get())
    db.exec("ALTER TABLE desk_sensitive ADD COLUMN kind TEXT NOT NULL DEFAULT ''");
  const q = {
    all: db.prepare('SELECT card, kind FROM desk_sensitive WHERE email = ? ORDER BY at, card'),
    add: db.prepare(
      'INSERT INTO desk_sensitive (email, card, at, kind) VALUES (?, ?, ?, ?) ON CONFLICT (email, card) DO UPDATE SET kind = excluded.kind',
    ),
    drop: db.prepare('DELETE FROM desk_sensitive WHERE email = ? AND card = ?'),
  };
  let madeNow = () => null;
  const who = (email) => String(email).toLowerCase(),
    asking = new AsyncLocalStorage();
  const rows = (email) =>
    q.all.all(who(email)).map((r) => ({ id: r.card, kind: read(r.kind)[0], live: read(r.kind)[1] }));
  /** The cards that are locked or private. One that's only Live isn't among them. */
  const list = (email) =>
    rows(email)
      .filter((r) => r.kind)
      .map((r) => r.id);
  /** Each marked card's kind: 'locked' or 'private'. */
  const kinds = (email) =>
    new Map(
      rows(email)
        .filter((r) => r.kind)
        .map((r) => [r.id, r.kind]),
    );
  /** The cards marked as Live, and with those the ones that are by what they are. */
  const marked = (email) =>
      new Set(
        rows(email)
          .filter((r) => r.live)
          .map((r) => r.id),
      ),
    lives = (email) =>
      new Set([
        ...marked(email),
        ...boards(who(email)).flatMap((b) => b.layout.panes.filter((p) => ALWAYS_LIVE.has(p.app)).map((p) => p.id)),
      ]);
  const privates = (email) => new Set([...kinds(email)].filter(([, k]) => k === 'private').map(([id]) => id));

  /** Do fn for a request from the desk. ask(board) lets a change to a sensitive card there through, or throws what the page needs to hear.
   *  It ends with the request, so what goes on after it (a chain that was started) doesn't carry it along. */
  async function during(ask, fn) {
    const mine = { ask };
    try {
      return await asking.run(mine, fn);
    } finally {
      mine.ask = null;
    }
  }
  /** null when a change on this board may go on, or the refusal. */
  function need(board) {
    const s = asking.getStore();
    if (!s?.ask) return { status: 423, error: FOR_AGENT, locked: board };
    s.ask(board);
    return null;
  }
  /** Every board with a sensitive card that fits has to be open. */
  function needFor(email, fits) {
    const e = who(email),
      marked = new Set(list(e));
    if (!marked.size) return null;
    for (const b of boards(e))
      if (b.layout.panes.some((p) => marked.has(p.id) && fits(p))) {
        const no = need(b.id);
        if (no) return no;
      }
    return null;
  }
  /** Whether what's in a card may be changed now, or what several cards share: a note, or an artifact. */
  const card = (email, id) => needFor(email, (p) => p.id === id);
  const piece = (email, id) => needFor(email, (p) => notesOf(p).includes(id));
  const made = (email, id) => needFor(email, (p) => p.made === id);
  /** Whether something that takes in a whole board may be done to it: deleting it, or going back to a version. */
  function whole(email, id) {
    const e = who(email),
      marked = new Set(list(e));
    return marked.size &&
      boards(e)
        .find((b) => b.id === id)
        ?.layout.panes.some((p) => marked.has(p.id))
      ? need(id)
      : null;
  }
  /** Whether what a page copied onto a custom card is what the card had, or what its artifact says now. */
  function copied(e, old, then) {
    const has = (p, k) => JSON.stringify(p?.[k]) ?? '',
      other = COPIED.made.filter((k) => has(then, k) !== has(old, k));
    if (then.app !== 'made' || !other.length) return true;
    const a = madeNow(e, then.made),
      right = a && migrate({ panes: [{ ...then, ...a }] }).panes[0];
    return !!right && other.every((k) => has(then, k) === has(right, k));
  }
  /** Whether a board may be saved like this. was: as it is now, or null for a new one. */
  function layout(email, id, was, next) {
    const e = who(email),
      marked = list(e);
    if (!marked.length) return null;
    const named = new Set([...(was ? was.panes : []), ...next.panes].map((p) => p.id)),
      ends = new Set(
        [...(was?.cables || []), ...next.cables].flatMap((c) => [...c.from.split('.'), ...c.to.split('.')]),
      );
    for (const m of marked) {
      // What's in a marked stack is changed by whoever may change the stack. Its owner needs no check for that: a mark is never lost by it.
      if (!asking.getStore()?.ask && inside(was?.panes || [], m) !== inside(next.panes, m)) return need(id);
      // What a stack says of it on its front is a change when it's new: it could give a control of it another name. Taking that away isn't.
      const said = new Set(saidOf(was?.panes || [], m));
      if (saidOf(next.panes, m).some((x) => !said.has(x))) return need(id);
      if (!named.has(m) && !ends.has(m)) continue;
      // All of them with this id, though a board holds one (migrate): so a second can't stand behind the first.
      const [olds, thens] = [was?.panes || [], next.panes].map((l) => l.filter((p) => p.id === m)),
        old = olds[0],
        then = thens[0];
      if (olds.length > 1 || thens.length > 1) return need(id);
      if (!old && then) {
        // It comes from another board, which has to be open to let it go, or from nowhere: then its deletion is being undone.
        const from = boards(e).find((b) => b.id !== id && b.layout.panes.some((p) => p.id === m)),
          no = from && need(from.id);
        if (no) return no;
      } else if (
        (old && (!then || sense(old) !== sense(then) || !copied(e, old, then))) ||
        cordsAt(was || { cables: [] }, m) !== cordsAt(next, m)
      )
        return need(id);
    }
    return null;
  }
  /** What an agent hears about a card it would change, whoever has the board open, or null. */
  const agent = (email, id) => (list(email).includes(id) ? { status: 423, error: FOR_AGENT } : null);

  /** Mark cards as one kind, or take the mark off (''), which the caller has checked. true is private. Answers which of them changed. */
  function set(email, ids, kind) {
    const e = who(email),
      to = kind === true ? 'private' : kind || '',
      had = kinds(e),
      news = ids.filter((id) => (had.get(id) || '') !== to);
    write(e, news, () => to);
    return news;
  }
  /** Mark cards as Live, or take that off, whatever their kind. Answers which of them changed. */
  function setLive(email, ids, on) {
    const e = who(email),
      had = marked(e),
      news = ids.filter((id) => had.has(id) !== on);
    write(e, news, null, () => on);
    return news;
  }
  function write(e, ids, kindOf, liveOf) {
    const had = new Map(rows(e).map((r) => [r.id, r]));
    for (const id of ids) {
      const row = had.get(id),
        kind = kindOf ? kindOf(id) : row?.kind || '',
        live = liveOf ? liveOf(id) : !!row?.live,
        to = [kind, live ? 'live' : ''].filter(Boolean).join(' ');
      if (to) q.add.run(e, id, now(), to);
      else q.drop.run(e, id);
    }
    if (ids.length) told(e);
  }
  /** The cards that a board saved like this puts into a marked stack, and what they become with it: { marks: [[id, kind]], lives: [id] }, or { status, error } when that's too many. */
  function entering(email, was, next) {
    const had = kinds(email),
      alive = marked(email),
      lives = new Set(),
      marks = new Map();
    for (const m of alive) {
      const before = new Set(within(was?.panes || [], m));
      for (const id of within(next.panes, m)) if (!before.has(id) && !alive.has(id)) lives.add(id);
    }
    for (const [m, kind] of had) {
      const before = new Set(within(was?.panes || [], m));
      for (const id of within(next.panes, m))
        if (!before.has(id) && RANK[kind] > (RANK[had.get(id)] || 0) && marks.get(id) !== 'private')
          marks.set(id, kind);
    }
    const all = new Set([...had.keys(), ...alive, ...marks.keys(), ...lives]);
    return marks.size + lives.size && all.size > MOST_SENSITIVE
      ? { status: 400, error: `${MOST_SENSITIVE} sensitive cards is the most, so that can’t go into a marked stack.` }
      : { marks: [...marks], lives: [...lives] };
  }
  /** Whether a board may be deleted, which takes its closed cards along. closed: their ids. */
  function gone(email, id, closed) {
    const marked = new Set(list(email));
    return whole(email, id) || (closed.some((c) => marked.has(c)) ? need(id) : null);
  }
  return {
    artifacts: (fn) => {
      madeNow = fn;
    }, // (email, id) → the title, ports and api of a card of this artifact, or null
    artifact: (email, id) => madeNow(who(email), id),
    during,
    need,
    list,
    kinds,
    privates,
    lives,
    marked,
    setLive,
    entering,
    card,
    piece,
    made,
    whole,
    gone,
    layout,
    agent,
    set,
  };
}
