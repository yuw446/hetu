// erb (erb.home.test): Chinese herbal medicine reference. Herbs, formulas, and the patterns and symptoms they are
// indicated for. Read-only: the content comes from erb's repository, not from anyone's use of the app.
import { fetchExport } from './http.js';

export const name = 'erb';

/** Pattern-like vocabulary (证, 病) vs what is observed (症, 征). */
const vocabType = (kind) => (kind === 'pattern' || kind === 'disease' ? 'pattern' : 'symptom');
const toneless = (s) => (typeof s === 'string' ? s.normalize('NFD').replace(/\p{M}/gu, '').normalize('NFC') : s);
/** Every name a person might use for it: 人参, 人參, rén shēn, ren shen, Ginseng, Panax ginseng. */
const names = (x) => [
  ...new Set(
    [x.simplified, x.traditional, x.pinyin, toneless(x.pinyin), x.en, x.latin, ...(x.aliases || [])].filter(
      (s) => typeof s === 'string' && s.trim(),
    ),
  ),
];

export function toGraph(data, baseUrl = data.base_url || '') {
  const base = String(baseUrl || '').replace(/\/$/, '');
  const link = (path) => (base ? `${base}/#/${path}` : '');
  const nodes = [],
    edges = [];
  const herbIds = new Set((data.herbs || []).map((h) => h.id));
  const vocab = new Map((data.tags || []).map((t) => [t.id, t]));
  const vocabId = (id) => `erb:${vocabType(vocab.get(id).kind)}:${id}`;

  for (const t of vocab.values()) {
    const type = vocabType(t.kind);
    nodes.push({
      id: vocabId(t.id),
      type,
      label: `${t.simplified} ${t.en}`.trim(),
      text: [t.pinyin, t.traditional, t.definition].filter(Boolean).join('\n'),
      url:
        type === 'pattern'
          ? link(`pattern/${encodeURIComponent(t.id)}`)
          : link(`filter?tags=${encodeURIComponent(t.id)}`),
      props: { kind: t.kind, names: names(t), pinyin: t.pinyin, en: t.en },
    });
    for (const m of t.manifestations || [])
      if (vocab.has(m) && m !== t.id) edges.push({ src: vocabId(t.id), rel: 'HAS_SIGN', dst: vocabId(m) });
  }
  for (const h of data.herbs || []) {
    const id = `erb:herb:${h.id}`;
    nodes.push({
      id,
      type: 'herb',
      label: `${h.simplified} ${h.en || ''}`.trim(),
      text: [h.pinyin, h.traditional, h.latin, ...(h.aliases || []), h.category, h.actions].filter(Boolean).join('\n'),
      url: link(`herb/${encodeURIComponent(h.id)}`),
      props: {
        names: names(h),
        pinyin: h.pinyin,
        en: h.en,
        category: h.category,
        nature: h.nature,
        flavours: h.flavours,
        channels: h.channels,
      },
    });
    for (const t of h.tags || []) if (vocab.has(t)) edges.push({ src: id, rel: 'INDICATED_FOR', dst: vocabId(t) });
  }
  for (const f of data.formulas || []) {
    const id = `erb:formula:${f.id}`;
    nodes.push({
      id,
      type: 'formula',
      label: `${f.simplified} ${f.en || ''}`.trim(),
      text: [f.pinyin, f.traditional, f.source, f.actions, f.indications].filter(Boolean).join('\n'),
      url: link(`formula/${encodeURIComponent(f.id)}`),
      props: { names: names(f), pinyin: f.pinyin, en: f.en, source: f.source },
    });
    for (const i of f.ingredients || [])
      if (herbIds.has(i.herb))
        edges.push({ src: id, rel: 'CONTAINS', dst: `erb:herb:${i.herb}`, props: { role: i.role, dose_g: i.dose_g } });
    for (const t of f.tags || []) if (vocab.has(t)) edges.push({ src: id, rel: 'INDICATED_FOR', dst: vocabId(t) });
  }
  return { nodes, shared: [], edges };
}

export async function pull(cfg, fetchImpl) {
  const data = await fetchExport({ name, baseUrl: cfg.ERB_URL, token: cfg.ERB_TOKEN }, fetchImpl);
  return toGraph(data, cfg.ERB_PUBLIC_URL || data.base_url || cfg.ERB_URL);
}
