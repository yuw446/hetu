// The owner's boards as Hetu's graph reads them: which cards there are, what they're called, what Semantic cards are asked, and
// which cord goes where. The graph service on this server asks for it with ADMIN_TOKEN (../../src/adapters/desk.js).
//
// What never goes: where cards sit, answers and past runs, what custom cards keep or give out, API keys and webhook addresses.
// What came in a file from someone else (desk.js, given) goes without its texts, and its names say so: agents read the graph, and
// a stranger's words there could pass for Fran's.
// A card marked as sensitive goes as its kind and which cards it's joined to (unread.js), and closed_notes names the notes that the graph
// drops with it, whatever the notes' own service sent it before. at: when this was read, so an older copy never takes a newer one's place.
// A card that people's feedback reaches (private.js) goes as its kind and its cords, and nothing else.
import crypto from 'node:crypto';
import { eventFor } from '../../desk/cords/patch.js';
import { unread, cordFor } from './unread.js';
import { calledIn, calledWith } from '../../desk/cards/dress.js';

export function graphView({ email, desk, made = null, ai = null, now = Date.now }) {
  const shut = unread(desk, email),
    hidden = new Set([...desk.privateCards(email), ...shut.cards]),
    asks = ai?.asks(email) || new Map();
  // Folding a chain names its board after its first Semantic card ("Chain: …"), which may be one that feedback reaches.
  const boards = desk.list(email),
    nameless = new Set(
      boards.filter((b) => /^Chain: /.test(b.name) && b.layout.panes.some((p) => hidden.has(p.id))).map((b) => b.id),
    );
  const all = made?.list(email) || [],
    theirs = desk.given(email, new Set(all.filter((a) => a.given).map((a) => a.id))),
    marked = (s) => `From someone else’s file: ${/^Chain: /.test(s) ? 'Chain' : s}`;
  const card = (p, b) => {
    if (shut.cards.has(p.id))
      return { id: p.id, kind: p.app, ...(p.folder ? { folder: p.folder } : {}), private: true };
    const { layout } = b;
    const base = {
      id: p.id,
      kind: p.app,
      ...(p.folder ? { folder: p.folder } : {}),
      ...(p.piece ? { note: p.piece } : {}),
      ...(p.empty ? { empty: true } : {}),
    };
    if (hidden.has(p.id)) return { ...base, private: true };
    const strange = theirs.card(p, b),
      waits = p.app === 'arrival' && eventFor(layout, p.id)?.type;
    return {
      ...base,
      ...(strange ? { from_file: true } : {}),
      ...(calledIn(p) && !strange ? { title: calledWith(p, nameless.has(p.board) ? 'Chain' : p.title) } : {}),
      ...(['ai', 'paint'].includes(p.app) && asks.get(p.id) && !strange ? { prompt: asks.get(p.id) } : {}),
      ...(p.made ? { artifact: p.made } : {}),
      ...(p.app === 'entry' && p.of
        ? { stands_for: p.of }
        : p.app === 'item' && p.item
          ? { stands_for: `invento:item:${p.item}` }
          : {}),
      ...(p.app === 'chain' && p.board ? { runs: p.board } : {}),
      ...(waits ? { waits_for: waits } : {}),
      ...(p.on ? { on: true } : {}),
    };
  };
  const view = {
    boards: boards.map((b) => ({
      id: b.id,
      name: nameless.has(b.id) ? 'Chain' : theirs.board(b) ? marked(b.name) : b.name,
      cards: b.layout.panes.map((p) => card(p, b)),
      cords: desk.isLocked?.(email, b.id)
        ? []
        : b.layout.cables.map((whole) => {
            const c = cordFor(whole, shut.cards);
            if (
              !c.as ||
              !(
                theirs.board(b) ||
                theirs.card(
                  b.layout.panes.find((p) => p.id === c.to),
                  b,
                )
              )
            )
              return c;
            const { as, ...cord } = c;
            return cord;
          }),
    })),
    artifacts: all
      .filter((a) => !shut.artifacts.has(a.id))
      .map(({ id, name, about, given }) => (given ? { id, name: marked(name), about: '' } : { id, name, about })),
    closed_notes: [...shut.notes].sort(),
  };
  // Changes only when something here does, so the graph can ask often and read again only then.
  return {
    at: now(),
    stamp: crypto.createHash('sha256').update(JSON.stringify(view)).digest('hex').slice(0, 32),
    ...view,
  };
}
