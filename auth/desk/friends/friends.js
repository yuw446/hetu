// Showing cards of this board to friends while they use them: the menu's item, the pill in the bar while it's on, and which of their open pages is the one they see.
// The window is in friends-window.js, and what goes out in leading.js. The server decides what may (src/friends/shows.js).
import { fadeAway } from '../shared/fading.js';
import { icon } from '../shared/icons.js';
import { OPEN, api } from '../shared/api.js';
import { get } from '../shared/parts.js';
import { cardsOf, isFolder } from '../boards/folder.js';

const KINDS = new Set(['made', 'slider', 'button']),
  CAN = new Set([...KINDS, 'note']); // a note only by its own tick, so never with a whole stack
/** This page, among those they have open. */
const PAGE = Array.from(crypto.getRandomValues(new Uint8Array(12)), (n) => n.toString(16).padStart(2, '0')).join('');
let h = null,
  now = null, // how it stands, as the server says
  leader = null,
  pill = null,
  at = '', // the board the pill was last drawn on, and the live one's name
  wrote = null, // what friends wrote that they haven't answered for
  lines = null; // wrote.js, once there's something for it

export const call = async (path, body) => {
  try {
    const r = await api(`/desk/api/friends/${path}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body || {}),
    });
    return { ...(await r.json().catch(() => ({}))), ok: r.ok };
  } catch {
    return { ok: false, error: 'Hetu can’t be reached. You may be offline.' };
  }
};
/** What a board is called. */
const named = (id) => h.S.boards.find((x) => x.id === id)?.name || 'Another board';
const where = () => `${h.board()?.id} ${named(now.board)}`;
const mine = () => !!now && now.lead === PAGE;

/** Friends see this page from now on. Another open page of theirs hears that it's not the one any more. */
async function lead() {
  const r = await call('lead', { page: PAGE });
  if (r.ok) return news(r.now);
  h.flash(r.error);
}
function draw() {
  if (!now) {
    fadeAway(pill);
    pill = null;
    return h.clear();
  }
  if (!pill) {
    pill = h.el('button', {
      type: 'button',
      class: 'show-pill',
      'data-own-look': '',
      onclick: () => (mine() ? open(null, now.board) : lead()),
    });
    h.ui.who.before(pill);
  }
  at = where();
  const n = now.preview ? 0 : now.watching,
    away = now.board !== h.board()?.id,
    its = `“${named(now.board)}”`,
    is = now.preview ? 'Preview' : 'Live',
    says = !mine() ? 'Show mine' : away ? `${is}: ${named(now.board)}` : n ? `${is} · ${n}` : is;
  h.fill(pill, icon('eye'), h.el('span', {}, says));
  pill.classList.toggle('on', mine());
  pill.title = mine()
    ? `${now.preview ? 'You preview' : 'Your friends see'} ${its}${away ? ', not this board' : ''}.${n ? ` ${n} watching.` : ''} Open what’s shown, or stop.`
    : now.here
      ? `Your friends see ${its} from another page of yours. Show it from this one instead.`
      : `${its} is live, but none of your pages shows it now. Show it from this one.`;
  pill.setAttribute('aria-label', `${says}. ${pill.title}`);
  h.clear();
}
/** What the server says of it: null when nothing is shown. */
function news(x) {
  const had = mine();
  now = x || null;
  draw();
  if (mine() === had) return leader?.about(now);
  leader?.end();
  leader = null;
  if (mine())
    get('friends/leading.js').then(({ makeLeading }) => {
      if (mine() && !leader)
        leader = makeLeading(h, {
          page: PAGE,
          now,
          lost: () => news(now && { ...now, lead: '' }),
          told: (n) => news({ ...now, watching: n }),
        });
    }, h.missing);
}
/** Go to a board. again: open the window there too. */
function visit(id, again = false) {
  if (h.board()?.id !== id) h.visit(id);
  if (again) open(null, id);
}
/** The window. p: the card or stack it was asked from, or nothing for the whole board. board: another than the one that's open. */
async function open(p = null, board = h.board().id) {
  clearTimeout(h.saving());
  await h.flush().catch(() => {});
  const cards =
    p && isFolder(p)
      ? cardsOf(h.board().layout, p.id)
          .filter((x) => KINDS.has(x.app))
          .map((x) => x.id)
      : null;
  h.openPart('friends/friends-window.js', ({ openFriends }) =>
    openFriends(h, {
      board,
      behind: p && !cards ? p.id : '',
      cards,
      named,
      visit,
      now: () => now,
      news,
      lead,
      call,
      ask: async () => {
        const r = await api('/desk/api/friends').catch(() => null);
        if (r?.ok) news((await r.json()).now);
      },
    }),
  );
}
/** The lines at the foot of cards about what friends write. */
function marks() {
  if (lines) return lines.about(now?.writes || {}, wrote);
  if (!wrote && !Object.keys(now?.writes || {}).length) return;
  get('friends/wrote.js').then(({ makeWrote }) => {
    lines ||= makeWrote(
      Object.assign(Object.create(h), {
        notes: () => get('notes/notes.js'),
        took: (piece) => {
          if (now?.writes) now = { ...now, writes: { ...now.writes, [piece]: 'you' } };
        },
      }),
      { call, heard: (w) => ((wrote = w), marks()) },
    );
    marks();
  }, h.missing);
}
const can = () => h && h.S.friends && !OPEN && !h.S.home;
export const friends = {
  /** What it needs of the desk: el, fill, iconButton, icon, S, ui, board, made, paneEls, paneById, flash, flush, saving, openPart, missing, clear: the bar's right end is laid out anew. */
  begin(desk) {
    h = desk;
  },
  /** The menu's item for a card, a stack or, without one, the board. */
  item: (p = null) =>
    can() && (!p || isFolder(p) || CAN.has(p.app))
      ? { fix: true, label: 'Share live…', icon: 'eye', disabled: h.S.offline, onSelect: () => open(p) }
      : null,
  /** The friend who's writing in this note now, or ''. */
  writes: (piece) => {
    const who = now?.writes?.[piece];
    return who && who !== 'you' ? who : '';
  },
  /** The same, and says so: a press on a note that somebody else has the pen of. */
  refuses: (piece) => {
    const who = friends.writes(piece);
    if (who) h.flash(`${who} is writing in this note. Press Take over at its foot to write yourself.`);
    return !!who;
  },
  /** How a note is held (boards/playing.js, noteHold), and while a friend writes in it too. */
  hold: (piece, held) => ({
    is: () => held.is() || !!friends.writes(piece),
    mayPen: () => held.mayPen() && !friends.writes(piece),
    refuse: () => friends.refuses(piece) || held.refuse(),
  }),
  /** The desk was drawn anew: with another board open, or a new name on the live one, the pill says so. */
  here: () => {
    if (h && now && pill && at !== where()) draw();
  },
  /** x: how it stands. dirty: the boards with something that isn't saved yet. w: what friends wrote (src/friends/visitors.js). */
  news: (x, dirty, w = null) => {
    wrote = w;
    h.unsaved = (id) => dirty.has(id);
    if (can() && JSON.stringify(x || null) !== JSON.stringify(now)) news(x);
    marks();
  },
};
