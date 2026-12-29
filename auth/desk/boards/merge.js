// Two changes to one board: what this page did, and what was saved from somewhere else in the meantime (another device,
// or an agent through Hetu's MCP). Both are kept. Where they changed the very same thing, this page's change stays.
import { sameCord, sameNotes, NOTES } from '../cords/patch.js';
import { USUAL, mostOf } from './grow-rules.js';

const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

/** One pane, field by field. */
function pane(base, mine, theirs) {
  const out = {};
  for (const k of new Set([...Object.keys(mine), ...Object.keys(theirs)])) {
    const v = same(mine[k], base[k]) ? theirs[k] : mine[k];
    if (v !== undefined) out[k] = v;
  }
  return out;
}

/** base: the board as both last had it. Answers a new layout; the camera is this page's own. */
export function merge(base, mine, theirs) {
  const find = (l, id) => l.panes.find((p) => p.id === id);
  const panes = [];
  for (const m of mine.panes) {
    const b = find(base, m.id),
      t = find(theirs, m.id);
    if (t) panes.push(pane(b || {}, m, t));
    else if (!b) panes.push(m); // new here; one that was in base is closed elsewhere
  }
  for (const t of theirs.panes) if (!find(mine, t.id) && !find(base, t.id)) panes.push(t);
  // An end in a board card is there while the card is: what's inside is another board's to say (nest.js).
  const ids = new Set(panes.map((p) => p.id)),
    there = (id) => ids.has(id.split('.')[0]),
    like = (l, c) => l.cables.find((x) => sameCord(x, c)),
    has = (l, c) => !!like(l, c);
  const cables = [
    ...mine.cables.filter((c) => has(theirs, c) || !has(base, c)),
    ...theirs.cables.filter((c) => !has(mine, c) && !has(base, c)),
  ]
    .filter((c) => there(c.from) && there(c.to))
    .map((c) => {
      // Wireless or not, its place and its picture's name: a change of mine goes first.
      const t = like(theirs, c),
        b = like(base, c),
        now = { from: c.from, out: c.out, to: c.to, in: c.in };
      for (const k of NOTES) {
        const v = t && (c[k] || '') === (b?.[k] || '') ? t[k] : c[k];
        if (v) now[k] = v;
      }
      return sameNotes(c, now) ? c : now;
    });
  // A control given a cord here and another one there: both keep theirs (patch.js).
  for (const [i, p] of panes.entries()) {
    const t = find(theirs, p.id),
      more = (t?.controls || [])
        .concat(find(mine, p.id)?.controls || [])
        .filter(
          (c) => !p.controls?.some((x) => x.name === c.name) && cables.some((x) => x.to === p.id && x.in === c.name),
        );
    if (more.length)
      panes[i] = {
        ...p,
        controls: [...(p.controls || []), ...more.filter((c, k) => more.findIndex((x) => x.name === c.name) === k)],
      };
  }
  // And so with the blocks of an answer that cords leave from (block-ports.js).
  for (const [i, p] of panes.entries()) {
    const more = [mine, theirs]
      .flatMap((l) => find(l, p.id)?.blocks || [])
      .filter(
        (b) => !p.blocks?.some((x) => x.port === b.port) && cables.some((c) => c.from === p.id && c.out === b.port),
      );
    if (more.length)
      panes[i] = { ...p, blocks: [...(p.blocks || []), ...new Map(more.map((b) => [b.port, b])).values()] };
  }
  const deck = [...new Set([...mine.deck, ...theirs.deck])].filter((id) => ids.has(id));
  const look = {}; // the board's own icon and colour: a change of mine goes first
  for (const k of ['icon', 'colour']) {
    const v = mine[k] !== base[k] ? mine[k] : theirs[k];
    if (v) look[k] = v;
  }
  const { icon, colour, ...rest } = mine,
    most = Math.max(mostOf(mine), mostOf(theirs), mostOf({ panes })); // room that was made stays
  return { ...rest, ...look, ...(most > USUAL ? { most } : {}), panes, cables, deck };
}

/**
 * The same, when theirs is the board as it's saved now: a card that waits for Start there goes on waiting, also when Start was just
 * pressed here. That press was for the cards as this page showed them, and an agent may have changed one since. base: null when it isn't known.
 */
export function joinSaved(base, mine, theirs) {
  const waits = new Set(theirs.panes.filter((p) => p.wait).map((p) => p.id)),
    layout = base ? merge(base, mine, theirs) : { ...mine };
  return { ...layout, panes: layout.panes.map((p) => (waits.has(p.id) && !p.wait ? { ...p, wait: true } : p)) };
}
/** Whether Start was pressed on this page since base, for a card that waits again now. */
export const startUndone = (base, mine, now) =>
  !!base &&
  base.panes.some(
    (b) => b.wait && now.panes.some((p) => p.id === b.id && p.wait) && mine.panes.some((p) => p.id === b.id && !p.wait),
  );
