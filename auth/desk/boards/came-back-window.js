// What was changed on a computer without internet, before it's brought in: what each card gets, and where both sides changed the same
// thing. The server works it out (src/boards/back.js), and Bring in counts for just what stands here.
import { fadeAway } from '../shared/fading.js';
import { api } from '../shared/api.js';
import { late } from '../shared/late.js';
import { compare, nameOfSet, valueOf } from './history.js';
import { showWindow } from '../shared/typing.js';

const call = async (path, method = 'GET', body) => {
  try {
    const r = await api(path, {
      method,
      headers: body ? { 'content-type': 'application/json' } : {},
      body: body ? JSON.stringify(body) : undefined,
    });
    const j = await r.json().catch(() => ({}));
    return { ...j, status: r.status, error: r.ok ? '' : j.error || 'That didn’t work. Try again in a moment.' };
  } catch {
    return { status: 0, error: 'You seem to be offline.' };
  }
};
/** Words from there are shown as they are: without what turns the direction of writing around. */
const plain = (t) => String(t ?? '').replace(/[\u061c\u200e\u200f\u202a-\u202e\u2066-\u2069]/g, '');
const pretty = (patch) => {
  try {
    return JSON.stringify(JSON.parse(patch), null, 1);
  } catch {
    return patch;
  }
};
const LONG = 6000; // more isn't compared word by word
const many = (n, one, more = `${one}s`) => `${n} ${n === 1 ? one : more}`;
const SAID = { ask: 'prompt', patch: 'patch', state: 'saved data' };

const value = (key, v) => {
  if (key === 'who' && v === 'client') return 'a model on your computer';
  if (key === 'who' && v === 'lent') return 'a computer lent to you';
  const t = valueOf(key, v);
  return plain(t === 'another value' ? JSON.stringify(v) : t) || 'empty';
};
/** One change, in a few words. */
export function changeOf(c) {
  const its = {
    added: 'New',
    closed: 'Closed',
    moved: 'Moved',
    ask: 'Prompt edited',
    patch: 'New patch',
    state: 'What it saved, which can’t be shown',
    answer: 'New answer',
    rows: many(c.n, 'change') + ' in its rows',
  };
  if (c.kind === 'set') return `${nameOfSet(c.key)}: ${value(c.key, c.now)}`;
  if (c.kind === 'renamed') return `Renamed to “${plain(c.now)}”`;
  return its[c.kind] || 'Changed';
}
/** What there is to know about one, in a sentence or two. from: the computer's name. */
export function noteOf(n, from) {
  const is = (v) => value(n.key, v);
  switch (n.kind) {
    case 'both':
      if (n.key === 'board')
        return `Both sides renamed the board. “${plain(n.here)}” stays. ${from} had “${plain(n.there)}”.`;
      if (n.key === 'column')
        return `Both sides renamed a column. “${plain(n.here)}” stays. ${from} had “${plain(n.there)}”.`;
      if (n.key === 'cell')
        return `Both sides changed ${n.column || 'a cell'}${n.row ? ` of “${plain(n.row)}”` : ''}. “${is(n.here)}” stays. ${from} had “${is(n.there)}”.`;
      return `Both sides changed ${nameOfSet(n.key).toLowerCase()}. ${is(n.here)} stays. ${from} had ${is(n.there)}.`;
    case 'beside':
      return `Its ${n.keys.map((k) => SAID[k]).join(' and ')} changed on both sides. Hetu’s stays, and the one from ${from} goes in a second card beside it, with no cords.`;
    case 'stays':
      return `You closed it on ${from}, but it changed on Hetu since. So it stays.`;
    case 'back':
      return `You closed it on Hetu, but changed it on ${from}. So it comes back.`;
    case 'left-code':
      return 'Left out: this custom card isn’t on Hetu.';
    case 'left-moved':
      return 'Left out: it was moved to another board, or deleted, on Hetu.';
    case 'left-room':
      return 'What it saved is left out, since this card keeps things on Hetu that weren’t in the copy.';
    case 'left-board':
      return `Changes to “${plain(n.name)}” are left out: it isn’t kept on ${from} any more.`;
    case 'row-back':
      return `The row “${plain(n.row)}” was deleted on Hetu and changed on ${from}. So it comes back.`;
    case 'row-stays':
      return `The row “${plain(n.row)}” was deleted on ${from} and changed on Hetu. So it stays.`;
    case 'column-stays':
      return `The column “${plain(n.column)}” was deleted on ${from} and filled on Hetu. So it stays.`;
    case 'turned-off':
      return `${n.name ? `On “${plain(n.name)}”. ` : ''}Turned off, because what it starts changed. Turn it on again when you’ve looked.`;
    case 'left-live':
      return 'Left as it is on Hetu: this card is Live, or leads to one that is.';
    case 'left-told':
      return 'Left as it is on Hetu: it says what an agent is told. Change it on Hetu instead.';
    case 'closed-too':
      return 'Closed to AIs from now on: a Private card was plugged into it, or into one before it, offline.';
    case 'left-kind':
      return 'Left out: a card like this can’t be added offline.';
    case 'left-all':
      return 'All of it is left out, because it would change what a Live card gets.';
    case 'rows-left':
      return `${many(n.n, 'row')} didn’t fit, so ${n.n === 1 ? 'it was' : 'they were'} left out.`;
  }
  return '';
}

/** set: { computer, name, board, at }, one that waits. done(): it's dealt with. more(): opens the next one, or null. */
export function openCameBack({ el, fill, iconButton, icon, nameOf, badgeOf, when, set, done, more, changed }) {
  const at = `/desk/api/computers/${set.computer}/back/${encodeURIComponent(set.board)}`,
    list = el('div', { class: 'cb-list', tabindex: '-1' }),
    said = el('p', { class: 'cb-said', role: 'status' }),
    ends = el('div', { class: 'key-actions' });
  let shown = null,
    brought = false;
  const dialog = el(
    'dialog',
    { class: 'connect prefs cb', 'aria-labelledby': 'cb-title' },
    el(
      'div',
      { class: 'cb-root' },
      el(
        'header',
        {},
        el('h2', { id: 'cb-title' }, `Changes from ${set.name}`),
        iconButton('close', 'Close', () => dialog.close()),
      ),
      el(
        'p',
        { class: 'quiet cb-about' },
        `Made without internet, sent ${when(set.at)}. Nothing changes until you bring them in.`,
      ),
      list,
      el('footer', {}, said, ends),
    ),
  );

  /** Words there, all of them, and beside them what's here now. */
  function words(title, now, was) {
    const [before, after] =
      was && was.length + now.length < LONG
        ? compare(plain(was), plain(now))
        : [[[plain(was), false]], [[plain(now), false]]];
    const text = (runs) =>
      el(
        'div',
        { class: 'cb-text', tabindex: '0' },
        runs.map(([t, changed]) => (changed ? el('mark', {}, t) : t)),
      );
    return el(
      'details',
      { class: 'cb-words', open: ['Prompt', 'Answer'].includes(title) || null },
      el('summary', {}, title),
      was ? [el('small', {}, 'On Hetu now'), text(before), el('small', {}, `From ${set.name}`)] : null,
      text(after),
    );
  }
  const texts = (x) =>
    x.kind === 'ask'
      ? [words('Prompt', x.now, x.was)]
      : x.kind === 'answer'
        ? [words('Answer', x.now, x.was)]
        : x.kind === 'patch'
          ? [words('Patch', pretty(x.now), x.was && pretty(x.was))]
          : [
              x.sets &&
                el(
                  'span',
                  { class: 'quiet cb-what' },
                  x.sets.map(([k, v]) => `${nameOfSet(k)}: ${value(k, v)}`).join(', '),
                ),
              x.ask && words('Prompt', x.ask),
              x.patch && words('Patch', pretty(x.patch)),
            ].filter(Boolean);
  /** A cord, by both its cards. */
  const cords = (x) =>
    [
      ['New cord', x.plugged],
      ['Cord unplugged', x.pulled],
    ].flatMap(([said, some]) =>
      some.map((c) => line(badgeOf(c.to), plain(`${nameOf(c.from)} → ${nameOf(c.to)}`), [said], [])),
    );

  const line = (badge, name, whats, notes, more = []) =>
    el(
      'li',
      {},
      badge,
      el(
        'div',
        {},
        el('b', {}, name),
        whats.length ? el('span', { class: 'quiet cb-what' }, whats.join(', ')) : null,
        notes.map((t) => el('p', { class: 'cb-note' }, t)),
        more,
      ),
    );
  function rows(b) {
    const cards = new Map();
    for (const x of [...b.what.filter((c) => c.kind !== 'cords'), ...b.notes]) {
      const id = x.card?.id || '';
      if (!cards.has(id)) cards.set(id, { card: x.card, what: [], notes: [] });
      cards.get(id)[b.what.includes(x) ? 'what' : 'notes'].push(x);
    }
    // What needs a look comes first.
    const all = [...cards.values()].sort((x, y) => !x.notes.length - !y.notes.length);
    return el(
      'section',
      {},
      el('h3', {}, plain(b.name)),
      el(
        'ul',
        {},
        all.map(({ card, what, notes }) =>
          line(
            card ? badgeOf(card) : el('span', { class: 'badge' }, icon('board')),
            card ? plain(nameOf(card)) : 'The board',
            what.map(changeOf),
            notes.map((n) => noteOf(n, set.name)).filter(Boolean),
            [...what, ...notes].flatMap(texts),
          ),
        ),
        b.what.filter((c) => c.kind === 'cords').flatMap(cords),
      ),
    );
  }
  function draw(d) {
    shown = d;
    const runs = d.runs
      ? line(
          el('span', { class: 'badge' }, icon('history')),
          many(d.runs, 'past run'),
          ['Added to its cards’ past runs. Nothing runs again.'],
          [],
        )
      : null;
    const loose = d.notes.map((n) =>
      line(
        n.card ? badgeOf(n.card) : el('span', { class: 'badge' }, icon('info')),
        n.card ? plain(nameOf(n.card)) : 'Not brought in',
        [],
        [noteOf(n, set.name)],
      ),
    );
    fill(
      list,
      d.boards.map(rows),
      runs || loose.length ? el('section', {}, el('ul', {}, runs, loose)) : null,
      !d.boards.length && !runs && !loose.length
        ? el('p', { class: 'cb-empty' }, 'Everything in these changes is on Hetu already.')
        : null,
    );
    offer();
  }
  const button = (text, kind, press) => {
    const b = el('button', { type: 'button', class: kind, onclick: () => press(b) }, text);
    return b;
  };
  const offer = () => {
    // A press that was meant for something else, or for the list before this one, doesn't count.
    const rested = late(bring);
    fill(ends, button('Leave out', 'plain', leave), button('Bring in', 'save', rested));
  };
  const tell = (text, bad = false) => {
    said.textContent = text;
    said.classList.toggle('bad', bad);
  };
  async function busy(b, fn) {
    for (const x of ends.children) x.disabled = true;
    b.setAttribute('aria-busy', 'true');
    const r = await fn();
    b.removeAttribute('aria-busy');
    for (const x of ends.children) x.disabled = false;
    return r;
  }
  function over(text) {
    done();
    tell(text);
    const next = brought ? null : more(); // after the page has the new boards, the button tells of the next
    fill(
      ends,
      button('Close', next ? 'plain' : 'save', () => dialog.close()),
      next
        ? button('Next', 'save', () => {
            dialog.close();
            next();
          })
        : null,
    );
    ends.lastElementChild.focus();
  }
  async function bring(b) {
    tell('');
    const r = await busy(b, async () => {
      await changed.before();
      return call(at, 'POST', { mark: shown.mark });
    });
    if (r.status === 200) {
      draw(r);
      brought = true;
      return over('Brought in. The board as it was is in the board version history.');
    }
    if (r.status === 409 && r.boards) draw(r);
    if (r.status === 404) over(r.error);
    else tell(r.error, true);
  }
  async function leave(b) {
    tell('');
    const r = await busy(b, () => call(at, 'DELETE', { mark: set.sum }));
    if (r.status === 200) {
      fill(
        list,
        el(
          'p',
          { class: 'cb-empty' },
          `Nothing changed on Hetu. The changes are still on ${set.name}, until you drop them there.`,
        ),
      );
      over('Left out.');
    } else if (r.status === 404) over(r.error);
    else tell(r.error, true);
  }

  dialog.addEventListener('close', () => {
    fadeAway(dialog);
    if (brought) changed.after();
  });
  document.body.append(dialog);
  fill(list, el('p', { class: 'cb-empty', 'aria-busy': 'true' }, 'Looking at what changed…'));
  showWindow(dialog);
  // What's on the page is saved first, so that the list is of the boards as they are.
  changed
    .before()
    .then(() => call(at))
    .then((r) => {
      if (r.status === 200) return draw(r);
      fill(list, el('p', { class: 'cb-empty' }, r.error));
      if (r.status === 404) over('');
    });
}
