// The to-do app (todo.home.test): lists and tasks, with their tags, subtasks and due dates.
// Open tasks and tasks done in the last 30 days; the app keeps the rest.
import { fetchExport } from './http.js';
import { tagId } from '../text.js';

export const name = 'todo';

const repeatText = (r) => {
  if (!r || !r.unit) return '';
  const n = Number(r.every) || 1;
  const days =
    Array.isArray(r.days) && r.days.length
      ? ` on ${r.days.map((d) => ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][d]).join(', ')}`
      : '';
  return `every ${n === 1 ? r.unit : `${n} ${r.unit}s`}${days}`;
};

export function toGraph(data, baseUrl = data.base_url || '') {
  const base = String(baseUrl || '').replace(/\/$/, '');
  const nodes = [],
    shared = new Map(),
    edges = [];
  const share = (id, type, label) => {
    if (!shared.has(id)) shared.set(id, { id, type, label });
    return id;
  };
  const lists = (data.lists || []).filter((l) => l && !l.deleted && typeof l.id === 'string');
  const listName = new Map(lists.map((l) => [l.id, String(l.name || 'List')]));
  for (const l of lists) {
    nodes.push({
      id: `todo:list:${l.id}`,
      type: 'list',
      label: listName.get(l.id),
      url: base ? `${base}/#list/${l.id}` : '',
      props: { archived: !!l.archived, sections: (l.sections || []).map((s) => s.name) },
      updated: l.updated ? new Date(l.updated).toISOString() : undefined,
    });
  }
  const tasks = (data.tasks || []).filter(
    (t) => t && !t.deleted && typeof t.id === 'string' && typeof t.title === 'string',
  );
  const ids = new Set(tasks.map((t) => t.id));
  for (const t of tasks) {
    const id = `todo:task:${t.id}`;
    const tags = (Array.isArray(t.tags) ? t.tags : []).map(String).filter((x) => x.trim());
    nodes.push({
      id,
      type: 'task',
      label: t.title || 'Untitled task',
      text: [t.title, t.notes, tags.join(' ')].filter(Boolean).join('\n'),
      url: base ? `${base}/#task/${t.id}` : '',
      props: {
        notes: String(t.notes || '').slice(0, 2000),
        due: t.due?.date || undefined,
        time: t.due?.time || undefined,
        repeat: repeatText(t.repeat) || undefined,
        priority: t.priority < 4 ? t.priority : undefined,
        done: !!t.done,
        list: t.list ? listName.get(t.list) || '' : 'Inbox',
        tags,
      },
      updated: t.updated ? new Date(t.updated).toISOString() : undefined,
    });
    if (t.list && listName.has(t.list)) edges.push({ src: id, rel: 'IN_LIST', dst: `todo:list:${t.list}` });
    if (t.parent && ids.has(t.parent)) edges.push({ src: id, rel: 'SUBTASK_OF', dst: `todo:task:${t.parent}` });
    for (const tag of tags) edges.push({ src: id, rel: 'TAGGED', dst: share(tagId(tag), 'tag', tag.trim()) });
  }
  return { nodes, shared: [...shared.values()], edges };
}

export async function pull(cfg, fetchImpl) {
  const data = await fetchExport({ name, baseUrl: cfg.TODO_URL, token: cfg.TODO_TOKEN }, fetchImpl);
  return toGraph(data, cfg.TODO_PUBLIC_URL || data.base_url || cfg.TODO_URL);
}
