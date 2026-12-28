// A thought as the garden keeps it: known fields only, within sensible sizes. A field that isn't listed here is
// dropped on save. Hetu keeps a copy of this file (auth/desk/cards/clean-thought.js): change it here first.
export const ID = /^[a-z0-9]{4,64}$/i;
const ITEM = /^[1-9]\d{0,14}$/;
export const STAGES = ['seedling', 'budding', 'evergreen'];
// Whose words a thought is: read from its source, Claude's wording or guess, or your own view. '' is a thought from
// before this was kept (sayerOf in server/tree.js tells whose it is).
export const SAYERS = ['source', 'claude', 'me'];

const str = (v, n) => String(v ?? '').slice(0, n);
const arr = (v) => (Array.isArray(v) ? v : []);
const idOr = (v) => (typeof v === 'string' && ID.test(v) ? v : '');

/** The thought with only its known fields, or null when it isn't one. */
export function cleanThought(t) {
  if (t?.deleted) return { id: t.id, deleted: true, updated: Number(t.updated) || Date.now() };
  if (typeof t?.title !== 'string') return null;
  const order = Number(t.order);
  return {
    id: t.id,
    title: str(t.title, 300),
    body: str(t.body, 100000),
    stage: STAGES.includes(t.stage) ? t.stage : 'seedling',
    tags: arr(t.tags)
      .slice(0, 50)
      .map((x) => str(x, 60)),
    links: arr(t.links)
      .filter((x) => ID.test(x))
      .slice(0, 500),
    // Its place in the tree: the one thought it sits under, and where among the others there.
    home: idOr(t.home) === t.id ? '' : idOr(t.home),
    order: t.order != null && Number.isFinite(order) ? order : null,
    // Links with a name ("treats"), read from this thought to the other. Each is in `links` too.
    named: arr(t.named)
      .filter((n) => idOr(n?.to) && n.to !== t.id && str(n?.name, 60).trim())
      .slice(0, 200)
      .map((n) => ({ to: n.to, name: str(n.name, 60).trim() })),
    // The things it is about: items in Invento, by their number there. The name is the item's as last seen.
    about: arr(t.about)
      .filter((a) => ITEM.test(String(a?.item ?? '')))
      .slice(0, 50)
      .map((a) => ({ item: String(a.item), name: str(a.name, 300).trim() })),
    by: SAYERS.includes(t.by) ? t.by : '',
    checked: Math.max(0, Math.trunc(Number(t.checked)) || 0), // when its owner ticked it as checked; 0 is not yet
    question: str(t.question, 500).trim(), // what is still open about it
    sources: arr(t.sources)
      .slice(0, 200)
      .map((s) => ({
        title: str(s?.title, 300),
        url: /^https?:\/\//.test(s?.url || '') ? str(s.url, 2000) : '',
        note: str(s?.note, 1000),
      })),
    growth: arr(t.growth)
      .slice(0, 2000)
      .map((g) => ({ at: Number(g?.at) || Date.now(), text: str(g?.text, 20000) })),
    // Who planted the note and each time it grew or changed, with the date (newest last).
    history: arr(t.history)
      .slice(-500)
      .map((h) => ({
        at: Number(h?.at) || Date.now(),
        by: str(h?.by, 120),
        kind: ['planted', 'grew', 'edited'].includes(h?.kind) ? h.kind : 'edited',
        words: Math.trunc(Number(h?.words)) || 0,
      })),
    created: Number(t.created) || Date.now(),
    updated: Number(t.updated) || Date.now(),
  };
}
