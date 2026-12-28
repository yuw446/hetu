// The same file as shared/model.js in its own repository, the to-do app: change it there first, then copy it here. Below this line nothing differs but where it finds the other file.
// What a list and a task look like, and how to keep them well-formed. Shared by the page and the server.
import { isDate, isTime, cleanRule, nextDue } from './todo-when.js';

const str = (v, n) => String(v ?? '').slice(0, n);
export const newId = () => {
  const b = new Uint8Array(12);
  globalThis.crypto.getRandomValues(b);
  return [...b].map((x) => x.toString(16).padStart(2, '0')).join('');
};
const idOk = (v) => typeof v === 'string' && /^[A-Za-z0-9_-]{1,64}$/.test(v);
const num = (v, d) => (Number.isFinite(Number(v)) ? Number(v) : d);

export function cleanTags(tags) {
  const out = [];
  for (const t of Array.isArray(tags) ? tags : []) {
    const s = String(t ?? '')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 60);
    if (s && !out.some((x) => x.toLowerCase() === s.toLowerCase())) out.push(s);
    if (out.length >= 30) break;
  }
  return out;
}

export function cleanDue(d) {
  if (!d || !isDate(d.date)) return null;
  return { date: d.date, time: isTime(d.time) ? d.time : null };
}

/** A task, kept to known fields and sizes. Unknown or broken fields drop out rather than fail. */
export function cleanTask(t) {
  const due = cleanDue(t.due);
  const out = {
    id: str(t.id, 64),
    kind: 'task',
    title: str(t.title, 500)
      .replace(/[\r\n]+/g, ' ')
      .trim(),
    notes: str(t.notes, 20000),
    list: idOk(t.list) ? t.list : '',
    section: idOk(t.section) ? t.section : '',
    parent: idOk(t.parent) && t.parent !== t.id ? t.parent : '',
    due,
    repeat: due ? cleanRule(t.repeat) : null,
    priority: [1, 2, 3, 4].includes(Number(t.priority)) ? Number(t.priority) : 4,
    tags: cleanTags(t.tags),
    // Minutes before the due time to remind (0 = at the time); null = no reminder. Only tasks with a time remind.
    remind:
      due && due.time && t.remind !== null && t.remind !== undefined && Number.isFinite(Number(t.remind))
        ? Math.max(0, Math.min(10080, Math.floor(Number(t.remind))))
        : null,
    done: !!t.done,
    doneAt: t.done ? num(t.doneAt, 0) || null : null,
    history: (Array.isArray(t.history) ? t.history : [])
      .slice(-20)
      .map((h) => ({ at: num(h?.at, 0), due: isDate(h?.due) ? h.due : null, by: str(h?.by, 40) || undefined })),
    order: num(t.order, 0),
    created: num(t.created, 0),
    updated: num(t.updated, 0),
    by: str(t.by, 40) || undefined,
  };
  if (t.deleted) out.deleted = true;
  return out;
}

export function cleanList(l) {
  const sections = (Array.isArray(l.sections) ? l.sections : [])
    .filter((s) => s && idOk(s.id))
    .slice(0, 100)
    .map((s) => ({ id: s.id, name: str(s.name, 120).trim() || 'Section', order: num(s.order, 0) }));
  const out = {
    id: str(l.id, 64),
    kind: 'list',
    name:
      str(l.name, 120)
        .replace(/[\r\n]+/g, ' ')
        .trim() || 'Untitled list',
    color: /^[a-z]{2,12}$/.test(l.color || '') ? l.color : '',
    sections,
    order: num(l.order, 0),
    created: num(l.created, 0),
    updated: num(l.updated, 0),
  };
  if (l.archived) out.archived = true;
  if (l.deleted) out.deleted = true;
  return out;
}

export const clean = (doc) => (doc?.kind === 'list' ? cleanList(doc) : cleanTask(doc));

/**
 * Ticks a task off. A repeating task moves to its next date instead and keeps a line of history; any other task
 * is marked done. `now` is ms, `today` is 'YYYY-MM-DD' in Fran's zone. Returns the changed task.
 */
export function complete(task, { now, today, by }) {
  if (task.repeat && task.due) {
    // Monthly and yearly repeats keep their day of the month (Jan 31 goes Feb 28, then Mar 31, not Mar 28).
    const rule =
      (task.repeat.unit === 'month' || task.repeat.unit === 'year') && !task.repeat.day
        ? { ...task.repeat, day: Number(task.due.date.slice(8)) }
        : task.repeat;
    task = { ...task, repeat: rule };
    const next = nextDue(task.due, rule, today);
    if (next) {
      const history = [...(task.history || []), { at: now, due: task.due.date, by }].slice(-20);
      return { ...task, due: next, history, done: false, doneAt: null, updated: now };
    }
  }
  return { ...task, done: true, doneAt: now, updated: now };
}

export const reopen = (task, now) => ({ ...task, done: false, doneAt: null, updated: now });

/**
 * A task moved to another day, as the right-click menu does. Its time stays, and a repeat carries on from the new
 * date. `date` null takes the date off, and the repeat and reminder with it, as the editor does.
 */
export function reschedule(task, date) {
  if (!date) return { ...task, due: null, repeat: null, remind: null };
  return { ...task, due: { date, time: task.due?.time || null } };
}

/** A new task with the same words, list, date and settings as `task`: not done, no history, just after it. */
export function duplicate(task, { id, now }) {
  const { by, ...rest } = task;
  return {
    ...rest,
    id,
    done: false,
    doneAt: null,
    history: [],
    created: now,
    updated: 0,
    order: (Number(task.order) || now) + 0.5,
  };
}
