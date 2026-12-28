// Invento (invento.home.test): inventories, boxes and items, with their tags and box locations.
import { fetchExport } from './http.js';
import { tagId, placeId } from '../text.js';

export const name = 'invento';

/** Turn Invento's export into graph records. Pure, so it can be tested without a server. */
export function toGraph(data, baseUrl = data.base_url || '') {
  const base = String(baseUrl || '').replace(/\/$/, '');
  const nodes = [],
    shared = new Map(),
    edges = [];
  const share = (id, type, label) => {
    if (!shared.has(id)) shared.set(id, { id, type, label });
    return id;
  };
  const invIds = new Set();

  for (const v of data.inventories || []) {
    const id = `invento:inventory:${v.id}`;
    invIds.add(v.id);
    nodes.push({
      id,
      type: 'inventory',
      label: v.name || `Inventory ${v.id}`,
      url: base,
      props: { prefix: v.prefix, role: v.role },
    });
  }
  const boxIds = new Set();
  const boxInfo = new Map((data.boxes || []).map((b) => [b.id, b]));
  for (const b of data.boxes || []) {
    const id = `invento:box:${b.id}`;
    boxIds.add(b.id);
    nodes.push({
      id,
      type: 'box',
      label: b.name ? `${b.code} ${b.name}` : b.code,
      text: [b.name, b.location].filter(Boolean).join('\n'),
      url: base ? `${base}/b/${encodeURIComponent(b.code)}` : '',
      props: { code: b.code, name: b.name || '', location: b.location || '' },
      updated: b.created_at,
    });
    if (invIds.has(b.inventory_id))
      edges.push({ src: id, rel: 'IN_INVENTORY', dst: `invento:inventory:${b.inventory_id}` });
    if (b.location && b.location.trim()) {
      edges.push({ src: id, rel: 'LOCATED_AT', dst: share(placeId(b.location), 'place', b.location.trim()) });
    }
  }
  for (const raw of data.items || []) {
    const it = { ...raw, name: String(raw.name ?? ''), notes: String(raw.notes ?? '') };
    const id = `invento:item:${it.id}`;
    const tags = (Array.isArray(it.tags) ? it.tags : []).map(String);
    const label = it.name?.trim() || (tags.length ? tags.slice(0, 3).join(', ') : `Item ${it.id}`);
    nodes.push({
      id,
      type: 'item',
      label,
      text: [it.name, it.notes, tags.join(' ')].filter(Boolean).join('\n'),
      url: base ? `${base}/#/item/${it.id}` : '',
      props: {
        qty: it.qty,
        tags,
        named: !!it.name?.trim(),
        notes: String(it.notes || '').slice(0, 4000),
        box: it.box_code || null,
        box_name: boxInfo.get(it.box_id)?.name || undefined,
        place: boxInfo.get(it.box_id)?.location || undefined,
        photos: it.photo_count || 0,
        photo: it.photo || undefined,
        box_id: it.box_id ?? undefined,
        created: it.created_at,
      },
      updated: it.updated_at,
    });
    if (invIds.has(it.inventory_id))
      edges.push({ src: id, rel: 'IN_INVENTORY', dst: `invento:inventory:${it.inventory_id}` });
    if (it.box_id != null && boxIds.has(it.box_id))
      edges.push({ src: id, rel: 'IN_BOX', dst: `invento:box:${it.box_id}` });
    for (const t of tags)
      if (String(t).trim()) edges.push({ src: id, rel: 'TAGGED', dst: share(tagId(t), 'tag', String(t).trim()) });
  }
  return { nodes, shared: [...shared.values()], edges };
}

/** What the desk's item cards show (auth/src/cards/items.js), from the graph's own records: every item and box, each with its number in Invento. */
export function shelf(nodes) {
  const own = (n) => n.id.split(':').slice(2).join(':'),
    all = nodes
      .filter((n) => n.source === name)
      .map((n) => ({ ...n, props: typeof n.props === 'string' ? JSON.parse(n.props || '{}') : n.props || {} }));
  return {
    boxes: all
      .filter((n) => n.type === 'box')
      .map((n) => ({ id: own(n), code: n.props.code, name: n.props.name || '' })),
    items: all
      .filter((n) => n.type === 'item')
      .map(({ props: p, ...n }) => ({
        id: own(n),
        name: n.label,
        qty: p.qty ?? 1,
        tags: p.tags || [],
        notes: p.notes || '',
        url: n.url || '',
        box: p.box_id == null ? '' : String(p.box_id),
        box_name: p.box_name || p.box || '',
        ...(p.photo ? { photo: p.photo } : {}),
      })),
  };
}

export async function pull(cfg, fetchImpl) {
  const data = await fetchExport({ name, baseUrl: cfg.INVENTO_URL, token: cfg.INVENTO_TOKEN }, fetchImpl);
  return toGraph(data, cfg.INVENTO_PUBLIC_URL || data.base_url || cfg.INVENTO_URL);
}
