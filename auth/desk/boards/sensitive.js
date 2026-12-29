// Sensitive cards: a locked one is read by AIs and not changed, a private one isn't read either, and changing
// either asks first whether it's really them (src/boards/locks.js has the rules, and holds them whatever this page
// does). A lock on the card's bar says that it is one. Passing the check opens the sensitive cards of that board for a while: their
// locks open, and so does one in the top bar, where a press closes them again.
import { api } from '../shared/api.js';
import { saidOf } from './front-rules.js';
import { makeCheckTime } from '../settings/check-time.js';

/** What a card is, beside where it sits and how it looks, which stay as they are here when a change is taken back. */
const LOOKS = [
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
];

/**
 * A board with its sensitive cards as they were saved, and everything else as it is here: what's left of a change that wasn't
 * confirmed. base: the board as saved. Answers { layout, back }: back are the cards that have to be drawn again.
 */
export function asSaved(base, mine, marked) {
  const at = (l, id) => l.panes.find((p) => p.id === id),
    touches = (c) => [c.from, c.to].some((x) => x.split('.').some((id) => marked.has(id))),
    key = (c) => `${c.from} ${c.out} ${c.to} ${c.in}`;
  const back = [],
    panes = [];
  // A folder's front that says something new of one goes back too, whole.
  const said = [...marked].filter((id) => {
      const had = new Set(saidOf(base.panes, id));
      return saidOf(mine.panes, id).some((x) => !had.has(x));
    }),
    news = new Set(
      said.flatMap((id) => {
        const had = new Set(saidOf(base.panes, id));
        return mine.panes.filter((f) => saidOf([f], id).some((x) => !had.has(x))).map((f) => f.id);
      }),
    );
  if (news.size)
    mine = {
      ...mine,
      panes: mine.panes.map((f) => {
        if (!news.has(f.id)) return f;
        const { front, names, ...rest } = f,
          old = at(base, f.id) || {};
        back.push(f.id);
        return { ...rest, ...(old.front ? { front: old.front } : {}), ...(old.names ? { names: old.names } : {}) };
      }),
    };
  for (const p of mine.panes) {
    const old = marked.has(p.id) ? at(base, p.id) : null;
    if (!old) {
      if (!marked.has(p.id)) panes.push(p);
      continue;
    } // one that wasn't here came from another board, where it stays
    const kept = {
      ...Object.fromEntries(Object.entries(old).filter(([k]) => !LOOKS.includes(k))),
      ...Object.fromEntries(LOOKS.filter((k) => p[k] !== undefined).map((k) => [k, p[k]])),
    };
    if (JSON.stringify(Object.entries(kept).sort()) !== JSON.stringify(Object.entries(p).sort())) back.push(p.id);
    panes.push(kept);
  }
  const cords = base.cables.filter(touches),
    here = new Map(mine.cables.map((c) => [key(c), c]));
  // A card that was closed comes back, and so does one that had a cord to it.
  for (const p of base.panes)
    if (
      !panes.some((x) => x.id === p.id) &&
      (marked.has(p.id) || cords.some((c) => [c.from, c.to].some((x) => x.split('.')[0] === p.id)))
    )
      panes.push(structuredClone(p));
  const ids = new Set(panes.map((p) => p.id)),
    cables = [...mine.cables.filter((c) => !touches(c)), ...cords.map((c) => here.get(key(c)) || { ...c })].filter(
      (c) => [c.from, c.to].every((x) => ids.has(x.split('.')[0])),
    );
  return {
    layout: {
      ...mine,
      panes,
      cables,
      deck: [...mine.deck.filter((id) => ids.has(id)), ...[...ids].filter((id) => !mine.deck.includes(id))],
    },
    back,
  };
}

/** button(): the lock in the top bar. board(): the open board's id. changed(): draw the cards' locks again. say(text): a line at the top. */
export function makeSensitive({ fill, icon }, { button, board, changed, say }) {
  let cards = new Set(),
    locked = new Set(),
    closed = new Set(),
    live = new Set(),
    open = new Map(),
    timer = 0,
    drawn = '',
    behind = false;
  const time = makeCheckTime({ beside: button, say });
  const isOpen = (id) => (open.get(id) || 0) > Date.now();
  const call = async (path, method, body) => {
    try {
      const r = await api(`/desk/api/sensitive${path}`, {
          method,
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify(body),
        }),
        got = await r.json().catch(() => ({}));
      if (got.sensitive) hear(got.sensitive);
      return r.ok ? got : (got.cancelled || say(got.error || 'That didn’t work. Try again.'), false);
    } catch {
      say('You seem to be offline.');
      return false;
    }
  };
  /** What the server says: { cards, locked: those that are only locked, closed: those that another one's mark closes, live: those marked as Live, open: { board: ms }, behind, unasked: how long risky steps go on without asking }. */
  function hear(now) {
    if (!now) return;
    time.hear(now.unasked);
    cards = new Set(now.cards);
    locked = new Set(now.locked);
    closed = new Set(now.closed);
    live = new Set(now.live);
    behind = !!now.behind;
    open = new Map(Object.entries(now.open).map(([id, ms]) => [id, Date.now() + ms]));
    show();
  }
  function show() {
    clearTimeout(timer);
    const b = button(),
      left = Math.max(0, (open.get(board()) || 0) - Date.now()),
      mins = Math.ceil(left / 60_000);
    b.hidden = !left;
    if (left) {
      const says = `Sensitive cards here can be changed for ${mins} more minute${mins === 1 ? '' : 's'}. Press to lock them.`;
      if (!b.firstChild) fill(b, icon('unlock'));
      b.title = says;
      b.setAttribute('aria-label', says);
      b.dataset.left = `Unlocked, ${mins} min`;
    }
    const next = [...open.values()].filter((at) => at > Date.now());
    if (next.length)
      timer = setTimeout(
        show,
        Math.min(left ? left % 60_000 || 60_000 : Infinity, Math.min(...next) - Date.now()) + 50,
      );
    const now = JSON.stringify([
      behind,
      [...cards],
      [...locked],
      [...closed],
      [...live],
      [...open.keys()].filter(isOpen),
    ]);
    if (now !== drawn) {
      drawn = now;
      changed();
    }
  }
  // The check was passed: open at once, and not only when the server is next asked.
  addEventListener('hetu-checked', (e) => {
    if (e.detail.step === 'unlock') {
      open.set(e.detail.of, Date.now() + 10 * 60_000);
      show();
    }
  });
  let asking = null;
  return {
    hear,
    show,
    isOpen,
    /** Whether this card is one, by its own id. */
    is: (id) => cards.has(id),
    all: () => cards,
    /** 'locked', 'private' or ''. */
    kind: (id) => (!cards.has(id) ? '' : locked.has(id) ? 'locked' : 'private'),
    /** Whether AIs ask before each use of it. */
    isLive: (id) => live.has(id),
    markLive: (ids, on) => call('', 'PUT', { cards: ids, live: on }),
    /** Whether no AI reads it, or not whole, because of another card that's private. */
    isClosed: (id) => closed.has(id),
    /** Whether an AI may still find one by searching, since not everything could be told yet. */
    behind: () => behind,
    /** Ask for the check, unless the board is open already. Answers whether its cards may be changed. */
    unlock: (id) =>
      isOpen(id)
        ? Promise.resolve(true)
        : (asking ||= call('/open', 'POST', { board: id }).finally(() => {
            asking = null;
          })),
    lock: (id) => {
      open.delete(id);
      show();
      return call('/close', 'POST', { board: id });
    },
    /** What making these private closes besides them: { closes, sites, computers }, or false. */
    reach: (ids) => call('/reach', 'POST', { cards: ids }),
    /** kind: 'locked', 'private' or '' for neither. */
    mark: async (ids, kind) => {
      const got = await call('', 'PUT', { cards: ids, kind });
      if (!got) return false;
      if (kind === 'private' && behind)
        say('Private now. AIs may still find it by searching for a moment: Hetu goes on taking it out.');
      const still = got.still?.[0];
      if (still)
        say(
          `AIs still can’t read “${still.name}”${got.still.length > 1 ? ` and ${got.still.length - 1} more` : ''}: ${still.by.length ? `“${still.by[0]}” is private and reaches it.` : 'a private card that’s gone now reached it. Choose “Let AIs read it” again.'}`,
        );
      return true;
    },
  };
}
