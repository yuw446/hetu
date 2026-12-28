// What a routine may suggest for the boards' tabs, and what becomes of it (routines.js): names, icons and colours of boards, and which group each is in.
//
// - An agent's list is made into rows here, one for each board or group, with what it was and what it would be. Only these rows are kept and shown.
// - Each row counts by itself. Before one is applied, what it changes has to be as it was when it was suggested (stays).
// - A name others see, on a board that's shown to friends or behind a website, is marked, and the desk doesn't tick it by itself.
// - No groups or order decide who may do what: they're only how the bar is laid out (test/agents/routine-tabs.test.js holds that).
import crypto from 'node:crypto';
import { isColour, isIcon, ownName } from '../../desk/cards/dress.js';
import { SYSTEM } from '../../desk/cards/system-rules.js';
import { canHold, groupOf, inGroups, orderAfter, regroup } from '../../desk/boards/tab-tree.js';
import { keptTabs } from '../boards/tabs-kept.js';
import { nameFor, unread } from '../boards/unread.js';

export const MOST = 200; // rows in a list
/** Why a list can't be taken, in words for the AI. */
export class No extends Error {}
const LOOKS = ['name', 'icon', 'colour'];
const clean = (x) => ownName(x); // names are other programs' words too: no hidden or turning characters

/** The tabs as they are: { boards: [{ id, name, icon, colour, said: its name for an AI, fixed: why its name and look stay, shown: others see its name }], groups, order, top }. seenBy(email): the ids of boards others see. */
export function tabsNow({ desk, may, seenBy }, email) {
  const closed = unread(desk, email).cards,
    { tabs, locked = [] } = desk.settings(email),
    seen = seenBy(email);
  const boards = desk
    .list(email)
    .filter((b) => !b.layout.inside)
    .map((b) => {
      const said = nameFor(b, closed);
      return {
        id: b.id,
        name: b.name,
        icon: b.layout.icon || '',
        colour: b.layout.colour || '',
        said,
        ours: b.id === SYSTEM,
        shown: seen.has(b.id),
        fixed:
          desk.isLocked(email, b.id) || said !== b.name || may(email, b.id) === 'no'
            ? 'closed to AIs'
            : locked.includes(b.id)
              ? 'locked'
              : '',
      };
    });
  return { boards, groups: tabs?.groups || [], order: tabs?.order || null, top: tabs?.top ?? false };
}

/** The same in words for the AI, as data. */
export const told = (now) => ({
  boards: now.boards
    .filter((b) => !b.ours)
    .map((b) => ({
      board: b.id,
      name: clean(b.said),
      icon: b.icon || 'default',
      colour: b.colour || 'default',
      group: groupOf(now.groups, b.id)?.id || '',
      ...(b.fixed ? { only_its_group_can_change: b.fixed } : {}),
    })),
  groups: now.groups.map((g) => ({
    group: g.id,
    name: clean(g.name),
    colour: g.colour || 'default',
    in: groupOf(now.groups, g.id)?.id || '',
  })),
});

/** Give each row's changes to the groups. Answers the groups after, with those that are new and used. */
function regrouped(now, set, rows) {
  let groups = now.groups;
  const add = (id) => {
    const g = set.groups.find((x) => x.id === id);
    if (!g || groups.some((x) => x.id === id)) return;
    if (g.in) add(g.in);
    groups = [...groups, { id: g.id, name: g.name, boards: [], ...(g.colour ? { colour: g.colour } : {}) }];
    if (g.in && groups.some((x) => x.id === g.in))
      groups = groups.map((x) => (x.id === g.in ? { ...x, boards: [...x.boards, g.id] } : x));
  };
  const left = [];
  for (const r of rows) {
    if (r.is === 'group' && LOOKS.some((k) => k in r.to))
      groups = groups.map((g) =>
        g.id === r.id
          ? {
              ...g,
              ...('name' in r.to ? { name: r.to.name } : {}),
              ...('colour' in r.to ? { colour: r.to.colour || undefined } : {}),
            }
          : g,
      );
    if (!('in' in r.to)) continue;
    const before = groups;
    add(r.to.in);
    if (r.to.in && (!groups.some((g) => g.id === r.to.in) || !canHold(groups, r.to.in, [r.id]))) {
      groups = before;
      left.push(r);
    } else groups = moved(groups, r.id, r.to.in);
  }
  return { groups: regroup(groups, [], ''), left };
}
/** One board or group moved, while groups that are empty on the way stay until the end. */
const moved = (groups, id, to) =>
  groups.map((g) => ({ ...g, boards: [...g.boards.filter((x) => x !== id), ...(g.id === to ? [id] : [])] }));

const tabsWith = (now, groups) => ({
  top: now.top,
  groups,
  order: orderAfter(inGroups(now.boards, now.groups, now.order), groups),
});

/** The name of a row's board or group as an AI hears it: a closed board's own name isn't in it. */
const heard = (now, r) => {
  const x = (r.is === 'board' ? now.boards : now.groups).find((x) => x.id === r.id);
  return clean(x?.said ?? x?.name ?? '');
};
/** An agent's list as rows: { groups: the new ones, rows, gone: names of groups nothing would be left in }. Throws No with all that's wrong. */
export function listed(now, changes, newId = () => `g-${crypto.randomBytes(6).toString('hex')}`) {
  if (!Array.isArray(changes) || !changes.length)
    throw new No('changes is a list, with one entry for each board or group.');
  if (changes.length > MOST) throw new No(`A list has ${MOST} changes at most.`);
  const wrong = [],
    fresh = new Map(), // the name the agent gives a new group → it
    rows = [],
    had = new Set();
  const nameOf = (v, what) => {
      const n = typeof v === 'string' ? clean(v) : '';
      if (!n || n.endsWith('…')) wrong.push(`${what}: a name has 1 to 60 characters.`);
      return n;
    },
    look = (c, what, icon) => {
      const to = {};
      if (c.name !== undefined) to.name = nameOf(c.name, what);
      if (c.icon !== undefined) {
        if (!icon) wrong.push(`${what}: groups have no icon.`);
        else if (c.icon !== 'default' && !isIcon(c.icon)) wrong.push(`${what}: there’s no icon “${clean(c.icon)}”.`);
        else to.icon = c.icon === 'default' ? '' : c.icon;
      }
      if (c.colour !== undefined) {
        if (c.colour !== 'default' && !isColour(c.colour))
          wrong.push(`${what}: there’s no colour “${clean(c.colour)}”.`);
        else to.colour = c.colour === 'default' ? '' : c.colour;
      }
      return to;
    };
  const all = changes.filter((c) => c && typeof c === 'object' && !Array.isArray(c));
  if (all.length < changes.length) wrong.push('Each change is an object.');
  for (const c of all.filter((c) => c.new_group !== undefined)) {
    const name = nameOf(c.new_group, 'new_group');
    if (fresh.has(name) || now.groups.some((g) => g.name === name)) wrong.push(`There’s a group “${name}” already.`);
    fresh.set(name, { id: newId(), name, colour: look({ colour: c.colour }, name, false).colour || '', in: c.into });
  }
  const placeOf = (into, what) => {
    if (into === '') return '';
    const g = now.groups.find((x) => x.id === into) || fresh.get(typeof into === 'string' ? clean(into) : '');
    if (!g)
      wrong.push(
        `${what}: there’s no group “${clean(into)}”. Give a group’s id, the name of a new_group, or "" for none.`,
      );
    return g?.id ?? '';
  };
  for (const g of fresh.values()) g.in = g.in === undefined ? '' : placeOf(g.in, g.name);
  for (const g of fresh.values()) {
    const over = new Set([g.id]);
    for (let up = g; (up = [...fresh.values()].find((x) => x.id === up.in)); over.add(up.id))
      if (over.has(up.id)) {
        wrong.push(`${g.name}: a new group can’t be in itself, nor in one that’s in it.`);
        break;
      }
  }
  for (const c of all.filter((c) => c.new_group === undefined)) {
    const is = c.board !== undefined ? 'board' : 'group',
      id = c[is],
      x = (is === 'board' ? now.boards : now.groups).find((x) => x.id === id && !x.ours);
    if (!x) {
      wrong.push(`There’s no ${is} “${clean(id)}”.`);
      continue;
    }
    const what = clean(x.said ?? x.name);
    if (had.has(id)) wrong.push(`${what} is in the list twice. Put its changes in one.`);
    had.add(id);
    const to = look(c, what, is === 'board'),
      was = {
        in: groupOf(now.groups, id)?.id || '',
        name: x.name,
        colour: x.colour || '',
        ...(is === 'board' ? { icon: x.icon } : {}),
      };
    if (c.into !== undefined) to.in = placeOf(c.into, what);
    for (const k of Object.keys(to)) if (to[k] === was[k]) delete to[k];
    if (x.fixed && LOOKS.some((k) => k in to)) wrong.push(`${what} is ${x.fixed}, so only its group can change.`);
    if (Object.keys(to).length)
      rows.push({
        is,
        id,
        was: Object.fromEntries(['name', 'icon', 'colour', 'in'].filter((k) => k in was).map((k) => [k, was[k]])),
        to,
        ...(is === 'board' && x.shown && 'name' in to ? { shown: true } : {}),
      });
  }
  if (wrong.length) throw new No(wrong.slice(0, 20).join('\n'));
  if (!rows.length)
    throw new No('Nothing in that list changes anything. If the tabs are fine, suggest nothing and say so.');
  const set = { groups: [...fresh.values()], rows },
    { groups, left } = regrouped(now, set, rows);
  if (left.length)
    throw new No(
      `${left.map((r) => heard(now, r)).join(', ')} can’t go there: groups are three deep at most, and none is in itself.`,
    );
  if (!keptTabs(tabsWith(now, groups))) throw new No('That would be too many groups.');
  set.groups = set.groups.filter((g) => groups.some((x) => x.id === g.id)); // one that nothing goes into isn't made
  set.gone = now.groups.filter((g) => !groups.some((x) => x.id === g.id)).map((g) => clean(g.name));
  return set;
}

export const stampOf = (set) => crypto.createHash('sha256').update(JSON.stringify(set)).digest('base64url');

/** Whether what a row changes is still as it was then. */
function stays(now, r) {
  const x = (r.is === 'board' ? now.boards : now.groups).find((x) => x.id === r.id);
  if (!x || x.ours) return false;
  if (r.is === 'board' && LOOKS.some((k) => k in r.to) && (x.fixed || (x.shown && 'name' in r.to && !r.shown)))
    return false;
  return Object.keys(r.to).every((k) => (k === 'in' ? groupOf(now.groups, r.id)?.id || '' : x[k] || '') === r.was[k]);
}

/** Give a board this name and look, as an agent's change. Answers whether it went. */
function dress(desk, email, id, to) {
  const b = desk.list(email).find((x) => x.id === id);
  if (!b) return false;
  const layout = structuredClone(b.layout);
  for (const k of ['icon', 'colour'])
    if (k in to) {
      if (to[k]) layout[k] = to[k];
      else delete layout[k];
    }
  return desk.put(email, id, { ...b, layout, ...('name' in to ? { name: to.name } : {}) }, 'claude').status === 200;
}
const sameTabs = (a, b) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

/** Do the rows of a set with these ids. Answers { done: how many, missed: the names of those that changed since, did: what Undo needs }. */
export function applied(kit, email, set, ids) {
  const { desk } = kit,
    now = tabsNow(kit, email),
    picked = set.rows.filter((r) => ids.includes(r.id)),
    fine = picked.filter((r) => stays(now, r)),
    { groups, left } = regrouped(now, set, fine),
    missed = [...picked.filter((r) => !fine.includes(r)), ...left],
    did = { boards: [] };
  for (const r of fine.filter((r) => r.is === 'board' && LOOKS.some((k) => k in r.to))) {
    const to = Object.fromEntries(LOOKS.filter((k) => k in r.to).map((k) => [k, r.to[k]]));
    if (dress(desk, email, r.id, to))
      did.boards.push({ id: r.id, to, was: Object.fromEntries(Object.keys(to).map((k) => [k, r.was[k]])) });
    else if (!missed.includes(r)) missed.push(r);
  }
  if (!sameTabs(groups, now.groups)) {
    const was = desk.settings(email).tabs ?? null;
    if (desk.setTabs(email, tabsWith(now, groups))) did.tabs = { was, to: desk.settings(email).tabs };
    else missed.push(...fine.filter((r) => 'in' in r.to && !missed.includes(r)));
  }
  return { done: picked.length - missed.length, missed: missed.map((r) => clean(r.was.name)), did };
}

/** Put back what still stands as it was applied. Answers the names of what was changed since, and so stays. */
export function undone(kit, email, did) {
  const { desk } = kit,
    now = tabsNow(kit, email),
    stay = [];
  for (const { id, to, was } of did.boards) {
    const b = now.boards.find((x) => x.id === id);
    if (!b) continue; // it's closed, so there's nothing to put back
    if (b.fixed || Object.keys(to).some((k) => b[k] !== to[k]) || !dress(desk, email, id, was))
      stay.push(clean(b.said));
  }
  if (did.tabs) {
    const { was, to } = did.tabs;
    if (!sameTabs(desk.settings(email).tabs, to) || !desk.setTabs(email, was ?? { top: to.top, groups: [] }))
      stay.push('The groups');
  }
  return stay;
}

/** A set as the desk shows it: the words cleaned, and the groups by name. */
export function shownSet(now, set) {
  const groups = [...now.groups, ...set.groups],
    named = (id) => {
      const g = groups.find((x) => x.id === id);
      return g ? { id, name: clean(g.name), ...(g.colour ? { colour: g.colour } : {}) } : null;
    };
  return {
    rows: set.rows.map((r) => ({
      is: r.is,
      id: r.id,
      name: clean(r.to.name ?? r.was.name),
      icon: r.to.icon ?? r.was.icon ?? '',
      colour: r.to.colour ?? r.was.colour ?? '',
      ...('name' in r.to ? { called: clean(r.was.name) } : {}),
      ...('icon' in r.to ? { icon_was: r.was.icon } : {}),
      ...('colour' in r.to ? { colour_was: r.was.colour } : {}),
      ...('in' in r.to
        ? { into: named(r.to.in), from: r.was.in ? named(r.was.in)?.name || 'a group that’s gone' : '' }
        : {}),
      ...(r.shown ? { shown: true } : {}),
    })),
    fresh: set.groups.map((g) => ({ ...named(g.id), in: g.in ? named(g.in)?.name || '' : '' })),
    gone: set.gone || [],
  };
}

/** The ids of the boards whose names others see: shown to friends now or staying shared with them, open to people on the board itself, or on a page that's online. */
export function seenByOthers({ desk, friends, boardPeople, site }, email) {
  const ids = new Set((boardPeople?.beyond(email) ?? []).map((x) => x.board)),
    show = friends?.state(email)?.board;
  if (show) ids.add(show);
  for (const b of desk.list(email)) if (friends?.seenBy?.(email, b.id)) ids.add(b.id);
  if (site)
    for (const b of desk.list(email))
      if (site.holding([`board:${b.id}`, ...b.layout.panes.map((p) => p.id)]).length) ids.add(b.id);
  return ids;
}
