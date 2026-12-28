// What a Garden card (garden.js) shows and changes, without the page: which subject a thought is in, the rows of one, what a search finds, and
// what an edit makes of a thought. The thoughts are the thought garden's own (clean-thought.js), and so are the tree and how text is dated:
// thought-tree.js, markdown-title.js, note-blocks.js and note-history.js are copies of that app's files (server/ in the garden’s repository).
import { escapeTitle, plainLine, startsWithTitle } from '../notes/markdown-title.js';
import { dateNewText, marks } from '../notes/note-blocks.js';
import { recordChange } from '../notes/note-history.js';
import { buildTree, isHeading, needsCheck, summaryOf } from './thought-tree.js';

export const LOOSE = 'loose'; // the view of the thoughts that have no place in the tree yet
/** Whose words a thought is: its icon, and what it's called. */
export const SAYS = {
  me: ['heart', 'Your view'],
  source: ['book', 'From its source'],
  claude: ['spark', 'Claude’s words'],
};

/** The tree, with the subjects a card lists: the thoughts at the top that have others under them. */
export function gardenOf(thoughts) {
  const tree = buildTree(thoughts);
  return { tree, subjects: tree.roots, loose: tree.loose };
}
/** A view is a subject's id, or 'loose'. One that isn't there any more is the first there is. */
export const viewOf = (view, { subjects, loose }) =>
  subjects.includes(view) || (view === LOOSE && loose.length) ? view : subjects[0] || LOOSE;
/** The subject a thought is in, or 'loose'. */
export const subjectOf = ({ tree, subjects }, id) => {
  const top = tree.path(id)[0] || id;
  return subjects.includes(top) ? top : LOOSE;
};
/** Where it sits, in words: "Light bars › The strip". */
export const pathOf = ({ tree }, id) =>
  tree
    .path(id)
    .map((x) => tree.byId.get(x).title)
    .join(' › ');

/** What a view shows, in order: { id } for a thought, with how deep it stands, and { id, group: true } for one that only gathers others. A
 *  subject's own thoughts come before its groups, so that none seems to be in the group above it. */
export function rowsOf({ tree, loose }, view) {
  if (view === LOOSE) return loose.map((id) => ({ id, depth: 0 }));
  const below = (id, depth) => tree.kids(id).flatMap((k) => [{ id: k, depth }, ...below(k, depth + 1)]);
  const group = (id) => isHeading(tree, tree.byId.get(id)),
    kids = tree.kids(view);
  return [
    ...kids.filter((id) => !group(id)).flatMap((id) => [{ id, depth: 0 }, ...below(id, 1)]),
    ...kids.filter(group).flatMap((id) => [{ id, group: true, depth: 0 }, ...below(id, 0)]),
  ];
}
/** How many thoughts a view has, and how many of them still need a check. One that only gathers others isn't counted. */
export function countOf({ tree, loose }, view) {
  const all = (view === LOOSE ? loose : tree.under(view).map((x) => x.id))
    .map((id) => tree.byId.get(id))
    .filter((t) => !isHeading(tree, t));
  return { thoughts: all.length, unchecked: all.filter((t) => needsCheck(t) && !t.checked).length };
}

const plain = (s) =>
  String(s || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
/** The thoughts that have every word typed: in the title first, then in the text, tags or items. */
export function found(thoughts, typed, most = 60) {
  const words = plain(typed).split(/\s+/).filter(Boolean);
  if (!words.length) return [];
  const has = (text) => words.every((w) => text.includes(w)),
    first = [],
    rest = [];
  for (const t of thoughts) {
    const title = plain(t.title);
    if (has(title)) first.push(t);
    else if (
      has(plain([t.title, summaryOf(t, 1e5), ...(t.tags || []), ...(t.about || []).map((a) => a.name)].join(' ')))
    )
      rest.push(t);
  }
  return [...first.sort((a, b) => a.title.length - b.title.length), ...rest].slice(0, most);
}
export const same = (a, b) => plain(a).trim() === plain(b).trim();
/** The thoughts about one item, those they may trust first. */
export const aboutItem = (thoughts, item) =>
  thoughts
    .filter((t) => (t.about || []).some((a) => a.item === item))
    .sort((a, b) => (needsCheck(a) && !a.checked) - (needsCheck(b) && !b.checked) || a.title.localeCompare(b.title));

// ---------- changes ----------
const newId = () => crypto.randomUUID().replaceAll('-', '').slice(0, 24);
const planterOf = (t) => (t.history || []).find((h) => h.kind === 'planted')?.by || '';
const lastPlace = (thoughts, home) =>
  1 + Math.max(0, ...thoughts.filter((t) => t.home === home).map((t) => t.order ?? 0));

/** A new thought of theirs, last under home ('' for no place yet). */
export function plant(title, { thoughts, home = '', name, about = [], now = Date.now() }) {
  const t = title.replace(/\s+/g, ' ').trim().slice(0, 300);
  return t
    ? recordChange(
        {
          id: newId(),
          title: t,
          body: dateNewText(`# ${escapeTitle(t)}`, null, name, { now }),
          stage: 'seedling',
          tags: [],
          links: [],
          home,
          order: home ? lastPlace(thoughts, home) : null,
          about,
          by: 'me',
          created: now,
        },
        name,
        null,
        now,
      )
    : null;
}

const BLANK = /^(?:[ \t]|&nbsp;|\u00a0)*$/;
/** A thought's text as they read and write it: without the line that is its title, and without the dates. at: where each of its letters is in the body. */
export function textOf(t) {
  const body = String(t.body || ''),
    dates = marks(body),
    titled = startsWithTitle(t.title, body);
  let text = '',
    pos = 0,
    title = !titled;
  const at = [];
  const give = (c, i) => {
    text += c;
    at.push(i);
  };
  for (const line of body.split('\n')) {
    const from = pos;
    pos += line.length + 1;
    if (!title) {
      if (plainLine(line)) title = true;
      continue;
    }
    if (dates.some((d) => d.start === from)) continue;
    if (BLANK.test(line)) {
      if (text && !text.endsWith('\n\n')) give('\n', from);
      continue;
    }
    for (let i = 0; i < line.length; i++) give(line[i], from + i);
    give('\n', from + line.length);
  }
  const end = text.trimEnd().length;
  return { text: text.slice(0, end), at: at.slice(0, end) };
}
/** The body once the text they see is this. Only the part that changed is written, so the dates of the rest stay, and what's added at the end gets today's. */
export function rewrite(t, next, { name, now = Date.now() }) {
  const body = String(t.body || ''),
    { text, at } = textOf(t),
    to = String(next).replace(/\r\n?/g, '\n').trimEnd();
  if (to === text) return body;
  if (!to) return startsWithTitle(t.title, body) ? `# ${escapeTitle(t.title)}` : '';
  let a = 0,
    b = 0;
  while (a < text.length && a < to.length && text[a] === to[a]) a++;
  while (b < text.length - a && b < to.length - a && text[text.length - 1 - b] === to[to.length - 1 - b]) b++;
  const put = to.slice(a, to.length - b),
    start = a ? at[a - 1] + 1 : at[0],
    end = a + b === text.length ? start : at[text.length - b - 1] + 1;
  const made = !text
    ? `${startsWithTitle(t.title, body) && body.trim() ? body.trimEnd() : `# ${escapeTitle(t.title)}`}\n\n${to.trimStart()}`
    : a === text.length && put.startsWith('\n')
      ? `${body.trimEnd()}\n\n${put.trimStart()}`
      : body.slice(0, start) + put + body.slice(end);
  return dateNewText(made, body, name, { now, created: t.created, plantedBy: planterOf(t) });
}
/** What a new title or new text makes of a thought, for the store: only the fields that change, or null when nothing does. */
export function edited(t, { title = t.title, text }, { name, now = Date.now() }) {
  const called = title.replace(/\s+/g, ' ').trim().slice(0, 300) || t.title;
  let body = text === undefined ? String(t.body || '') : rewrite(t, text, { name, now });
  if (called !== t.title) {
    const lines = body.split('\n'),
      i = lines.findIndex((l) => plainLine(l));
    if (startsWithTitle(t.title, body) && i >= 0) lines[i] = `# ${escapeTitle(called)}`;
    else lines.unshift(`# ${escapeTitle(called)}`, '');
    body = lines.join('\n');
  }
  if (called === t.title && body === String(t.body || '')) return null;
  const next = recordChange({ ...t, title: called, body }, name, String(t.body || ''), now);
  return { id: t.id, title: called, body, history: next.history };
}
/** Take a thought away: what sat under it moves up to where it was, and no other links to it any more. */
export function without(thoughts, id) {
  const t = thoughts.find((x) => x.id === id),
    home = thoughts.some((x) => x.id === t.home) ? t.home : '',
    out = [{ id, deleted: true }];
  for (const o of thoughts) {
    const c = { id: o.id };
    if (o.links?.includes(id)) c.links = o.links.filter((x) => x !== id);
    if (o.named?.some((n) => n.to === id)) c.named = o.named.filter((n) => n.to !== id);
    if (o.home === id) c.home = home;
    if (o.id !== id && Object.keys(c).length > 1) out.push(c);
  }
  return out;
}
/** Put it last under another. */
export const moved = (thoughts, id, home) => ({
  id,
  home,
  order: home
    ? lastPlace(
        thoughts.filter((t) => t.id !== id),
        home,
      )
    : null,
});
/** Where it could sit: every thought but itself and those under it, as the tree reads. [id, title, depth] */
export function placesFor({ tree }, id) {
  const not = new Set(tree.under(id).map((x) => x.id));
  return [...tree.roots, ...tree.loose]
    .flatMap((r) => tree.under(r))
    .filter((x) => !not.has(x.id))
    .map((x) => [x.id, tree.byId.get(x.id).title, x.depth]);
}
