// What a Tasks card (tasks.js) shows, without the page: which of the to-do app's tasks a view has and in what order, what a line of quick
// add makes, and what a change was, so that Undo takes back only that. The tasks are the to-do app's own (todo-model.js), and so is the
// order: it's the one in its public/app.js.
import { dateText, daysBetween, longDate, parseQuick, todayIn } from './todo-when.js';
import { newId } from './todo-model.js';

const byDue = (a, b) =>
  (a.due?.date || '9999').localeCompare(b.due?.date || '9999') ||
  (a.due?.time || '99').localeCompare(b.due?.time || '99') ||
  a.priority - b.priority ||
  a.order - b.order;
export const byOrder = (a, b) => a.priority - b.priority || (a.due ? 0 : 1) - (b.due ? 0 : 1) || byDue(a, b);

/** The lists in use, in their order. */
export const listsOf = (docs) =>
  docs
    .filter((d) => d.kind === 'list' && !d.deleted && !d.archived)
    .sort((a, b) => a.order - b.order || a.created - b.created);
/** Every task but those in an archived list. */
export function tasksOf(docs) {
  const away = new Set(docs.filter((d) => d.kind === 'list' && d.archived).map((d) => d.id));
  return docs.filter((d) => d.kind === 'task' && !d.deleted && !away.has(d.list));
}
export const under = (docs, task) => docs.filter((d) => d.kind === 'task' && !d.deleted && d.parent === task.id);

/** A view is 'today', 'upcoming', 'inbox' or 'list:' with a list's id. One that isn't there (its list was deleted) is Today. */
export const viewOf = (view, lists) =>
  ['today', 'upcoming', 'inbox'].includes(view) || lists.some((l) => `list:${l.id}` === view) ? view : 'today';
export const listIn = (view) => (view.startsWith('list:') ? view.slice(5) : '');

/** What a view shows, in groups: [{ name, tasks }]. In Today and Upcoming a subtask stands by itself, elsewhere it's under its task. */
export function groupsOf(docs, view, today, { done = false, tz = 'UTC' } = {}) {
  const all = tasksOf(docs),
    open = all.filter((t) => !t.done),
    out = [],
    add = (name, tasks) => {
      if (tasks.length) out.push({ name, tasks });
    };
  const past = (fits, most) => {
    if (done)
      add(
        'Done',
        all
          .filter((t) => t.done && fits(t))
          .sort((a, b) => b.doneAt - a.doneAt)
          .slice(0, most),
      );
  };
  if (view === 'today') {
    const late = open.filter((t) => t.due && t.due.date < today).sort(byDue);
    add('Overdue', late);
    add(late.length ? 'Today' : '', open.filter((t) => t.due?.date === today).sort(byDue));
    past((t) => t.doneAt && todayIn(tz, t.doneAt) === today, 50);
  } else if (view === 'upcoming') {
    const next = open.filter((t) => t.due && t.due.date >= today).sort(byDue),
      near = (t) => daysBetween(today, t.due.date) < 14;
    for (const day of new Set(next.filter(near).map((t) => t.due.date)))
      add(
        daysBetween(today, day) < 2 ? dateText(day, today) : longDate(day),
        next.filter((t) => t.due.date === day),
      );
    add(
      'Later',
      next.filter((t) => !near(t)),
    );
  } else {
    const id = listIn(view),
      mine = open.filter((t) => t.list === id && !t.parent).sort(byOrder),
      sections = [...(docs.find((d) => d.id === id)?.sections || [])].sort((a, b) => a.order - b.order);
    add(
      '',
      mine.filter((t) => !sections.some((s) => s.id === t.section)),
    );
    for (const s of sections)
      add(
        s.name,
        mine.filter((t) => t.section === s.id),
      );
    past((t) => t.list === id, 30);
  }
  return out;
}
/**
 * The tasks with those just ticked off still as they were, so that they keep their place for a moment. ticked: Map of a task's id to { was, is }, the
 * fields that ticking it changed. One that has changed since then is taken out of it.
 */
export function withTicked(docs, ticked) {
  if (!ticked.size) return docs;
  const by = new Map(docs.map((d) => [d.id, d]));
  for (const [id, { is }] of ticked) {
    const d = by.get(id);
    if (!d || Object.entries(is).some(([k, v]) => JSON.stringify(d[k] ?? null) !== JSON.stringify(v ?? null)))
      ticked.delete(id);
  }
  return docs.map((d) => (ticked.has(d.id) ? { ...d, ...ticked.get(d.id).was } : d));
}
/** How many a view counts, as the to-do app does. */
export function countOf(docs, view, today) {
  const open = tasksOf(docs).filter((t) => !t.done);
  if (view === 'today') return open.filter((t) => t.due && t.due.date <= today).length;
  if (view === 'upcoming') return open.filter((t) => t.due && t.due.date >= today).length;
  return view === 'inbox'
    ? open.filter((t) => !t.list && !t.parent).length
    : open.filter((t) => t.list === listIn(view)).length;
}

/** What a line typed into the card makes: the task, and its list when there's none by that name yet. null: it names no task. */
export function quickAdd(text, { docs, view, today, now = Date.now(), parent = null }) {
  // A subtask is in its task's list, so a # is only part of its words: it's put out of sight while they're read.
  const HASH = '\uE000',
    lists = docs.filter((d) => d.kind === 'list' && !d.deleted),
    q = parseQuick(parent ? text.replaceAll('#', HASH) : text, { lists: lists.map((l) => l.name), today });
  if (!q.title) return null;
  if (parent) q.title = q.title.replaceAll(HASH, '#');
  let list = parent ? parent.list : listIn(view),
    made = null;
  if (q.list && !parent) {
    const named = lists.filter((l) => l.name.toLowerCase() === q.list.toLowerCase()),
      there = named.find((l) => !l.archived) || named[0];
    list = there?.id;
    if (there?.archived) made = { ...there, archived: false }; // or the task would be nowhere to be seen
    if (!list) {
      made = { id: newId(), kind: 'list', name: q.list, sections: [], order: lists.length, created: now };
      list = made.id;
    }
  }
  const due = q.due || (view === 'today' && !parent ? { date: today, time: null } : null);
  return {
    made,
    task: {
      id: newId(),
      kind: 'task',
      title: q.title,
      notes: '',
      list,
      section: parent?.section || '',
      parent: parent?.id || '',
      due,
      repeat: q.repeat,
      priority: q.priority,
      tags: q.tags,
      remind: due?.time ? 0 : null,
      done: false,
      doneAt: null,
      history: [],
      created: now,
      order: now,
    },
  };
}

/** What takes a change back: { id, was }, with the fields that changed as they were. was: null for a new one. */
export function backOf(before, after) {
  if (!before) return { id: after.id, was: { deleted: true } };
  const was = {};
  for (const k of new Set([...Object.keys(before), ...Object.keys(after)]))
    if (!['updated', 'base'].includes(k) && JSON.stringify(before[k]) !== JSON.stringify(after[k])) was[k] = before[k];
  return { id: after.id, was };
}
