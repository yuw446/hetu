import { hasPart, withPart } from '../cords/patch.js';
import { render } from './markdown.js';
import { api as ask, OPEN } from '../shared/api.js';
import { keepWith } from '../shared/whose.js';
import { noteFiles } from './note-files.js';
import { get } from '../shared/parts.js';
import { orderButton } from '../shared/icons.js';
import { holdPage } from '../shared/leaf.js';
import { entriesOf, isDated, splitAt } from './entries.js';
import { wordsBack, wordsTurned } from '../boards/written.js';
import { heldNote } from './note-held.js';
import { makeDrafts } from './drafts.js';
import { withCopy } from './code-copy.js';
import { boxesIn, keepAddress, keepLinks, linkIn, tagsFrom, tickIn, unticked } from './note-lines.js';
// Fran's notes (Hetu's pieces) on the desk. A note lives on a board as a card: it reads as formatted Markdown and
// is written in the same shape when they click it (writer.js). The + panel makes a new one, or finds any note and puts it on the board.
// (An older Notes pane, which listed notes inside a pane, still opens on boards that have one.) Both edit through /desk/api/notes, which Hetu passes on to the pieces service. Every save is a
// version, so nothing is lost: an edit made somewhere else in the meantime (Claude, another device) is shown, and
// they decide whether their text goes on top.

// Never throws: offline answers { ok: false, status: 0 }, so one failed save can't stop the ones after it.
const api = async (path, { method = 'GET', body } = {}) => {
  try {
    const r = await ask(`/desk/api/notes${path}`, {
      method,
      headers: body ? { 'content-type': 'application/json' } : {},
      body: body ? JSON.stringify(body) : undefined,
    });
    const j = await r.json().catch(() => ({}));
    return { ok: r.ok, status: r.status, ...j };
  } catch {
    return { ok: false, status: 0, error: 'You seem to be offline.' };
  }
};
const when = (iso) => {
  const d = new Date(iso),
    now = new Date();
  return d.toDateString() === now.toDateString()
    ? d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })
    : d.toLocaleDateString([], {
        month: 'short',
        day: 'numeric',
        ...(d.getFullYear() !== now.getFullYear() ? { year: 'numeric' } : {}),
      });
};
/** What the row at the bottom says. A problem gets a line of its own where there's little room, and the rest isn't said there. */
const tell = (status, text, bad = false) => {
  status.classList.toggle('bad', bad);
  status.textContent = text;
};

/** A new note, for a card, empty or with this text. Answers its id, or null with the reason. */
export async function makeNote({ title = 'Untitled note', body = '', linked = false } = {}) {
  const r = await api('', { method: 'POST', body: { title, body, ...(linked ? { linked } : {}) } }); // linked: out of a link (links.js)
  return r.ok ? { id: r.note.id } : { id: null, error: r.error || 'The note couldn’t be made just now.' };
}
/** A new note with the text of another, for a copy of its card. Its versions stay with the first one. Answers as makeNote does, with its title. */
export async function copyNote(id) {
  const got = await api(`/${id}`);
  if (!got.ok) return { id: null, error: got.error || 'That note can’t be read just now.' };
  const { title, body, tags, newest, entries } = got.note,
    called = `${title.slice(0, 290)} copy`,
    r = await api('', { method: 'POST', body: { title: called, body, tags } });
  if (!r.ok) return { id: null, error: r.error || 'The note couldn’t be copied just now.' };
  if (newest) {
    // which side new texts go on. Setting that turns the text round, so it's written once more
    const t = await api(`/${r.note.id}/order`, { method: 'PUT', body: { newest } });
    if (t.ok && t.note.body !== body)
      await api(`/${r.note.id}`, { method: 'PUT', body: { title: called, body, tags, version: t.note.version } });
  }
  if (entries) await api(`/${r.note.id}/entries`, { method: 'PUT', body: { newest: entries === 'newest' } });
  return { id: r.note.id, title: called };
}
/** Put a note in the bin, where it stays 30 days. */
export const binNote = (id) => api(`/${id}/bin`, { method: 'POST' });
/** Take it out again. */
export const unbinNote = (id) => api(`/${id}/unbin`, { method: 'POST' });

const inIt = ({ title, body, tags }) => ({ title, body, tags });
const cards = new Set(); // the note cards on the page, each a WeakRef to { id, settled(), heard(note) }
const cardsOf = (id) =>
  [...cards].flatMap((ref) => {
    const c = ref.deref() || void cards.delete(ref);
    return c?.id === id ? [c] : [];
  });
/** Whether all that was written in this note's cards here is in it. */
export const noteSaved = async (id) => !(await Promise.all(cardsOf(id).map((c) => c.settled()))).includes(false);
/** An agent changed this note: its cards show it as it is now. One that's being written in stays, and its next save asks which to keep. */
export async function freshNote(id) {
  const idle = () => cardsOf(id).filter((c) => !c.writing());
  if (!idle().length || !(await noteSaved(id))) return;
  const got = await api(`/${id}`);
  if (got.ok) for (const c of idle()) if (c.version() < got.note.version) c.heard(got.note);
}
/** Before a note is read for a new card: what an earlier card of it still has on its way gets there first (5 s at most), or the new one would show the note without it. */
const othersDone = (id, but) =>
  Promise.race([
    Promise.all([...cards].map((ref) => ref.deref()).map((c) => c?.id === id && c !== but && c.settled())),
    new Promise((go) => {
      setTimeout(go, 5000);
    }),
  ]);
/** Put a note back as it was before they wrote in it (undo), as a new version. step: what onWrote told of. */
export async function rewriteNote(step) {
  if (!(await noteSaved(step.note))) return { error: 'What you wrote last isn’t saved yet.' };
  const got = await api(`/${step.note}`);
  if (!got.ok) return { error: got.error || 'The note can’t be reached just now.' };
  const back = got.note.binned ? null : wordsBack(step.words, inIt(got.note));
  if (!back) return { changed: true };
  const r = await api(`/${step.note}`, {
    method: 'PUT',
    body: { ...inIt(got.note), ...back, version: got.note.version },
  });
  if (!r.ok) return r.status === 409 ? { changed: true } : { error: r.error || 'The note couldn’t be saved just now.' };
  for (const c of cardsOf(step.note)) c.heard(r.note);
  return { now: { ...step, words: wordsTurned(step.words) } };
}

let ticking = Promise.resolve();
/** A custom card ticks a box in a note plugged into it, as a new version (made.js asked them). seen: the text the card was given. by: the card's name.
 *  Only the box changes; when more than ticks changed in the note since, nothing does. Answers { was, now }, { same: true } or { error }. */
export const tickNote = (id, how) => (ticking = ticking.catch(() => {}).then(() => tickNow(id, how)));
async function tickNow(id, { seen, line, on, by = '' }) {
  const here = cardsOf(id),
    heard = (note) => {
      for (const c of here) c.heard(note);
    };
  if (here.some((c) => c.writing())) return { error: 'The note is being written in just now.' };
  if (!(await noteSaved(id))) return { error: 'What you wrote last in the note isn’t saved yet.' };
  for (let n = 0; n < 3; n++) {
    const got = await api(`/${id}`);
    if (!got.ok) return { error: got.error || 'The note can’t be reached just now.' };
    const note = got.note;
    if (note.binned) return { error: 'The note is in the bin.' };
    const to = tickIn(seen, note.body, line, on);
    if (to.changed) {
      heard(note);
      return { error: 'The note has changed since. Look at it again, then tick.' };
    }
    if (to.no) return { error: to.no };
    if (to.same) {
      heard(note);
      return { same: true };
    }
    const r = await api(`/${id}`, {
      method: 'PUT',
      body: { ...inIt(note), body: to.body, version: note.version, card: by },
    });
    if (r.ok) {
      heard(r.note);
      return { was: inIt(note), now: inIt(r.note) };
    }
    if (r.status !== 409) return { error: r.error || 'The note couldn’t be saved just now.' };
  }
  return { error: 'The note keeps changing. Try again in a moment.' };
}

/** Find any note (for the + panel): a box and its results. pick(id) puts that note on the board. */
export function findNotes(h, pick) {
  const { el, fill } = h;
  const search = el('input', {
    type: 'search',
    class: 'notes-search',
    placeholder: 'Find a note',
    'aria-label': 'Find a note',
  });
  const items = el('ul', { class: 'card-pick' });
  let timer = 0;
  const go = async () => {
    const q = search.value.trim();
    const r = await api(q ? `?q=${encodeURIComponent(q)}` : '');
    if (!r.ok) return fill(items, el('li', { class: 'notes-msg' }, r.error || 'Notes can’t be reached just now.'));
    if (!r.notes.length)
      return fill(items, el('li', { class: 'notes-msg' }, q ? 'No note has all of those words.' : 'No notes yet.'));
    fill(
      items,
      r.notes
        .slice(0, 8)
        .map((n) =>
          el(
            'li',
            {},
            el(
              'button',
              { type: 'button', onclick: () => pick(n.id) },
              el('span', {}, n.title, el('small', {}, [when(n.updated), ...n.tags].join(' · '))),
            ),
          ),
        ),
    );
  };
  const later = () => {
    clearTimeout(timer);
    timer = setTimeout(go, 250);
  };
  search.addEventListener('input', (e) => {
    if (!e.isComposing) later();
  });
  search.addEventListener('compositionend', later);
  search.addEventListener('keydown', (e) => e.stopPropagation());
  go();
  return el('div', { class: 'notes-find' }, search, items);
}

/**
 * The inside of a notes pane. h: the desk's helpers { el, fill, iconButton }. pin(id): put that note on the board as
 * a card. onlyId: a card, which shows that one note and no list. onBody(text): called with the note's text when it
 * opens and as they type, or null when it can't be read. words: what marks the names of things (words.js). onWrote(was, now, typing): they changed it, each { title, body, tags }. A card's node has setIncoming([{ title, text }]): what other
 * cards send it, shown under its own text. It goes into the note only when they press save on it. held: whether it's only read now, is(), and refuse(), which asks the same and says so (note-held.js).
 */
export function notesView(
  h,
  {
    pin,
    onlyId = null,
    onTitle = null,
    onBody = null,
    onWrote = () => {},
    startEditing = false,
    words = null,
    held = { is: () => false, refuse: () => false },
  } = {},
) {
  const { el, fill, iconButton, stay } = h;
  const root = el('div', { class: 'notes' }),
    files = noteFiles(h);
  let timer = 0,
    turn = 0,
    current = null,
    boxes = null,
    sending = Promise.resolve(),
    saved = true,
    incoming = [];
  // Saves go one after another; one that fails can't stop the ones after it.
  const queue = (b) => {
    sending = sending.catch(() => {}).then(() => send(b));
  };

  async function list(q = '') {
    await flushNow();
    leave();
    clearTimeout(timer);
    timer = 0;
    current = null;
    boxes = null;
    const search = el('input', {
      type: 'search',
      class: 'notes-search',
      placeholder: 'Find a note',
      value: q,
      'aria-label': 'Find a note',
    });
    const items = el('ul', { class: 'card-pick' });
    // Only the results change as they type; the box stays, so an input method (pinyin) keeps its place.
    const find = () => {
      clearTimeout(timer);
      timer = setTimeout(() => results(items, search.value), 250);
    };
    search.addEventListener('input', (e) => {
      if (!e.isComposing) find();
    });
    search.addEventListener('compositionend', find);
    search.addEventListener('keydown', (e) => e.stopPropagation());
    fill(
      root,
      el('div', { class: 'notes-top' }, search, iconButton('plus', 'New note', create, { class: 'icon notes-new' })),
      items,
    );
    results(items, q);
  }
  async function results(items, q) {
    timer = 0;
    const r = await api(q ? `?q=${encodeURIComponent(q)}` : '');
    if (!r.ok) return fill(items, el('li', { class: 'notes-msg' }, r.error || 'Notes can’t be reached just now.'));
    if (!r.notes.length)
      return fill(
        items,
        el('li', { class: 'notes-msg' }, q ? 'No note has all of those words.' : 'No notes yet. Start one with +.'),
      );
    fill(
      items,
      r.notes.map((n) =>
        el(
          'li',
          {},
          el(
            'button',
            { type: 'button', onclick: () => open(n.id) },
            el('span', {}, n.title, el('small', {}, [when(n.updated), ...n.tags].join(' · '))),
          ),
        ),
      ),
    );
  }

  async function create() {
    const r = await api('', { method: 'POST', body: { title: 'Untitled note', body: '' } });
    if (r.ok) return open(r.note.id, { fresh: true });
    const msg = root.querySelector('.card-pick');
    if (msg) fill(msg, el('li', { class: 'notes-msg' }, r.error || 'The note couldn’t be made just now.'));
  }

  async function open(id, { fresh = false } = {}) {
    await flushNow();
    // Back from Versions with a change that didn't save: their text comes back, not the stored copy.
    if (onlyId && boxes && !saved && current?.id === id) return reopenUnsaved();
    await othersDone(id, root.card);
    const r = await api(`/${id}`);
    if (!r.ok) onBody?.(null);
    if (!r.ok)
      return fill(
        root,
        el('p', { class: 'notes-msg' }, r.error || 'That note can’t be opened.'),
        onlyId ? null : iconButton('back', 'Back to notes', () => list()),
      );
    onTitle?.(r.note.title);
    if (onlyId && !fresh) view(r.note);
    else editor(r.note, { fresh });
  }

  // A link kept on a version says which.
  const wiki = (text) => {
    const { title, v } = linkIn(text);
    return el(
      'span',
      { class: 'wiki', ...(v ? { 'data-v': String(v) } : {}) },
      title,
      v ? el('small', {}, `v${v}`) : null,
    );
  };
  const formatted = (md) => {
    try {
      return withCopy(render(md, { onWiki: wiki, onFile: files.draw }), iconButton);
    } catch {
      return el('pre', {}, md);
    } // anything the formatter can't handle shows as it is
  };
  const drafts = makeDrafts(h, { api, when, formatted });
  let keeping = null,
    notKept = ''; // the text on its way into the note, and why the last one didn't get there
  /** What the cords bring in, each part under the title of the card it comes from. */
  function incomingEl() {
    if (!incoming.length) return null;
    if (boxes)
      return el(
        'p',
        { class: 'notes-in notes-meta' },
        `Text also comes in from ${incoming.map((x) => x.title).join(', ')}. It shows ${current?.newest ? 'over' : 'under'} the note, where you can save it.`,
      );
    return el(
      'div',
      { class: 'notes-in' },
      notKept ? el('p', { class: 'notes-trouble', role: 'alert' }, notKept) : null,
      incoming.map((x, i) =>
        el(
          'section',
          { 'aria-label': `From ${x.title}` },
          fromEl(x, i === 0),
          x.text && current && hasPart(current.body, x.text)
            ? null
            : x.text === null
              ? el('p', { class: 'empty' }, 'This note can’t be read just now.')
              : x.text === undefined
                ? el('p', { class: 'empty' }, 'Loading…')
                : x.text.trim()
                  ? formatted(x.text)
                  : el('p', { class: 'empty' }, 'Nothing in it yet.'),
        ),
      ),
    );
  }
  /** Which card it comes from, and a button to save what's there now. Once the note has that text, it says so instead. */
  function fromEl(x, first) {
    const text = x.text?.trim() ? x.text : '',
      has = text && current && hasPart(current.body, text);
    return el(
      'div',
      { class: 'notes-from' },
      el('span', {}, x.title),
      has
        ? el('span', { role: 'status' }, 'Saved in this note')
        : text && !current?.binned
          ? iconButton(
              'keep',
              OPEN ? 'Save in this note' : 'Save as a new version',
              (e) => {
                e.stopPropagation();
                keep(text);
              },
              { ...(keeping === text ? { 'aria-busy': 'true' } : {}) },
            )
          : null,
      first ? orderEl(turnHere) : null,
    );
  }
  /** Newest or oldest first: what's in the note turns round, and new texts go on that side. The open board keeps no versions, which that takes. */
  function orderEl(press) {
    if (OPEN || !current || current.binned || (!current.newest && isDated(current.body))) return null; // dated entries have a button of their own, over the first
    const order = orderButton(iconButton, (e) => {
      e.stopPropagation();
      press(e.currentTarget);
    });
    order.set(!!current.newest);
    if (turning) order.button.setAttribute('aria-busy', 'true');
    return order.button;
  }
  let blocks = []; // the note's outer blocks, in the order they're written
  /** A note with dated entries: each in a block of its own, with a button for which are on top. That's only how it looks here: its text stays as it's written. */
  function inEntries(page, note) {
    blocks = page.children ? [...page.children] : [];
    const found =
      page instanceof DocumentFragment
        ? entriesOf(
            blocks.map((b) => ({ level: /^H[2-6]$/.test(b.tagName) ? b.tagName[1] - 1 : 0, text: b.textContent })),
          )
        : null;
    if (!found) return page;
    const newest = note.entries ? note.entries === 'newest' : found.newest,
      out = document.createDocumentFragment();
    let first = true;
    for (const { from, to, entry } of found.order(newest)) {
      const mine = blocks.slice(from, to);
      if (!entry) {
        out.append(...mine);
        continue;
      }
      if (first)
        out.append(
          el(
            'div',
            { class: 'notes-order' },
            el('span', {}, `${found.count} entries`),
            note.binned ? null : showOrder(newest).button,
          ),
        );
      first = false;
      // "December 24, evening: a printed shell": the date is a line of its own over the title.
      const head = mine[0],
        start = head.firstChild,
        at = start?.nodeType === 3 && splitAt(head.textContent);
      if (at && at <= start.data.length) {
        const title = start.splitText(at);
        title.data = title.data.replace(/^./u, (c) => c.toUpperCase());
        head.replaceChild(el('span', { class: 'entry-date' }, start.data.trim().replace(/\s*[:：—–-]$/, '')), start);
        head.insertBefore(document.createTextNode(' '), head.childNodes[1] || null);
      }
      out.append(el('section', { class: 'note-entry' }, mine));
    }
    return out;
  }
  function showOrder(newest) {
    const order = orderButton(iconButton, async (e) => {
      e.stopPropagation();
      if (order.button.getAttribute('aria-busy')) return;
      order.button.setAttribute('aria-busy', 'true');
      notKept = '';
      const id = current.id,
        r = await (sending = sending
          .catch(() => {})
          .then(() => api(`/${id}/entries`, { method: 'PUT', body: { newest: !newest } })));
      if (current?.id !== id) return;
      if (r.ok) current.entries = r.note.entries;
      if (boxes) return; // the editor was opened meanwhile
      const at = root.scrollTop;
      view(current);
      root.scrollTop = at;
      if (!r.ok)
        root
          .querySelector('.notes-order')
          ?.after(
            el(
              'p',
              { class: 'notes-trouble', role: 'alert' },
              `Not turned round: ${r.error || 'it couldn’t be reached.'}`,
            ),
          );
      root.querySelector('.notes-order .icon')?.focus({ preventScroll: true });
    });
    order.set(newest);
    return order;
  }
  let turning = false;
  /** Turn it round on the server, after any save that's on its way. Answers what the server said. */
  async function turnRound() {
    if (turning) return null;
    turning = true;
    const r = await (sending = sending
      .catch(() => {})
      .then(() => api(`/${current.id}/order`, { method: 'PUT', body: { newest: !current.newest } })));
    turning = false;
    return r;
  }
  async function turnHere(button) {
    if (turning) return;
    button.setAttribute('aria-busy', 'true');
    notKept = '';
    const id = current.id,
      r = await turnRound();
    if (current?.id !== id) return;
    if (!r.ok) {
      notKept = `Not turned round: ${r.error || 'it couldn’t be reached.'}`;
      return redraw();
    }
    if (boxes) {
      if (!timer && saved) editor(r.note);
      return;
    } // the editor was opened meanwhile
    current = r.note;
    onBody?.(current.body);
    redraw();
    root.scrollTop = 0;
  }
  /** Put a text that came in under the note's own, as a new version, or over it with the newest first. If the note changed somewhere else, it goes with that. */
  async function keep(text) {
    if (keeping !== null) return;
    keeping = text;
    notKept = '';
    redraw();
    const go = async () => {
      let r;
      for (let n = 0, on = current; n < 3; n++, on = r.note) {
        if (hasPart(on.body, text)) return { ok: true, note: on };
        r = on.newest
          ? await api(`/${on.id}/keep`, { method: 'POST', body: { text } })
          : await api(`/${on.id}`, {
              method: 'PUT',
              body: { title: on.title, body: withPart(on.body, text), tags: on.tags, version: on.version },
            });
        if (r.status !== 409) {
          if (r.ok) r.before = on;
          break;
        }
      }
      return r;
    };
    const r = await (sending = sending.catch(() => {}).then(go));
    keeping = null;
    if (!r.ok) {
      notKept = `Not saved: ${r.error || 'it couldn’t be reached.'} Press save to try again.`;
      return redraw();
    }
    if (r.before) onWrote(inIt(r.before), inIt(r.note), false);
    if (boxes) {
      if (!timer && saved) editor(r.note);
      return;
    } // they opened the editor meanwhile
    current = r.note;
    onTitle?.(current.title);
    onBody?.(current.body);
    redraw();
    root.scrollTop = current.newest ? 0 : root.scrollHeight; // to where the next one comes in
  }
  /** Draw a card at rest again, where they were in it. */
  function redraw() {
    const page = root.querySelector('.notes-view');
    if (!page || boxes) return;
    const at = root.scrollTop,
      had = page.contains(document.activeElement),
      on = document.activeElement?.closest('.notes-from'),
      which = document.activeElement?.dataset.icon;
    view(current);
    root.scrollTop = at;
    if (had)
      (
        (on && (root.querySelector(`.notes-from [data-icon="${which}"]`) || root.querySelector('.notes-from .icon'))) ||
        root.querySelector('.notes-view')
      ).focus({ preventScroll: true });
  }
  let shown = '[]';
  root.setIncoming = (parts) => {
    // Scrolled down to what comes in, they stay there as it changes.
    if (
      root.scrollTop > 0 &&
      root.querySelector('.notes-view') &&
      root.scrollTop + root.clientHeight > root.scrollHeight - 4
    )
      queueMicrotask(() => {
        root.scrollTop = root.scrollHeight;
      });
    const now = JSON.stringify(parts.map((x) => [x.title, x.text === undefined ? 0 : x.text]));
    if (now === shown) return; // the same as before: leave their scrolling and selection alone
    shown = now;
    incoming = parts;
    if (boxes) {
      root.querySelector('.notes-in')?.remove();
      const line = incomingEl();
      if (line && boxes.foot.isConnected) boxes.foot.before(line);
    } else if (current && root.querySelector('.notes-view')) {
      const at = root.scrollTop,
        had = root.querySelector('.notes-view') === document.activeElement;
      view(current);
      root.scrollTop = at;
      if (had) root.querySelector('.notes-view').focus({ preventScroll: true });
    }
  };

  /** A card at rest: the note as formatted text. A click (not on a link) opens its editor. */
  function view(note) {
    leave();
    const shownText = withTicks(note),
      written = shownText.trim() ? formatted(shownText) : null,
      boxesHere = written ? [...written.querySelectorAll('li.task > input')] : []; // as they're written, which is how the editor counts them
    const text = written
      ? inEntries(written, note)
      : incoming.length
        ? null
        : el('p', { class: 'empty' }, 'Empty. Click to write.');
    onBody?.(note.body);
    if (timer && boxes) {
      clearTimeout(timer);
      timer = 0;
      queue(boxes);
    }
    current = { ...note };
    boxes = null;
    // The card's bar shows the title, so the view starts with the text.
    const page = el(
      'article',
      { class: 'notes-view', tabindex: '0', 'data-title': note.title },
      note.newest ? [incomingEl(), text] : [text, incomingEl()],
      note.tags.length ? el('p', { class: 'notes-meta' }, note.tags.join(' · ')) : null,
      note.binned ? el('p', { class: 'notes-meta' }, 'In the bin. Open it to take it out.') : null,
    );
    if (!note.binned) for (const b of boxesHere) b.disabled = false;
    const edit = async (how) => {
      await ticksIn();
      if (page.isConnected) editor(current, how);
    }; // the ticks on their way get there first, those made meanwhile too
    // Which line each box is on. Where that isn't plain (a box in a quote), the editor finds the box, as it counts them.
    const lines = boxesIn(shownText),
      plain = lines.length === boxesHere.length && lines.every((l, i) => l.on === boxesHere[i].checked);
    page.addEventListener('click', (e) => {
      const n = boxesHere.indexOf(e.target);
      if (n < 0 && (e.target.closest('a, .note-file, .wiki[role]') || String(getSelection()).trim())) return; // a link, a file, or words they're picked to copy
      if (n >= 0 && plain) return tickHere(page, e.target, note.body.replace(/\r\n?/g, '\n').trim(), lines[n].line);
      if (n < 0 && held.is()) return;
      edit(
        n >= 0
          ? { tick: n }
          : {
              x: e.clientX,
              y: e.clientY,
              from: page.querySelector('.note-entry')
                ? blocks.find((b) => b.contains(e.target)) || e.target.closest('.note-entry')?.firstChild
                : null,
            },
      );
    });
    if (files.add && !note.binned) {
      const some = (e) => [...(e.dataTransfer?.types || [])].includes('Files');
      page.addEventListener('dragover', (e) => {
        if (some(e)) {
          e.preventDefault();
          page.classList.add('drop');
        }
      });
      page.addEventListener('dragleave', (e) => {
        if (!page.contains(e.relatedTarget)) page.classList.remove('drop');
      });
      page.addEventListener('drop', (e) => {
        page.classList.remove('drop');
        const list = [...(e.dataTransfer?.files || [])];
        if (list.length) {
          e.preventDefault();
          if (!held.refuse()) edit({ x: e.clientX, y: e.clientY, put: list });
        }
      });
    }
    page.addEventListener(
      'pointerenter',
      () => {
        get('notes/writer.js')
          .then((m) => m.ready())
          .catch(() => {});
      },
      { once: true },
    );
    page.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && e.target === page) {
        e.preventDefault();
        if (!held.refuse()) edit();
      }
    });
    stay(() => fill(root, page));
    root.showHeld?.();
    words?.mark(page, note.id, note.binned ? null : keepLink)?.catch?.(() => {});
    drawn = plain ? { page, note, boxes: boxesHere } : null;
  }
  let drawn = null; // the card at rest, when its boxes can be ticked in place
  /** When only ticks changed since the card was drawn, they change where they are. Answers whether that was all. */
  function onlyTicks(note) {
    const { page, note: was, boxes: its } = drawn || {},
      rest = ({ title, tags, newest, entries, binned }) =>
        JSON.stringify([title, tags, !!newest, entries || '', !!binned]);
    if (!page?.isConnected || incoming.length || rest(was) !== rest(note) || unticked(was.body) !== unticked(note.body))
      return false;
    boxesIn(withTicks(note)).forEach((b, i) => {
      its[i].checked = b.on;
    });
    current = { ...note };
    onBody?.(note.body);
    return true;
  }
  /** Put this note's links on another version. change: { title, from, to }, where 0 is for one that follows the note, or { was, now }, a card's address. Answers '' or why it didn't work. */
  async function keepLink(change) {
    const id = current.id;
    const go = async () => {
      let r;
      for (let n = 0, was = current; n < 3; n++) {
        const body = change.now
          ? keepAddress(was.body, change.was, change.now)
          : keepLinks(was.body, change.title, change.from, change.to);
        if (body === was.body) return { ok: false, error: 'That link isn’t in the note any more.' };
        r = await api(`/${id}`, { method: 'PUT', body: { ...inIt(was), body, version: was.version } });
        if (r.ok) onWrote(inIt(was), inIt(r.note), false);
        if (r.status !== 409) break;
        const got = await api(`/${id}`);
        if (!got.ok) return got;
        was = got.note;
      }
      return r;
    };
    const r = await (sending = sending
      .catch(() => {})
      .then(async () => {
        const x = await go();
        if (current?.id === id && x.note) current = x.note;
        return x;
      }));
    if (r.ok && current?.id === id && !boxes) redraw();
    return r.ok ? '' : r.error || 'It couldn’t be reached. Try again in a moment.';
  }
  const ticks = []; // those on their way, oldest first: { seen, line, on }. Whatever draws the card meanwhile draws them too
  let letGo = null;
  /** A note's text with the ticks that are still on their way to it. */
  const withTicks = ({ body }) =>
    ticks.reduce((text, { seen, line, on }) => tickIn(seen, text, line, on).body ?? text, body);
  /** Once no tick is on its way. */
  async function ticksIn() {
    do await sending.catch(() => {});
    while (ticks.length);
  }
  /** They tick a box in the card at rest: it's saved as it is, without the editor, so nothing on the page moves. seen: the text as it's drawn. */
  async function tickHere(page, box, seen, line) {
    const on = box.checked,
      id = current.id,
      tick = { seen, line, on };
    page.querySelector('.notes-trouble.tick')?.remove();
    ticks.push(tick);
    letGo ||= holdPage(() => ticks.length > 0); // closing the page now would lose them
    const go = async () => {
      let r;
      for (let n = 0, was = current; n < 3; n++) {
        const to = tickIn(seen, was.body, line, on);
        if (to.changed)
          return { ok: false, now: was, error: 'the note has changed since. Look at it again, then tick.' };
        if (to.no) return { ok: false, error: to.no };
        if (to.same) return { ok: true, note: was };
        r = await api(`/${id}`, { method: 'PUT', body: { ...inIt(was), body: to.body, version: was.version } });
        if (r.ok) onWrote(inIt(was), inIt(r.note), false);
        if (r.status !== 409) break;
        const got = await api(`/${id}`);
        if (!got.ok) return got;
        was = got.note;
      }
      return r;
    };
    const r = await (sending = sending
      .catch(() => {})
      .then(async () => {
        const x = await go().catch((e) => ({ ok: false, error: String(e.message || e) }));
        ticks.splice(ticks.indexOf(tick), 1); // in one go with current, so the card is never drawn without it
        if (current?.id === id && (x.note || x.now)) current = x.note || x.now;
        return x;
      }));
    if (!ticks.length) letGo = letGo?.();
    if (current?.id !== id || boxes) return;
    onBody?.(current.body);
    if (!onlyTicks(current)) {
      // What's drawn is older than the note is now, or the note has text from a cord under it.
      if (!r.ok) box.checked = !on;
      if (!ticks.length) redraw();
    }
    if (!r.ok)
      (page.isConnected ? box.closest('li') : root.querySelector('.notes-view'))?.append(
        el('p', { class: 'notes-trouble tick', role: 'alert' }, `Not ticked: ${r.error || 'it couldn’t be reached.'}`),
      );
  }

  /** Leave the writing box, and anything on its way to one. */
  function leave() {
    turn++;
    boxes?.body.close?.();
    root.classList.remove('writing', 'reading');
  }
  /** x, y: where they clicked, for the caret. tick: the box they ticked, by its place in the note. put: files they dropped there. */
  async function editor(note, { fresh = false, x, y, from, tick, put } = {}) {
    const spot = from?.isConnected && { nth: blocks.indexOf(from), box: from.getBoundingClientRect() }; // in a note with entries, the block that was pressed
    const mine = ++turn,
      top = root.scrollTop,
      waiting = root.querySelector('.notes-view');
    waiting?.setAttribute('aria-busy', 'true');
    // The plain Markdown box stands in if the writing box doesn't come, and for what's better left plain.
    const rich = await get('notes/writer.js')
      .then((m) =>
        m.plainOnly(note.body)
          ? null
          : m.writer({ el, fill, iconButton }, note.body, {
              files,
              things: words ? (q) => words.search(q) : null,
              find: async (q) =>
                (await api(q ? `?q=${encodeURIComponent(q)}` : '')).notes?.filter((n) => n.id !== note.id) || [],
            }),
      )
      .catch((e) => {
        console.error(e);
        return null;
      });
    if (mine === turn && ticks.length && !boxes) {
      // A box was ticked while the writing box came: it would show the note without that, and save over it.
      rich?.body.close();
      await ticksIn();
      return mine === turn ? editor(current, { fresh, x, y, from, tick, put }) : undefined;
    }
    if (mine !== turn) return rich?.body.close();
    leave();
    clearTimeout(timer);
    timer = 0;
    isSaved(true);
    current = { ...note };
    const status = el(
      'span',
      { class: 'card-said', role: 'status' },
      note.binned ? 'In the bin' : OPEN ? '' : note.draft ? `Draft ${note.draft}` : `Version ${note.version}`,
    );
    const title = el('input', { class: 'notes-titlebox', value: note.title, maxlength: '300' });
    const body =
      rich?.body ||
      el('textarea', {
        class: 'notes-body',
        'aria-label': 'Note, in Markdown',
        placeholder: 'Write here. Markdown works: # heading, - list, [[Another note]].',
      });
    if (!rich) body.value = note.body;
    const tags = el('input', { class: 'notes-tags', value: note.tags.join(', '), placeholder: 'Between commas' });
    const save = () => {
      clearTimeout(timer);
      tell(status, 'Saving…');
      timer = setTimeout(() => {
        timer = 0;
        if (boxes) queue(boxes);
      }, 700);
    };
    for (const box of [title, body, tags]) {
      box.addEventListener('input', save);
      box.addEventListener('keydown', (e) => e.stopPropagation());
    }
    const tools = el(
      'span',
      { class: 'notes-tools' },
      onlyId ? null : iconButton('back', 'Back to notes', () => list()),
      pin && !onlyId
        ? iconButton('pin', 'Put on board', async () => {
            await flushNow();
            pin(note.id);
          })
        : null,
      OPEN ? null : iconButton('history', 'Content version history', () => history(note.id)),
      orderEl(async (b) => {
        b.setAttribute('aria-busy', 'true');
        await flushNow();
        const mineStill = () => boxes?.status === status;
        if (!saved || !mineStill()) return b.removeAttribute('aria-busy'); // the row at the bottom says why it isn't saved
        const r = await turnRound();
        b.removeAttribute('aria-busy');
        if (!r) return;
        if (!mineStill()) {
          if (r.ok && !boxes && current?.id === r.note.id) {
            current = r.note;
            onBody?.(current.body);
            redraw();
          }
          return;
        } // the editor was left meanwhile
        if (!r.ok) return tell(status, `Not turned round: ${r.error || 'try again.'}`, true);
        if (timer) return; // something was typed meanwhile: its save finds the note changed, and asks
        current = r.note;
        await editor(r.note);
        if (boxes?.foot.querySelector('.notes-about').hidden) boxes.foot.querySelector('[data-icon="tune"]').click(); // where the press was
        boxes?.foot.querySelector('[data-icon="order"]')?.focus({ preventScroll: true });
      }),
      note.binned
        ? iconButton('undo', 'Take out of the bin', () => unbin(note.id))
        : iconButton('trash', 'Move to bin', () => askBin(note.id, tools)),
    );
    if (onlyId) tools.append(iconButton('check', 'Done', done));
    const about = el(
      'div',
      { class: 'card-more notes-about', hidden: !(note.binned || !onlyId) },
      el('label', { class: 'card-row' }, el('span', {}, 'Name'), title),
      el('label', { class: 'card-row' }, el('span', {}, 'Tags'), tags),
      rich?.extra,
      tools,
    );
    const tune = iconButton(
      'tune',
      'Name, tags and more',
      () => {
        about.hidden = !about.hidden;
        tune.setAttribute('aria-expanded', String(!about.hidden));
      },
      { 'aria-expanded': String(!about.hidden) },
    );
    const draft =
      OPEN || note.binned
        ? null
        : drafts.keeper({
            of: async () => {
              await flushNow();
              return saved && boxes?.status === status ? { id: note.id, n: current.version } : null;
            },
            kept({ n, draft: nth, why }) {
              if (current?.id !== note.id || current.version !== n || boxes?.status !== status) return;
              Object.assign(current, { draft: nth, why });
              if (!timer) tell(status, nth ? `Draft ${nth}` : `Version ${n}`);
            },
          });
    draft?.show(note);
    const foot = el(
      'div',
      { class: 'notes-foot card-root' },
      about,
      draft?.line,
      el('div', { class: 'card-bar' }, rich?.bar, status, tune, draft?.button),
    );
    boxes = { title, body, tags, status, foot, draft };
    fill(root, body, incomingEl(), foot, rich?.pick);
    root.classList.add('writing');
    body.scrollTop = top;
    if (rich) words?.write(body)?.catch?.(() => {});
    onBody?.(note.body);
    body.addEventListener('input', () => onBody?.(body.value));
    // While a file is coming the editor stays, and says how far it is; they may have left it by then.
    let was = 0;
    body.addEventListener('coming', () => {
      const n = body.coming();
      if (n) tell(status, `Adding ${Math.floor(body.far() * 100)}%`);
      else if (was && /^Adding/.test(status.textContent)) tell(status, '');
      if (was && !n && onlyId && boxes?.body === body && !root.contains(document.activeElement)) done();
      was = n;
    });
    title.addEventListener('input', () => onTitle?.(title.value.trim() || 'Untitled note'));
    title.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && !e.isComposing) {
        e.preventDefault();
        body.focus();
      }
    });
    root.onkeydown = (e) => {
      if (e.key === 'Escape' && onlyId && boxes) {
        document.activeElement.blur();
        done();
      }
    };
    if (note.binned) for (const box of [title, body, tags]) box.disabled = true;
    else if (fresh && onlyId)
      body.focus(); // a new card: they write at once, and its name waits behind the tune button
    else if (fresh) {
      title.focus();
      title.select();
    } else if (tick !== undefined && rich) {
      body.tick(tick);
      await done();
    } else if (x !== undefined && rich) {
      // The editor has the note as it's written, so that block may be somewhere else: bring it to where it was, and find the same point in it.
      const there = spot && body.querySelector('.writer-text')?.children[spot.nth],
        room = body.getBoundingClientRect();
      if (there) {
        body.scrollTop += (there.getBoundingClientRect().top - spot.box.top) / (room.height / body.offsetHeight || 1);
        const to = there.getBoundingClientRect(),
          part = (v, a, n, b, m) => b + Math.min(1, Math.max(0, (v - a) / (n || 1))) * m;
        [x, y] = [
          part(x, spot.box.left, spot.box.width, to.left, to.width),
          part(y, spot.box.top, spot.box.height, to.top, to.height),
        ];
      }
      body.at(x, y);
      if (put) body.put(put);
    } else if (held.is() && !root.penned) await done();
    else body.focus();
  }

  /** A card goes back to its formatted view once their last change is saved. If it didn't save (offline, or changed
   *  elsewhere), the editor stays, with their text and the choice of what to do. */
  async function done() {
    await flushNow();
    if (boxes?.body.coming?.()) return; // a file is still on its way: done() comes again when it's here
    const typing = boxes && [boxes.title, boxes.body, boxes.tags].some((b) => b.contains(document.activeElement));
    if (current && boxes && !timer && saved && !typing) {
      const at = boxes.body.scrollTop;
      view(current);
      root.scrollTop = at;
    } // where they were in it
  }
  async function reopenUnsaved() {
    const b = boxes,
      msg = b.status.textContent;
    await editor({ ...current, title: b.title.value, body: b.body.value, tags: tagsFrom(b.tags.value) });
    isSaved(false);
    tell(boxes.status, msg, true);
  }
  // A card leaves its editor when they press or move focus outside its pane (another pane, the board). Its own
  // pane's bar (drag, resize, fill the window) doesn't count, nor does a right-click menu. The listeners go once the card is gone for good.
  if (onlyId) {
    const ac = new AbortController(),
      on = { capture: true, signal: ac.signal };
    const outside = (e) => {
      if (!root.isConnected) {
        if (!root.hidden) ac.abort();
        return;
      }
      const mine = root.closest('.pane') || root;
      if (boxes && !root.hidden && !mine.contains(e.target) && !e.target.closest?.('.ctx'))
        setTimeout(() => {
          if (boxes) done();
        }); // once the box that's being left has lost its focus
    };
    document.addEventListener('pointerdown', outside, on);
    document.addEventListener('focusin', outside, on);
    ac.signal.addEventListener('abort', keepWith(flushNow));
    // Clicking into an app's pane moves focus into its frame, which the page only sees as the window losing focus.
    // In the open board a save is done at once, so one that's waiting still is when the page is left or put away.
    if (OPEN)
      for (const [on, type] of [
        [window, 'pagehide'],
        [document, 'visibilitychange'],
      ])
        on.addEventListener(
          type,
          () => {
            if (type === 'pagehide' || document.hidden) flushNow();
          },
          { signal: ac.signal },
        );
    window.addEventListener(
      'blur',
      () =>
        setTimeout(() => {
          const a = document.activeElement;
          if (a?.tagName === 'IFRAME') outside({ target: a });
        }, 0),
      { signal: ac.signal },
    );
  }

  /** Whether all that was written is on the server. An agent gets no picture of the card while it isn't (agents/looking.js). */
  function isSaved(is) {
    saved = is;
    root.dataset.saves = is ? 'yes' : 'no';
  }
  /** Send a save that's still waiting for them to pause, and wait for any on its way, before the view changes. */
  async function flushNow() {
    if (timer && boxes) {
      clearTimeout(timer);
      timer = 0;
      queue(boxes);
    }
    await sending.catch(() => {});
  }
  async function send({ title, body, tags, status, force = false }) {
    // A save from an editor that has since been replaced by another one (Show theirs, Go back to this) is dropped.
    if (!current || (boxes && status !== boxes.status)) return;
    const r = await api(`/${current.id}`, {
      method: 'PUT',
      body: {
        title: title.value.trim() || 'Untitled note',
        body: body.value,
        tags: tagsFrom(tags.value),
        ...(force ? {} : { version: current.version }),
      },
    });
    isSaved(r.ok);
    if (r.ok) {
      onWrote(inIt(force || current), inIt(r.note), true);
      current = r.note;
      boxes?.draft?.show(current);
      onTitle?.(current.title);
      tell(status, OPEN ? 'Saved here' : r.unchanged ? `Version ${current.version}` : 'Saved');
      return;
    }
    if (r.status === 409) {
      // Changed somewhere else since this was opened. Their text is still in the boxes: they choose.
      tell(status, '', true);
      fill(
        status,
        'Changed elsewhere. ',
        el(
          'button',
          { type: 'button', class: 'link', onclick: () => queue({ title, body, tags, status, force: r.note }) },
          'Keep mine',
        ),
        ' or ',
        el('button', { type: 'button', class: 'link', onclick: () => editor(r.note) }, 'Show theirs'),
      );
      return;
    }
    tell(status, r.error ? `Not saved: ${r.error}` : 'Not saved: offline? It saves when you type again.', true);
  }

  /** Its versions, in place of its text (drafts.js). */
  async function history(id) {
    const mine = ++turn;
    await flushNow();
    if (mine !== turn) return;
    root.classList.remove('writing');
    await drafts.list(root, {
      card: root.closest('.pane')?.dataset.id,
      id,
      binned: !!current?.binned,
      still: () => mine === turn,
      back: () => open(id),
      went(note) {
        onWrote(inIt(current), inIt(note), false);
        editor(note);
      },
    });
  }

  function askBin(id, tools) {
    const before = [...tools.childNodes];
    fill(
      tools,
      el('span', {}, 'Move to the bin? It stays there 30 days. '),
      el('button', { type: 'button', class: 'quiet', onclick: () => fill(tools, ...before) }, 'Keep'),
      el(
        'button',
        {
          type: 'button',
          class: 'danger',
          onclick: async () => {
            await flushNow();
            const r = await api(`/${id}/bin`, { method: 'POST' });
            if (r.ok) onlyId ? open(id) : list();
            else
              fill(
                tools,
                el('span', { role: 'alert' }, r.error || 'It couldn’t be moved just now. Try again. '),
                ...before,
              );
          },
        },
        'Move to bin',
      ),
    );
  }
  async function unbin(id) {
    const r = await api(`/${id}/unbin`, { method: 'POST' });
    if (r.ok) return editor(r.note);
    root.querySelector('.notes-trouble')?.remove();
    root.prepend(
      el(
        'p',
        { class: 'notes-trouble', role: 'alert' },
        r.error || 'It couldn’t be taken out of the bin just now. Try again.',
      ),
    );
  }

  if (onlyId) {
    root.card = {
      id: onlyId,
      version: () => current?.version ?? 0,
      settled: async () => {
        await flushNow();
        return saved;
      },
      /** What's drawn while it's read: its text, and its outer blocks in the order they're written. */
      read: () => (current && !boxes ? { body: current.body, blocks } : null),
      writing: () => !!boxes && root.contains(document.activeElement), // held by its node, so it goes when the card does
      heard(note) {
        if (!current && !boxes) return;
        onTitle?.(note.title);
        isSaved(true);
        if (!boxes && onlyTicks(note)) return;
        const at = root.scrollTop;
        view(note);
        root.scrollTop = at;
      },
    };
    cards.add(new WeakRef(root.card));
  }
  const start = (how) => current && editor(current, how);
  if (onlyId) heldNote(root, { held, start, stop: done, writes: () => !!boxes });
  if (onlyId) open(onlyId, { fresh: startEditing });
  else list();
  return root;
}
