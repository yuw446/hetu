// The Tasks cards' copy of the to-do app's tasks and lists (tasks.js), and its sync, which works like the to-do app's own (public/store.js in
// its own repository). The Garden cards' copy of the garden's thoughts is another (garden.js): the garden's sync works the same way.
// A change shows at once and is kept until it's sent. It says which version it was made from (base): when nothing else changed the
// task since, it's kept, and when something did, the later of the two is. No page is needed to read this file.
import { clean } from './todo-model.js';

/** One request holds at most 64 KB, and a few letters are left for what's around the tasks. */
const MOST = 60 * 1024,
  bytes = (s) => new TextEncoder().encode(s).length;

/** The next ones to send, as many as fit. One that's too big by itself goes alone, and is refused. */
export function batchOf(docs) {
  const out = [];
  let size = 0;
  for (const d of docs) {
    const n = bytes(JSON.stringify(d)) + 1;
    if (out.length && (size + n > MOST || out.length >= 200)) break;
    out.push(d);
    size += n;
  }
  return out;
}

/**
 * ask(docs, since): docs to save, or null to ask what changed since. It answers { status, docs, now, tz, base_url, error }, status 0 when nothing came.
 * tidy(doc): it with only the fields that app knows. app: what it's called.
 * keep: { load(), save(waiting) } holds what waits to be sent, { id: { doc, base } }, through a closed page. changed(): there's something new to show.
 */
export function makeStore({ ask, keep, changed, now = Date.now, tidy = clean, app = 'the to-do app' }) {
  const docs = new Map(),
    waiting = new Map(Object.entries(keep.load() || {})),
    S = { trouble: '', tz: 'UTC', url: '', name: '', ready: false };
  let since = 0,
    last = 0,
    running = null;
  for (const [id, w] of waiting) docs.set(id, w.doc);
  const save = (...sent) => {
    // another open page may have changes of its own waiting there
    const others = keep.load() || {};
    for (const id of sent) delete others[id];
    keep.save({ ...others, ...Object.fromEntries(waiting) });
  };
  const all = () => [...docs.values()].filter((d) => !d.deleted),
    get = (id) => {
      const d = docs.get(id);
      return d && !d.deleted ? d : null;
    };

  /** Change some tasks or lists, now. Answers them as they were (null for a new one) and as they are. */
  function put(changes) {
    const out = changes.map((change) => {
      const before = docs.get(change.id) || null;
      last = Math.max(now(), last + 1, (before?.updated || 0) + 1);
      const after = tidy({ ...before, ...change, updated: last });
      waiting.set(after.id, {
        doc: after,
        base: waiting.has(after.id) ? waiting.get(after.id).base : before?.updated || 0,
      });
      docs.set(after.id, after);
      return { before, after };
    });
    save();
    changed();
    return out;
  }

  async function turn() {
    for (;;) {
      const out = batchOf([...waiting.values()].map((w) => ({ ...w.doc, base: w.base })));
      if (!out.length) break;
      const r = await ask(out);
      if (r.status !== 200) {
        if (![400, 413].includes(r.status)) return r;
        // These can't be saved, however often they're sent. Alone, one is given up, so that it doesn't hold up the others.
        if (out.length > 1) {
          for (const d of out) if (!(await alone(d))) return { status: 0 };
          continue;
        }
        give(out[0]);
        continue;
      }
      if (!Array.isArray(r.docs)) return { status: 502 };
      took(out, r.docs);
    }
    const r = await ask(null, since);
    if (r.status !== 200) return r;
    if (!Array.isArray(r.docs)) return { status: 502 };
    for (const d of r.docs) if (!waiting.has(d.id)) docs.set(d.id, d);
    since = r.now || since;
    S.tz = r.tz || S.tz;
    S.url = r.base_url || S.url;
    S.name = r.name || S.name;
    S.ready = true;
    return r;
  }
  async function alone(d) {
    const r = await ask([d]);
    if (r.status === 200 && Array.isArray(r.docs)) took([d], r.docs);
    else if ([400, 413].includes(r.status)) give(d);
    else return false;
    return true;
  }
  function took(out, answer) {
    const by = new Map(answer.map((d) => [d.id, d]));
    for (const d of out) {
      const w = waiting.get(d.id),
        got = by.get(d.id);
      if (!got) {
        give(d);
        continue;
      } // refused by itself
      if (w?.doc.updated === d.updated) {
        waiting.delete(d.id);
        docs.set(d.id, got);
      } else if (w) w.base = got.updated; // changed again while it was on its way
    }
    save(...out.map((d) => d.id));
  }
  let lost = '';
  function give(d) {
    lost = `“${d.title || d.name}” couldn’t be saved from here. It may be too long. Change it in ${app}.`;
    waiting.delete(d.id);
    docs.delete(d.id);
    since = 0;
    save(d.id);
  }

  /** Send what waits and fetch what's new. Those who ask meanwhile share one answer, and what they changed goes right after. */
  function sync() {
    if (running) return running;
    running = (async () => {
      let r = null;
      const kept = lost;
      try {
        do r = await turn();
        while (r.status === 200 && waiting.size);
      } catch (e) {
        console.error(e);
      }
      S.trouble =
        r?.status === 200
          ? ''
          : r?.status === 401
            ? 'You’ve been signed out. Sign in again in another tab.'
            : r?.status
              ? r.error || `${app[0].toUpperCase()}${app.slice(1)} isn’t answering.`
              : 'Hetu can’t be reached.';
      if (lost && lost === kept) lost = '';
      running = null;
      changed();
      return !S.trouble;
    })();
    return running;
  }
  return { all, get, put, sync, waiting: () => waiting.size, state: () => ({ ...S, lost }) };
}
