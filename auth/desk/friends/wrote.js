// What friends write in notes, on the owner's board: a line at the foot of a note while one writes there and once they wrote, what changed, the way back, and a line on each
// card that waits because their words reach it. The server says all of it (src/friends/writing.js, visitors.js).
import { changeIn } from '../agents/words-changed.js';
import { changes } from '../custom/difference.js';
import { api } from '../shared/api.js';
import { fadeAway } from '../shared/fading.js';
import { showWindow } from '../shared/typing.js';

const LOOKS = 500, // ms between two looks at which notes are open to write in, while there are some that friends may write in
  KEEP = 10_000;
/** mira@example.com as "mira". The whole address shows with the mouse on it. */
const short = (who) => who.split('@')[0];
const names = (all) => {
  const list = all.map(short);
  return list.length > 2 ? `${list.length} friends` : list.join(' and ');
};

/** h: as friends.js has it. call(path, body): ask Hetu. heard(x): what friends wrote, as the server says now. seen(piece): friends may see a note as it is now. */
export function makeWrote(h, { call, heard, seen }) {
  const { el, iconButton } = h;
  const lines = new Map(), // card → { key, node }
    mine = new Map(); // piece → when this page last said that it's open to write in
  let writes = {},
    wrote = null,
    waits = [], // notes with words of an agent that friends don't see yet (src/friends/stays.js)
    last = {}, // piece → the newest version of a friend's that this page has shown
    timer = 0;
  const button = (text, onclick, cls = '') => el('button', { type: 'button', class: cls || null, onclick }, text);
  const who = (all) => el('b', { title: all.join(', ') }, names(all));

  async function tell(body, node) {
    const r = await call('wrote', body);
    if (r.ok) heard(r.wrote ?? null);
    else if (!r.since) says(node, r.error || 'That didn’t work. Try again in a moment.');
    return r;
  }
  const says = (node, text) => {
    node.querySelector('p').textContent = text;
  };
  /** They take the pen. What the friend typed last arrives first, and then the note opens to write in. */
  async function takeOver(card, piece) {
    const r = await call('pen', { piece, do: 'take' });
    if (!r.ok) return h.flash(r.error);
    writes = { ...writes, [piece]: 'you' };
    mine.set(piece, performance.now());
    h.took(piece);
    draw();
    await (await h.notes()).freshNote(piece);
    h.paneEls
      .get(card)
      ?.querySelector('.notes > .notes-view')
      ?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
  }
  async function goBack(piece, node) {
    const r = await tell({ do: 'back', piece }, node);
    if (!r.since) return;
    // Someone wrote after them: that would go too, so it's asked.
    says(node, r.error);
    node.querySelector('.acts').replaceChildren(
      button('Keep it', () => {
        lines.get(node.dataset.for).key = '';
        draw();
      }),
      button('Go back anyway', () => tell({ do: 'back', piece, sure: true }, node)),
    );
  }

  // ---------- what changed ----------
  async function seeChange(piece, { who: all, first, last }, title) {
    const read = async (n) => {
      const r = await api(`/desk/api/notes/${piece}/versions/${n}`).catch(() => null);
      return r?.ok ? (await r.json()).version : null;
    };
    const [was, now] = await Promise.all([read(first), read(last)]);
    if (!was || !now)
      return h.flash(
        'What changed can’t be read just now. The versions are in the note, under Content version history.',
      );
    const [a, b] = [was, now].map((v) => String(v.body ?? v.content).split('\n')),
      found = changes(a, b);
    const passage = ({ from, to, lines: come }) => {
      const parts = changeIn(a.slice(from, to).join('\n').trim(), come.join('\n').trim());
      return el(
        'li',
        {},
        el(
          'pre',
          { class: 'note-text' },
          ...parts
            .filter((x) => x.text)
            .map((x) => (x.is === 'same' ? x.text : el(x.is === 'was' ? 'del' : 'ins', {}, x.text))),
        ),
      );
    };
    const dialog = el(
      'dialog',
      { class: 'connect wrote-look', 'aria-labelledby': 'wrote-head' },
      el(
        'div',
        { class: 'connect-body' },
        el(
          'header',
          {},
          el('h2', { id: 'wrote-head' }, `What ${names(all)} changed in “${title}”`),
          iconButton('close', 'Close', () => dialog.close()),
        ),
        found.length ? el('ul', {}, ...found.map(passage)) : el('p', {}, 'The words are the same as before.'),
      ),
    );
    dialog.addEventListener('close', () => fadeAway(dialog));
    document.body.append(dialog);
    showWindow(dialog);
  }

  // ---------- the lines ----------
  const line = (card, words, ...acts) =>
    el(
      'div',
      { class: 'wrote-line card-root card-fade', 'data-for': card },
      el('div', { class: 'card-bar' }, el('p', { role: 'status' }, ...words), el('span', { class: 'acts' }, ...acts)),
    );
  /** What this card's line says now: { key, make }, or null. */
  function lineOf(p) {
    if (p.app === 'note' && p.piece) {
      const now = writes[p.piece],
        was = wrote?.notes[p.piece];
      if (now && now !== 'you')
        return {
          key: `now ${now}`,
          make: () =>
            line(
              p.id,
              [who([now]), ' is writing'],
              button('Take over', () => takeOver(p.id, p.piece)),
            ),
        };
      if (was)
        return {
          key: `was ${was.who} ${was.first} ${was.last}`,
          make: () => {
            const node = line(
              p.id,
              [who(was.who), ' wrote here'],
              button('Go back', () => goBack(p.piece, node)),
              button('Changes', () => seeChange(p.piece, was, p.name || p.title || 'this note')),
              iconButton('close', 'Keep it and put this away', () => tell({ do: 'saw', piece: p.piece }, node)),
            );
            return node;
          },
        };
      if (waits.includes(p.piece))
        return {
          key: 'waits',
          make: () =>
            line(
              p.id,
              ['Not shown to friends yet'],
              button('Let them see it', () => seen(p.piece)),
            ),
        };
    }
    const note = wrote?.stopped[p.id];
    if (!note) return null;
    const from = h.paneById(note);
    return {
      key: `stop ${note}`,
      make: () => {
        const node = line(
          p.id,
          ['Waits: a friend wrote in ', el('b', {}, from?.name || from?.title || 'a note')],
          button('Let it go on', () => tell({ do: 'let', card: p.id }, node)),
        );
        return node;
      },
    };
  }
  function draw() {
    for (const [id, pane] of h.paneEls) {
      const p = h.paneById(id),
        next = p && lineOf(p),
        had = lines.get(id);
      if (had && had.key === next?.key && had.node.isConnected) continue;
      had?.node.remove();
      lines.delete(id);
      if (!next) continue;
      const node = next.make();
      pane.querySelector(':scope > .pane-body')?.after(node);
      lines.set(id, { key: next.key, node });
    }
    for (const id of lines.keys()) if (!h.paneEls.has(id)) lines.delete(id);
  }
  /** A note they have open to write in is theirs until they leave it: friends see that. */
  function look() {
    if (wrote || waits.length || Object.keys(writes).length) draw(); // a card that was made anew has no line yet
    const t = performance.now(),
      open = new Set();
    for (const [id, pane] of h.paneEls) {
      const p = h.paneById(id);
      if (p?.piece && p.piece in writes && pane.querySelector('.notes.writing')) open.add(p.piece);
    }
    for (const piece of open)
      if (!(t - mine.get(piece) < KEEP)) {
        const isNew = !mine.has(piece);
        mine.set(piece, t);
        call('pen', { piece, do: isNew ? 'take' : 'keep' });
      }
    for (const [piece, at] of mine)
      if (!open.has(piece) && t - at > 1500) {
        mine.delete(piece);
        call('pen', { piece, do: 'free' });
      }
  }
  return {
    about(x, w, held = []) {
      const before = JSON.stringify(writes);
      writes = x;
      wrote = w;
      waits = held;
      // What they wrote shows at once, and what came back with "Go back" too.
      const now = Object.fromEntries(Object.entries(w?.notes || {}).map(([piece, n]) => [piece, n.last]));
      for (const piece of new Set([...Object.keys(now), ...Object.keys(last)]))
        if (now[piece] !== last[piece]) h.notes().then((n) => n.freshNote(piece), h.missing);
      last = now;
      if (JSON.stringify(x) !== before)
        for (const pane of h.paneEls.values()) pane.querySelector('.notes')?.showHeld?.();
      draw();
      const some = !!w || held.length > 0 || Object.keys(x).length > 0;
      if (some) timer ||= setInterval(look, LOOKS);
      else {
        clearInterval(timer);
        timer = 0;
        mine.clear();
      }
    },
  };
}
