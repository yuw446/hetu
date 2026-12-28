// Hetu's pieces (pieces/ in this repo): notes for now, with their [[links]] and tags.
import { fetchExport } from './http.js';
import { tagId, norm, wikiLinks } from '../text.js';

export const name = 'pieces';

/** A note's title is its first line; the rest is its text. */
const bodyOf = (content) =>
  String(content ?? '')
    .replace(/\r\n?/g, '\n')
    .replace(/^\s*[^\n]*\n?/, '')
    .trim();

export function toGraph(data) {
  const pieces = (data.pieces || []).filter(
    (p) => p && typeof p.id === 'string' && typeof p.title === 'string' && !p.binned,
  );
  const nodes = [],
    shared = new Map(),
    edges = [];
  const share = (id, type, label) => {
    if (!shared.has(id)) shared.set(id, { id, type, label });
    return id;
  };
  const gid = (p) => `pieces:${p.type || 'note'}:${p.id}`;
  const byTitle = new Map(pieces.map((p) => [norm(p.title), p]));

  for (const p of pieces) {
    const id = gid(p),
      text = bodyOf(p.content);
    nodes.push({
      id,
      type: p.type || 'note',
      label: p.title || 'Untitled',
      text,
      url: '',
      props: {
        tags: p.tags || [],
        version: p.version,
        created: p.created,
        ...(p.meta?.visited ? { from_visitor: true } : {}),
      },
      updated: p.updated || '',
    });
    const linked = new Set();
    for (const title of wikiLinks(text)) {
      const other = byTitle.get(norm(title));
      if (other && other.id !== p.id) linked.add(gid(other));
    }
    for (const dst of linked) edges.push({ src: id, rel: 'LINKS_TO', dst });
    for (const tag of p.tags || [])
      if (String(tag).trim()) edges.push({ src: id, rel: 'TAGGED', dst: share(tagId(tag), 'tag', String(tag).trim()) });
  }
  return { nodes, shared: [...shared.values()], edges };
}

export async function pull(cfg, fetchImpl) {
  return toGraph(await fetchExport({ name, baseUrl: cfg.PIECES_URL, token: cfg.PIECES_TOKEN }, fetchImpl));
}
