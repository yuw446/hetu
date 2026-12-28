// Fran's boards on their desk: each board and card a node, and each cord a link from the card that gives to the card that takes.
// The desk's service on this server (auth/src/boards/graph.js) says what's on them, and leaves out what isn't the graph's to know.
import { wikiLinks, boxCodes } from '../text.js';

export const name = 'desk';

const boardId = (id) => `desk:board:${id}`,
  artifactId = (id) => `desk:artifact:${id}`,
  appId = (name) => `app:${name}`;
// Panes that show one of Fran's apps, or all their notes.
const APPS = { invento: 'Invento', garden: 'Thought garden', erb: 'erb', todo: 'To-do', notes: 'Notes' };
const KINDS = {
  camera: 'Webcam',
  media: 'Image or video',
  ai: 'Semantic card',
  arrival: 'Event trigger',
  spot: 'Look for',
  hook: 'Webhook',
  ask: 'Ask me first',
  route: 'Switch',
  loop: 'Loop',
  enter: 'In',
  leave: 'Out',
  made: 'Custom card',
  pd: 'Pd patch',
  folder: 'Stack',
};
const kindName = (k) => KINDS[k] || APPS[k] || k.charAt(0).toUpperCase() + k.slice(1);

/**
 * prompts: whether a Semantic card's prompt is kept as its text, so it can be searched and read. Without it, only the titles and
 * box codes it names are kept, so its exact links stay.
 */
export function toGraph(data, { prompts = true } = {}) {
  const nodes = [],
    shared = new Map(),
    edges = [],
    artifacts = new Set();
  const between = new Map(); // one link for two cards, with every cord between them (two notes can be on two boards)
  for (const a of data.artifacts || []) {
    artifacts.add(a.id);
    nodes.push({ id: artifactId(a.id), type: 'artifact', label: a.name, text: a.about });
  }
  // Without prompts, not their first words either: a Semantic card's title is those, and folding a chain names its board after one.
  const titleOf = (c) => (prompts || c.kind !== 'ai' ? named(c.title) : ''),
    named = (s) => (!prompts && /^Chain: /.test(s) ? 'Chain' : s);
  const cardsOf = new Map((data.boards || []).map((b) => [b.id, b.cards || []]));
  for (const b of data.boards || []) {
    const cards = b.cards || [];
    nodes.push({ id: boardId(b.id), type: 'board', label: named(b.name), props: { cards: cards.length } });
    // A card that holds a note is that note, which the graph has already (adapters/pieces.js).
    const ids = new Map(
      cards.map((c) => [c.id, c.kind === 'note' && c.note ? `pieces:note:${c.note}` : `desk:card:${c.id}`]),
    );
    for (const c of cards) {
      const id = ids.get(c.id),
        edge = (rel, dst) => edges.push({ src: id, rel, dst });
      edge('ON_BOARD', boardId(b.id));
      if (ids.has(c.folder)) edge('IN_STACK', ids.get(c.folder));
      if (APPS[c.kind] && !c.empty) {
        shared.set(c.kind, { id: appId(c.kind), type: 'app', label: APPS[c.kind] });
        edge('SHOWS', appId(c.kind));
      }
      if (artifacts.has(c.artifact)) edge('SHOWS', artifactId(c.artifact));
      if (c.stands_for) edge('SHOWS', c.stands_for);
      if (c.runs) {
        edge('RUNS', boardId(c.runs));
        // What it's given goes to that board's In cards, and what gets to the Out cards is what it gives.
        for (const x of cardsOf.get(c.runs) || []) {
          if (x.kind === 'enter') edges.push({ src: id, rel: 'FEEDS', dst: `desk:card:${x.id}` });
          if (x.kind === 'leave') edges.push({ src: `desk:card:${x.id}`, rel: 'FEEDS', dst: id });
        }
      }
      if (!id.startsWith('desk:')) {
        shared.set(id, { id, type: 'note', label: c.title || 'Untitled note' }); // stands in for a note made since pieces was last read; never replaces one
        continue;
      }
      const waits = c.waits_for ? `: new ${c.waits_for}` : '';
      nodes.push({
        id,
        type: 'card',
        label: titleOf(c) || kindName(c.kind) + waits,
        text: prompts ? c.prompt : namedIn(c.prompt),
        props: {
          kind: c.kind === 'folder' ? 'stack' : c.kind,
          board: named(b.name),
          ...(c.waits_for ? { waits_for: c.waits_for } : {}),
          ...(c.on ? { on: true } : {}),
          ...(c.private ? { private: true } : {}),
          // A webcam or a slider is here so that a chain is whole. Search has nothing to find in it.
          ...(titleOf(c) || waits ? {} : { unlisted: true }),
        },
      });
    }
    for (const { from, out, to, in: into } of b.cords || []) {
      if (!ids.has(from) || !ids.has(to)) continue;
      const src = ids.get(from),
        dst = ids.get(to),
        k = `${src} ${dst}`;
      if (!between.has(k)) {
        between.set(k, []);
        edges.push({ src, rel: 'FEEDS', dst, props: { cords: between.get(k) } });
      }
      between.get(k).push({ out, in: into, board: named(b.name) });
    }
  }
  return {
    nodes,
    shared: [...shared.values()],
    edges,
    ...(data.closed_notes ? { closed: data.closed_notes.map((id) => `pieces:note:${id}`) } : {}),
  };
}

/** Only what a prompt names exactly: "[[Title]] F-001". */
const namedIn = (prompt) => [...wikiLinks(prompt).map((t) => `[[${t}]]`), ...boxCodes(prompt)].join(' ');

/** have: the stamp of the copy the graph holds. Answers null when that's still how the boards are. */
export async function pull(cfg, fetchImpl, { have = '', timeoutMs = 20000 } = {}) {
  const url = `${String(cfg.AUTH_ADMIN_URL || 'http://127.0.0.1:8794').replace(/\/$/, '')}/admin/graph?have=${encodeURIComponent(have)}`;
  const r = await fetchImpl(url, {
    headers: { authorization: `Bearer ${String(cfg.AUTH_ADMIN_TOKEN).trim()}` },
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (!r.ok) throw new Error(`${name}: ${url.split('?')[0]} answered ${r.status}`);
  const data = await r.json();
  return data.same
    ? null
    : {
        ...toGraph(data, { prompts: String(cfg.BOARD_PROMPTS ?? '1').trim() !== '0' }),
        stamp: data.stamp,
        at: data.at,
      };
}
