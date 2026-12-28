// What was changed in the copy of a board on a computer, joined with what was changed here meanwhile (back.js keeps and applies it).
//
// Three of each: as the computer took it in (was), as it left it (now), and as it is here (here). Only what differs between the first two was changed there.
// Nothing is lost without a word: where both sides changed the very same thing, what's here stays, and the other goes beside it or into the list.
import { migrate } from '../../desk/boards/layout.js';
import { merge } from '../../desk/boards/merge.js';
import { EMPTY, alike, plainLayout } from './content.js';
import { LOOKS, copiedOn, sense } from './locks.js';

/** What a new card has that needs no telling. */
const PLAIN = new Set(['id', 'app', 'made', 'ports', 'title', 'name', 'controls', 'api', 'fits']);
const TEXTS = ['ask', 'patch', 'state'];
const without = (l, ids) => ({
  ...l,
  panes: l.panes.filter((p) => !ids.has(p.id)),
  cables: l.cables.filter((c) => ![c.from, c.to].some((x) => ids.has(x.split('.')[0]))),
  deck: l.deck.filter((id) => !ids.has(id)),
});
const cord = (c) => `${c.from} ${c.out} ${c.to} ${c.in}`;
/** A card, by what names it in a list. */
const named = ({ id, app, title, name, made, icon, colour }) => ({
  id,
  app,
  ...(title ? { title } : {}),
  ...(name ? { name } : {}),
  ...(made ? { made } : {}),
  ...(icon ? { icon } : {}),
  ...(colour ? { colour } : {}),
});

/** The changes to a table: { changes (for records.change), notes }. here: the table as it is, or null when there's none. */
export function tableChanges(was, now, here, card) {
  const w = was || { columns: here?.columns || [], newest: false, rows: {} },
    n = now || w,
    changes = [],
    notes = [],
    drops = [],
    has = (list, id) => list.find((c) => c.id === id),
    hc = here?.columns || [];
  if (!was && now && !here) {
    // A new table starts with the usual columns: those it doesn't have go last, once its own are there.
    for (const { id, name, kind } of n.columns) changes.push({ column: { id, name, kind } });
  } else
    for (const c of n.columns) {
      const b = has(w.columns, c.id),
        h = has(hc, c.id);
      if (!b || !h) {
        if (!b || Object.entries(n.rows).some(([id, r]) => r[c.id] !== w.rows[id]?.[c.id])) changes.push({ column: c });
      } else if (c.name !== b.name) {
        if (h.name === b.name) changes.push({ column: { id: c.id, name: c.name } });
        else if (h.name !== c.name) notes.push({ kind: 'both', card, key: 'column', here: h.name, there: c.name });
      }
    }
  const first = n.columns[0]?.id,
    label = (row) => String(row?.[first] ?? '');
  for (const [id, row] of Object.entries(n.rows)) {
    const b = w.rows[id],
      h = here?.rows[id];
    if (!b) {
      if (!h) changes.push({ put: id, vals: row, fresh: true });
      continue;
    }
    const vals = Object.fromEntries(Object.entries(row).filter(([c, v]) => v !== b[c]));
    if (!Object.keys(vals).length) continue;
    if (!h) {
      // Deleted here, changed there: it's back. When it's gone for good, it's made anew.
      changes.push({ back: id }, { put: id, vals }, { put: id, vals: row, fresh: true });
      notes.push({ kind: 'row-back', card, row: label(row) });
      continue;
    }
    for (const [c, v] of Object.entries(vals))
      if (h[c] !== b[c]) {
        delete vals[c];
        if (h[c] !== v)
          notes.push({
            kind: 'both',
            card,
            key: 'cell',
            row: label(h),
            column: has(n.columns, c)?.name || '',
            here: h[c] ?? '',
            there: v,
          });
      }
    if (Object.keys(vals).length)
      changes.push({
        put: id,
        vals,
        was: Object.fromEntries(Object.keys(vals).flatMap((c) => (c in h ? [[c, h[c]]] : []))),
      });
  }
  for (const [id, b] of Object.entries(w.rows)) {
    const h = here?.rows[id];
    if (n.rows[id] || !h) continue;
    if (alike(h, b)) drops.push({ drop: id });
    else notes.push({ kind: 'row-stays', card, row: label(h) });
  }
  for (const c of w.columns)
    if (!has(n.columns, c.id) && has(hc, c.id)) {
      if (Object.entries(here.rows).every(([id, r]) => !r[c.id] || (w.rows[id] && w.rows[id][c.id] === r[c.id])))
        drops.push({ column: { id: c.id, gone: true } });
      else notes.push({ kind: 'column-stays', card, column: c.name });
    }
  if (n.newest !== w.newest && n.newest !== !!here?.newest) drops.push({ newest: n.newest });
  return { changes: [...changes, ...drops], notes };
}

/**
 * One board. was, now, here: { name, layout }. cards: what else changed there, { card: { was, now, code } }, code being the version of its custom card's code.
 * of(card): what the card has here (content.js). codeOf(card): that version here. known(made): the title, ports and api of an artifact that is here, or null.
 * elsewhere: cards on this person's other boards. hidden: cards of which only the prompt was in the copy. rooms: those that keep things in a room of their own, which wasn't either.
 *
 * Answers { name, layout, puts: [{ card, ask?, patch?, state? }], tables: [{ card, changes }], beside: [{ card, pane, ask?, patch?, state? }], notes, what }.
 * notes: what the person has to know. what: the changes themselves, in short.
 */
export function joinBack({
  was,
  now,
  here,
  cards,
  of,
  codeOf,
  known,
  hidden = new Set(),
  rooms = new Set(),
  elsewhere = new Set(),
}) {
  const notes = [],
    what = [],
    H = migrate(here.layout),
    plain = plainLayout(H),
    M = plainLayout(now.layout);
  let B = plainLayout(was.layout),
    T = M;
  const at = (l) => new Map(l.panes.map((p) => [p.id, p])),
    [b, m, h] = [B, M, H].map(at),
    note = (kind, p, more = {}) => notes.push({ kind, card: named(p), ...more });
  const content = (id) => cards[id] || null;
  /** The words that a card there works by, to show. */
  const words = (id) => {
    const { ask, patch } = content(id)?.now || EMPTY;
    return { ...(ask ? { ask } : {}), ...(patch ? { patch } : {}) };
  };

  // Custom cards' code never comes along, so one that isn't here can't be shown. And a card that is on another board by now stays there.
  const strange = new Set();
  for (const p of M.panes) {
    if (h.has(p.id)) continue;
    const why = elsewhere.has(p.id) ? 'left-moved' : p.app === 'made' && !(p.made && known(p.made)) ? 'left-code' : '';
    if (!why) continue;
    strange.add(p.id);
    if (!b.has(p.id) || sense(p) !== sense(b.get(p.id)) || content(p.id)) note(why, p);
  }
  T = without(T, strange);

  // Closed on one side: that counts, unless the other side changed the card.
  const free = new Set();
  for (const [id, p] of b) {
    if (m.has(id) === h.has(id) || strange.has(id)) continue;
    if (!m.has(id)) {
      const c = content(id),
        same =
          sense(plain.panes.find((x) => x.id === id)) === sense(p) &&
          (!c || (hidden.has(id) ? of(id).ask === c.was.ask : alike(of(id), c.was)));
      if (same) what.push({ kind: 'closed', card: named(p) });
      else {
        free.add(id);
        note('stays', h.get(id));
      }
    } else if (sense(m.get(id)) !== sense(p) || content(id)) {
      free.add(id);
      note('back', m.get(id), words(id));
    }
  }
  B = without(B, free);
  const joined = merge(B, plain, T),
    there = at(joined);

  joined.panes = joined.panes.map((p) => {
    const mine = h.get(p.id),
      own = p.made && known(p.made);
    // Whether a trigger is on, and whether a card waits for Start, is each side's own.
    const { wait, ...rest } = p;
    return {
      ...rest,
      ...(mine?.on ? { on: true } : {}),
      ...((mine ? mine.wait : wait) ? { wait: true } : {}),
      ...(own ? own : {}),
    };
  });

  for (const [id, p] of m) {
    if (!there.has(id)) continue;
    const old = b.get(id),
      its = plain.panes.find((x) => x.id === id);
    if (!old && !its) {
      const sets = Object.entries(p).filter(([k]) => !LOOKS.has(k) && !copiedOn(p.app, k) && !PLAIN.has(k));
      what.push({ kind: 'added', card: named(p), ...words(id), ...(sets.length ? { sets } : {}) });
      continue;
    }
    if (!old || !its) continue;
    const keys = [...new Set([...Object.keys(p), ...Object.keys(old)])].filter((k) => !alike(p[k], old[k])),
      own = keys.filter((k) => !LOOKS.has(k) && !copiedOn(p.app, k) && k !== 'controls');
    for (const k of own)
      if (!alike(its[k], old[k]) && !alike(its[k], p[k]))
        notes.push({ kind: 'both', card: named(its), key: k, here: its[k] ?? null, there: p[k] ?? null });
      else if (!alike(its[k], p[k])) what.push({ kind: 'set', card: named(p), key: k, now: p[k] ?? null });
    if (keys.some((k) => LOOKS.has(k))) what.push({ kind: 'moved', card: named(p) });
  }
  const cords = (l) => new Set(l.cables.map(cord)),
    [cb, cm, cj, ch] = [B, T, joined, plain].map(cords),
    ends = (l) => (c) => {
      const [from, to] = [c.from, c.to].map((x) => {
        const id = x.split('.')[0];
        return named(l.panes.find((p) => p.id === id));
      });
      return { from, out: c.out, to, in: c.in };
    },
    plugged = joined.cables.filter((c) => !ch.has(cord(c))).map(ends(joined)),
    pulled = plain.cables.filter((c) => !cj.has(cord(c)) && cb.has(cord(c)) && !cm.has(cord(c))).map(ends(plain));
  if (plugged.length || pulled.length) what.push({ kind: 'cords', plugged, pulled });

  const puts = [],
    tables = [],
    beside = [];
  for (const [id, c] of Object.entries(cards)) {
    const p = m.get(id);
    if (!p || !there.has(id)) continue;
    const w = c.was || EMPTY,
      n = c.now || EMPTY,
      x = of(id),
      put = {},
      other = {};
    for (const k of TEXTS) {
      // A card that comes back, or is new, is as it was there: nothing here shows what it had.
      if (n[k] === x[k] || (n[k] === w[k] && h.has(id))) continue;
      if (hidden.has(id) && k !== 'ask') continue;
      if (k === 'state' && rooms.has(id)) {
        note('left-room', p);
        continue;
      }
      const recoded = k === 'state' && h.has(id) && c.code !== codeOf(id);
      if (!h.has(id) || (x[k] === w[k] && !recoded)) put[k] = n[k];
      else other[k] = n[k];
    }
    if (Object.keys(put).length) {
      puts.push({ card: id, ...put });
      if (b.has(id) && h.has(id))
        for (const k of Object.keys(put))
          what.push({ kind: k, card: named(p), ...(k === 'state' ? {} : { was: x[k], now: put[k] }) });
    }
    if (Object.keys(other).length) {
      beside.push({ card: id, pane: p, ...other });
      const { state, ...shown } = other;
      note('beside', p, { keys: Object.keys(other), ...shown });
    }
    if (!hidden.has(id) && !alike(w.table, n.table) && n.table) {
      const t = tableChanges(w.table, n.table, x.table, named(p));
      notes.push(...t.notes);
      if (t.changes.length) {
        tables.push({ card: id, changes: t.changes });
        if (b.has(id) && h.has(id)) what.push({ kind: 'rows', card: named(p), n: t.changes.length });
      }
    }
  }

  let { name } = here;
  if (now.name !== was.name && now.name !== here.name) {
    if (here.name === was.name) {
      name = now.name;
      what.push({ kind: 'renamed', now: name });
    } else notes.push({ kind: 'both', key: 'board', here: here.name, there: now.name });
  }
  return { name, layout: { ...joined, camera: H.camera }, puts, tables, beside, notes, what };
}
