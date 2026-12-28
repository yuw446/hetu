// Tries of a custom card (src/custom/made-tries.js): each new version from an AI runs at once, and is a try until the owner saves it. Here is how they fold under
// the version they led to, in the Story and its window, and the box at the end of the chat that saves them as one version with one note.
import { colourCss } from '../cards/dress.js';
import { api } from '../shared/api.js';
import { late } from '../shared/late.js';
import { KINDS, wordOf } from './kinds-of-change.js';

const isNote = (x) => x.by !== 'you' || !!x.whole; // not one they kept or wrote by themselves
/** Whether a saved version's note tells of what was tried under this number. */
const within = (notes, n) => notes.some((x) => x.whole && n >= x.whole && n < x.version);

/** The note to begin with: { kind, what }. open: the tries, oldest first, [{ n }]. kept: the Story's entries, oldest first. */
export function suggestion(open, kept) {
  const its = kept.filter((x) => x.kind && isNote(x) && open.some((t) => t.n === x.version)),
    first = its.find((x) => !['fix', 'tidy', 'back'].includes(x.kind)) || its[0],
    said = its.findLast((x) => x.soFar)?.soFar;
  return { kind: first?.kind || '', what: said || first?.what || '' };
}
/** The Story's entries with the tries folded: { entries: [{ x, tries }], open: the entries of what isn't saved yet }, oldest first. x is null where a version without a note came of them. */
export function folded(kept, { open = [], past = [] } = {}) {
  const entries = [],
    now = [];
  let wait = [];
  for (const x of kept) {
    if (isNote(x) && open.some((t) => t.n === x.version)) now.push(x);
    else if (
      isNote(x) &&
      !x.whole &&
      (past.includes(x.version) || within(kept, x.version) || kept.some((y) => y.whole && y.version === x.version))
    )
      wait.push(x);
    else {
      // One try that was saved as it was has nothing to fold.
      entries.push({ x, tries: isNote(x) ? wait.filter((y) => x.whole !== x.version || y.version !== x.version) : [] });
      if (isNote(x)) wait = [];
    }
  }
  if (wait.length) entries.push({ x: null, tries: wait });
  return { entries, open: now };
}
/** The window's line in groups, newest first: [{ head, tries }]. The first has no head while its tries aren't saved. */
export function foldLine(line) {
  const notes = line.map((x) => x.note).filter(Boolean),
    out = [];
  for (const x of line) {
    if (x.version ? x.version.try : within(notes, x.n)) {
      if (!out.length) out.push({ head: null, tries: [] });
      out.at(-1).tries.push(x);
    } else out.push({ head: x, tries: [] });
  }
  return out;
}
export const count = (n) => `${n} ${n === 1 ? 'try' : 'tries'}`;
/** Folded ones, with their numbers, so that it's plain why the numbers in the list jump: '3 earlier tries, versions 6 to 8'. numbers: in any order, 0 where one isn't known. */
export function named(numbers, which = '') {
  const runs = [];
  for (const n of [...new Set(numbers)].filter(Boolean).toSorted((a, b) => a - b)) {
    if (runs.at(-1)?.at(-1) === n - 1) runs.at(-1).push(n);
    else runs.push([n]);
  }
  const words = runs.flatMap((r) => (r.length > 2 ? [`${r[0]} to ${r.at(-1)}`] : r)),
    list = words.length > 1 ? `${words.slice(0, -1).join(', ')} and ${words.at(-1)}` : words[0],
    said = `${numbers.length} ${which}${numbers.length === 1 ? 'try' : 'tries'}`;
  // Too scattered to name.
  return !words.length || words.length > 3 ? said : `${said}, version${runs.flat().length === 1 ? '' : 's'} ${list}`;
}

/** The button that opens and folds them. draw(open): called with each press. */
export function foldButton({ el, icon }, words, open, press) {
  return el(
    'button',
    { type: 'button', class: 'tries-fold', 'aria-expanded': String(open), onclick: press },
    icon('into'),
    words,
  );
}
/** What kind of change a note tells of, in its colour, or null. */
export const kindWord = (el, note) =>
  wordOf(note)
    ? el('b', { class: 's-kind', style: { '--k': colourCss(KINDS[note.kind].colour) } }, wordOf(note))
    : null;

const FIRST = 6; // how many rows show at once
/** The tries as short rows, newest first, the older ones behind a press when there are many. rows: [{ n, at, note }]. act(row): what stands at the end of one. */
export function tryRows({ el }, rows, when, act) {
  const row = (r) =>
      el(
        'li',
        {},
        kindWord(el, r.note) || el('b', {}),
        el('span', {}, r.note?.what || `Version ${r.n}`),
        el('small', {}, when(r.at)),
        act?.(r),
      ),
    rest = rows.length > FIRST + 1 ? rows.slice(FIRST) : [],
    more = el(
      'button',
      {
        type: 'button',
        class: 'tries-fold',
        onclick: () => {
          const older = rest.map(row);
          last.replaceWith(...older);
          older[0].tabIndex = -1;
          older[0].focus({ preventScroll: true });
        },
      },
      `${rest.length} older`,
    ),
    last = rest.length ? el('li', { class: 'tries-more' }, more) : null;
  return el(
    'ol',
    { class: `tries-list${act ? ' acts' : ''}` },
    rows.slice(0, rows.length - rest.length).map(row),
    last,
  );
}

/** The box: the one line, how many tries, and Save version. made(): the card's code, by its id. back(made, to, version): go back to an older one. tell(words, bad): under the field. again(): ask for the chat anew.
 *  Answers view(open, kept): the box, or null when all is saved. What was typed in it, and the keyboard, stay when it's drawn again. */
export function makeSaveBox({ el, fill, icon, iconButton }, { made, tell, again, when, back }) {
  let typed = null, // the owner's own words, and for which first try
    listed = false,
    shown = '',
    since = 0,
    now = null; // { open, kept, note }
  const field = el('textarea', {
      rows: '1',
      maxlength: '400',
      'aria-label': 'What’s different in this version',
      placeholder: 'What’s different?',
      oninput: () => {
        typed = { first: now.open[0].n, what: field.value };
        go.disabled = !field.value.trim();
        root.scrollIntoView({ block: 'nearest' }); // it grows with its words, and Save stays in sight
      },
      onkeydown: (e) => {
        if (e.key !== 'Enter' || e.isComposing) return;
        e.preventDefault();
        if (!go.disabled) go.click();
      },
    }),
    kind = el('span', {}),
    go = el('button', { type: 'button' }, 'Save version'),
    fold = el('span', { class: 'tries-state' }),
    list = el('div', {}),
    root = el(
      'section',
      { class: 'card-root tries-box', 'data-asks': '', 'aria-label': 'Not saved yet' },
      el('label', { class: 'tries-note' }, kind, field, icon('pencil')),
      el('div', { class: 'tries-act' }, fold, go),
      list,
    );
  root.onanimationend = () => root.classList.remove('comes');
  const send = async (path, body) => {
    const r = await api(`/desk/api/made/${made()}/${path}`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body),
      }).catch(() => null),
      x = await r?.json().catch(() => null);
    return r?.ok && x ? x : { error: x?.error || 'That didn’t work. Try again in a moment.' };
  };
  go.onclick = (e) =>
    late(async () => {
      const { open, note } = now,
        what = field.value.trim();
      go.disabled = true;
      const r = await send('keep', {
        version: open.at(-1).n,
        kind: note.kind || 'change',
        what,
        suggested: what === note.what,
      });
      go.disabled = false;
      if (!r.error) {
        typed = null;
        root.classList.add('goes');
      }
      tell(r.error || 'Saved as one version.', !!r.error);
      await again();
    }, since)(e);
  function lists() {
    const { open, kept } = now,
      rows = open.map((t) => ({ ...t, note: kept.findLast((x) => x.version === t.n && x.kind) })).reverse();
    fill(
      fold,
      open.length > 1
        ? foldButton({ el, icon }, `Not saved · ${count(open.length)}`, listed, () => {
            listed = !listed;
            lists();
            fold.firstChild.focus({ preventScroll: true });
            if (listed) root.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
          })
        : 'Not saved yet',
    );
    fill(
      list,
      listed && open.length > 1
        ? tryRows({ el }, rows, when, (r) =>
            r === rows[0]
              ? icon('check')
              : iconButton('undo', `Revert to ${r.note?.what || `version ${r.n}`}`, async (e) => {
                  e.currentTarget.disabled = true;
                  const did = await back(made(), r.n, open.at(-1).n);
                  tell(did.error ? `Not reverted. ${did.error}` : `Back to version ${r.n}.`, !!did.error);
                  await again();
                }),
          )
        : null,
    );
  }
  return function view(open, kept) {
    if (!open?.length) {
      shown = '';
      typed = null;
      return null;
    }
    const key = JSON.stringify([open, kept.filter((x) => x.version >= open[0].n)]);
    if (key !== shown) {
      if (!shown) {
        root.classList.remove('goes');
        root.classList.add('comes');
      }
      if (!shown || now.open.at(-1).n !== open.at(-1).n) since = performance.now();
      shown = key;
      const note = suggestion(open, kept);
      now = { open, kept, note };
      if (typed?.first !== open[0].n) typed = null;
      if (!typed) field.value = note.what;
      go.disabled = !field.value.trim();
      fill(kind, kindWord(el, { kind: note.kind, version: open[0].n }));
      lists();
    }
    // Drawn again, it's taken off the page and put back, which drops the keyboard.
    const held = root.contains(document.activeElement) && document.activeElement;
    if (held) queueMicrotask(() => held.isConnected && held.focus({ preventScroll: true }));
    return root;
  };
}
