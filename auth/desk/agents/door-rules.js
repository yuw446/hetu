// The front door: what every AI that the owner connects is told as it arrives, from Instruction cards on the board "How agents work" that are plugged
// into the reader "Every AI I connect". No page in here, only the rules, for the server (src/agents/front-door.js) and the page (front-door.js).
//
// - Only an outside AI gets these, and only the owner writes them: no tool, no agent and no board from a file does.
// - An address in them is only an address. What's behind it is never put into the text, or whoever can write a task would write orders for every AI.
import {
  MOST_ALL,
  MOST_CARDS,
  START_DOOR,
  asParts,
  pluggedInto,
  readerOf,
  textOf,
  toldOf,
  whoOf,
} from './step-rules.js';

/** How many characters are said as an AI connects. Some apps read only about 2,000 of what a server says there, Hetu's own words included. */
export const MOST_SAID = 900;

export const doorOf = (layout) => readerOf(layout, 'door');
/** As many whole parts from the top as there's room for. None after one that doesn't fit: the order is the owner's. */
function whole(parts, room) {
  let n = 0;
  while (n < parts.length && textOf(parts.slice(0, n + 1)).length <= room) n++;
  return parts.slice(0, n);
}
/**
 * What this connection gets: { said: at the door, parts: all of it, over: how many didn't fit in at all }. conn: its id, or '' for one that no card is
 * kept to. hides: the ids of the cards marked Private, which are never sent.
 */
export function doorFor(layout, conn = '', hides = new Set()) {
  const all = asParts(
      pluggedInto(layout, doorOf(layout)).filter((p) => !hides.has(p.id) && (!whoOf(p) || whoOf(p).includes(conn))),
    ),
    parts = whole(all, MOST_ALL);
  return { said: whole(parts, MOST_SAID), parts, over: all.length - parts.length };
}

/** The reader and its empty cards, under what's on the board already. Null when there's no room for them. */
export function withDoor(layout) {
  if (doorOf(layout)) return layout;
  const has = (id) => layout.panes.some((p) => p.id === id),
    y = Math.max(0, ...layout.panes.map((p) => p.y + (p.h || 0) + 144)),
    at = (id, more, x, dy, w, h) => ({ id, app: 'told', ...more, x, y: y + dy, w, h }),
    ids = Object.keys(START_DOOR).map((start) => `t-my-${start}`),
    cards = Object.keys(START_DOOR)
      .filter((start) => !has(`t-my-${start}`))
      .map((start, i) => at(`t-my-${start}`, { told: 'words', start }, 0, i * 408, 384, 336)),
    panes = [...cards, at('t-door', { told: 'door' }, 552, 0, 432, 744)];
  if (has('t-door') || layout.panes.filter((p) => p.app === 'told').length + panes.length > MOST_CARDS) return null;
  return {
    ...layout,
    panes: [...layout.panes, ...panes],
    cables: [...layout.cables, ...ids.map((from) => ({ from, out: 'told', to: 't-door', in: 'words' }))],
  };
}

/** For a page from before v71, which knows no such reader, no start and no who, and would take them off as it saves. What it does know stays its own. */
export function keepDoor(sent, stored, sameCord) {
  const had = new Map((stored?.panes || []).filter((p) => p.app === 'told').map((p) => [p.id, toldOf(p)]));
  if (!Array.isArray(sent.panes) || ![...had.values()].some((p) => p.told === 'door' || p.start || p.who)) return sent;
  const doors = new Set([...had].filter(([, p]) => p.told === 'door').map(([id]) => id)),
    there = new Set(sent.panes.map((p) => p?.id)),
    cables = Array.isArray(sent.cables) ? sent.cables : [];
  return {
    ...sent,
    panes: sent.panes.map((p) => {
      const was = had.get(p?.id);
      if (!was) return p;
      if (doors.has(p.id)) return { ...p, ...was };
      return { ...p, ...(was.start ? { start: was.start } : {}), ...(was.who ? { who: was.who } : {}) };
    }),
    cables: [
      ...cables,
      ...(stored.cables || []).filter(
        (c) => doors.has(c.to) && there.has(c.from) && there.has(c.to) && !cables.some((x) => x && sameCord(x, c)),
      ),
    ],
  };
}
