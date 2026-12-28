// The garden as a tree: every thought has at most one home (the thought it sits under), and any other connection is
// a link. Hetu's Garden card draws it, from a copy of this file (auth/desk/cards/thought-tree.js):
// change it here first. Nothing here changes a thought.
import { plainLine, startsWithTitle } from '../notes/markdown-title.js';
import { withoutDates } from '../notes/note-blocks.js';

/** Whose words a thought is: 'source', 'claude' or 'me'. Older thoughts don't say: Claude's if Claude planted it. */
export function sayerOf(t) {
  if (t.by) return t.by;
  return (t.history || []).find((h) => h.kind === 'planted')?.by === 'Claude' ? 'claude' : 'me';
}
/** Your own view has nothing to verify; what a source or Claude says does. */
export const needsCheck = (t) => sayerOf(t) !== 'me';

/** A thought's text on one line: no title, dates or Markdown marks. */
export function summaryOf(t, max = 400) {
  const lines = withoutDates(t.body).split('\n');
  if (startsWithTitle(t.title, t.body)) {
    const i = lines.findIndex((l) => plainLine(l));
    lines.splice(0, i + 1);
  }
  let fence = false;
  const text = lines
    .map((l) => {
      if (/^\s*(```|~~~)/.test(l)) {
        fence = !fence;
        return '';
      }
      if (/^\s*\|?[\s|:-]+\|?\s*$/.test(l)) return ''; // rules, and the line under a table's heading
      return fence ? l.trim() : plainLine(l).replace(/&nbsp;/g, ' ');
    })
    .filter((l) => l.trim())
    .join(' ')
    .replace(/\s+/g, ' ')
    .trim();
  return text.length > max ? `${text.slice(0, max).replace(/\s+\S*$/, '')}…` : text;
}

/**
 * The tree over a list of thoughts: { roots, loose, kids(id), homeOf(id), path(id), under(id) }.
 * A home that is missing, deleted or would go round in a circle doesn't count. `loose` are thoughts with no home and
 * nothing under them: not in the tree yet.
 */
export function buildTree(thoughts) {
  const byId = new Map(thoughts.map((t) => [t.id, t]));
  const home = new Map();
  for (const t of thoughts) if (t.home && t.home !== t.id && byId.has(t.home)) home.set(t.id, t.home);
  // Two devices can each move a thought under the other. Follow the homes up from every thought; where they come
  // back to it, the thought with the smallest id lets go, so every device settles on the same tree.
  for (const t of thoughts) {
    const seen = [];
    let at = t.id;
    while (home.has(at) && !seen.includes(at)) {
      seen.push(at);
      at = home.get(at);
    }
    const start = seen.indexOf(at);
    if (home.has(at) && start >= 0) home.delete(seen.slice(start).sort()[0]);
  }
  const kids = new Map();
  for (const [id, h] of home) {
    if (!kids.has(h)) kids.set(h, []);
    kids.get(h).push(id);
  }
  const place = (id) => {
    const t = byId.get(id);
    return [t.order ?? Infinity, Number(t.created) || 0, id];
  };
  const inOrder = (a, b) => {
    const x = place(a),
      y = place(b);
    return x[0] === y[0] ? x[1] - y[1] || (x[2] < y[2] ? -1 : 1) : x[0] - y[0];
  };
  for (const list of kids.values()) list.sort(inOrder);
  const tops = thoughts
    .filter((t) => !home.has(t.id))
    .map((t) => t.id)
    .sort(inOrder);
  const kidsOf = (id) => kids.get(id) || [];
  const homeOf = (id) => home.get(id) || '';
  const under = (id, depth = 0) => [{ id, depth }, ...kidsOf(id).flatMap((k) => under(k, depth + 1))];
  const path = (id) => {
    const up = [];
    for (let at = homeOf(id); at; at = homeOf(at)) up.unshift(at);
    return up;
  };
  return {
    byId,
    roots: tops.filter((id) => kidsOf(id).length),
    loose: tops.filter((id) => !kidsOf(id).length),
    kids: kidsOf,
    homeOf,
    path,
    under,
  };
}

/** A thought that only gathers others: a title with nothing written under it. It isn't counted or checked. */
export const isHeading = (tree, t) => tree.kids(t.id).length > 0 && !summaryOf(t);

/** How many thoughts are in a branch, and how many of those that need a check have one. */
export function countBranch(tree, id) {
  const list = tree
    .under(id)
    .map((x) => tree.byId.get(x.id))
    .filter((t) => !isHeading(tree, t));
  const toCheck = list.filter(needsCheck);
  return { thoughts: list.length, toCheck: toCheck.length, checked: toCheck.filter((t) => t.checked).length };
}
