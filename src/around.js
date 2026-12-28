// What a card or a note on a board is related to, for X-ray on the desk (auth/src/boards/around.js): its links to things in the apps, both ways.
// How cards stand on boards isn't said here, since the desk knows that itself, and from the boards as they are now.
const DESKS = new Set(['ON_BOARD', 'IN_STACK', 'FEEDS', 'SHOWS', 'RUNS']);

/** node(id): a record with its links, as the store gives it. Answers { id: [{ rel, back, inferred, thing: { id, type, label, code } }] } for those of the ids that are there; back: the link comes from the other thing. */
export function aroundOf(ids, node, most = 80) {
  const out = {};
  for (const id of ids) {
    const n = node(id);
    if (!n) continue;
    const said = (links, back) =>
      links
        .filter((l) => !DESKS.has(l.rel) && l.node)
        .map((l) => ({
          rel: l.rel,
          ...(back ? { back } : {}),
          ...(l.edge?.inferred ? { inferred: true } : {}),
          thing: {
            id: l.node.id,
            type: l.node.type,
            label: l.node.label,
            ...(l.node.type === 'box' ? { code: l.node.app_id } : {}),
          },
        }));
    out[id] = [...said(n.out, false), ...said(n.in, true)].sort((a, b) => !!a.inferred - !!b.inferred).slice(0, most);
  }
  return out;
}
