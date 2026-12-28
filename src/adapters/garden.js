// Thought garden (garden.home.test): thoughts, their links to each other, tags and the pages they cite.
import { fetchExport } from './http.js';
import { tagId, urlId, norm, wikiLinks } from '../text.js';

const iso = (ms) => {
  const d = new Date(Number(ms));
  return Number.isFinite(d.getTime()) ? d.toISOString() : '';
};

export const name = 'garden';

export function toGraph(data, baseUrl = data.base_url || '') {
  const base = String(baseUrl || '').replace(/\/$/, '');
  const thoughts = (data.thoughts || []).filter((t) => t && !t.deleted && typeof t.title === 'string');
  const nodes = [],
    shared = new Map(),
    edges = [];
  const share = (id, type, label) => {
    if (!shared.has(id)) shared.set(id, { id, type, label });
    return id;
  };
  const byTitle = new Map(thoughts.map((t) => [norm(t.title), t.id]));
  const ids = new Set(thoughts.map((t) => t.id));

  for (const t of thoughts) {
    const id = `garden:thought:${t.id}`;
    const growth = Array.isArray(t.growth) ? t.growth : [];
    const text = [t.body, ...growth.map((g) => g?.text)].filter((x) => typeof x === 'string' && x).join('\n');
    nodes.push({
      id,
      type: 'thought',
      label: t.title || 'Untitled',
      text,
      url: base ? `${base}/#/t/${encodeURIComponent(t.id)}` : '',
      props: {
        stage: t.stage || 'seedling',
        tags: t.tags || [],
        growth: growth.length,
        ...(t.checked ? { checked: iso(t.checked) } : {}),
        ...(t.about?.length ? { items: t.about.map((a) => String(a.item)) } : {}),
        created: iso(t.created) || undefined,
      },
      updated: iso(t.updated),
    });
    const linked = new Set((t.links || []).filter((x) => ids.has(x) && x !== t.id));
    if (ids.has(t.home) && t.home !== t.id) linked.add(t.home); // the thought it sits under
    for (const title of wikiLinks(text)) {
      const other = byTitle.get(norm(title));
      if (other && other !== t.id) linked.add(other);
    }
    for (const other of linked) edges.push({ src: id, rel: 'LINKS_TO', dst: `garden:thought:${other}` });
    for (const tag of t.tags || [])
      if (String(tag).trim()) edges.push({ src: id, rel: 'TAGGED', dst: share(tagId(tag), 'tag', String(tag).trim()) });
    for (const s of t.sources || []) {
      const uid = s?.url && urlId(s.url);
      if (uid)
        edges.push({
          src: id,
          rel: 'CITES',
          dst: share(uid, 'url', s.title?.trim() || s.url),
          props: s.note ? { note: String(s.note).slice(0, 300) } : undefined,
        });
    }
  }
  return { nodes, shared: [...shared.values()], edges };
}

export async function pull(cfg, fetchImpl) {
  const data = await fetchExport({ name, baseUrl: cfg.GARDEN_URL, token: cfg.GARDEN_TOKEN }, fetchImpl);
  return toGraph(data, cfg.GARDEN_PUBLIC_URL || data.base_url || cfg.GARDEN_URL);
}
