// What somebody changed on a board they work on together (visiting.js), as small steps for their host's Hetu (src/friends/doing.js), and that board as the desk shows it.

const cordKey = (c) => `${c.from} ${c.out} ${c.to} ${c.in}`,
  same = (a, b) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null),
  byId = (l) => new Map(l.panes.map((p) => [p.id, p]));

/** From one layout to another. can: src/friends/may.js, as the page got it. A new note's step says which note it is here (note). What can't be done here at all is { no }. */
export function stepsFrom(was, is, can) {
  const had = byId(was),
    has = byId(is),
    steps = [];
  const changed = (p, old) => {
    const to = {};
    for (const k of [...can.place, ...(can.sets[p.app] || []), ...(can.own[p.app] || [])])
      if (!same(p[k], old[k])) to[k] = p[k] ?? null;
    return to;
  };
  const cordsWas = new Map(was.cables.map((c) => [cordKey(c), c])),
    cordsIs = new Map(is.cables.map((c) => [cordKey(c), c])),
    step = (what, { from, out, to, in: into }) => ({ do: what, from, out, to, in: into });
  for (const p of is.panes) {
    const old = had.get(p.id);
    if (!old) continue;
    if (!same(p.name, old.name)) steps.push({ no: 'Cards can’t be given a name from here yet.' });
    const to = changed(p, old);
    if (Object.keys(to).length) steps.push({ do: 'set', card: p.id, ...to });
  }
  for (const [key, c] of cordsWas)
    if (!cordsIs.has(key) && has.has(c.from) && has.has(c.to)) steps.push(step('uncord', c));
  for (const p of is.panes) {
    if (had.has(p.id)) continue;
    if (!can.adds.includes(p.app)) {
      steps.push({ no: 'That kind of card can’t be added here yet.' });
      continue;
    }
    const { x, y, w, h } = p,
      more = changed(p, { x, y, w, h });
    steps.push({ do: 'add', card: p.id, app: p.app, x, y, w, h, ...(p.app === 'note' ? { note: p.piece } : {}) });
    if (Object.keys(more).length) steps.push({ do: 'set', card: p.id, ...more });
  }
  for (const [key, c] of cordsIs) if (!cordsWas.has(key)) steps.push(step('cord', c));
  for (const p of was.panes) if (!has.has(p.id)) steps.push({ do: 'close', card: p.id });
  return steps;
}

/** Their board for the desk here: theirs in all it says, and what only this page knows of a card (its fold, its place in front) as it is here. */
export function showOf(theirs, here, { known, piece }) {
  const had = byId(here);
  return {
    ...here,
    panes: theirs.panes.map((p) => {
      const own = Object.fromEntries(Object.entries(had.get(p.id) || {}).filter(([k]) => !known.includes(k)));
      return { ...own, ...p, ...(p.piece ? { piece: piece(p.id) } : {}) };
    }),
    cables: theirs.cables,
  };
}
/** Whether the desk has to hear of this one. */
export function unlike(is, here, known) {
  const had = byId(here),
    cords = (l) => l.cables.map(cordKey).sort().join('\n');
  return (
    is.panes.length !== here.panes.length ||
    cords(is) !== cords(here) ||
    is.panes.some((p) => {
      const h = had.get(p.id);
      return !h || [...new Set([...Object.keys(p), ...known])].some((k) => !same(p[k], h[k]));
    })
  );
}
