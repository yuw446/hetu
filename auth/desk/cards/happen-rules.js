// Hetu's own events and actions, as two cards: a Desk event goes off when something happens on the desk, and a Desk action does one of a few
// things with the view. No page in here, only the rules, for the server and the page (happen.js).
//
// Only what the person at this page does is an event: not what an agent, a tour, another device, undo or an action does. An action never says
// yes to anything, and never deletes, sends, starts or changes anything on a board. A Desk event goes into Desk actions only (refusal in patch.js),
// so when they do what stays on this page: no AI, note, Records or custom card can learn it.

/** What a Desk event can wait for. */
export const HAPPENS = {
  middle: { label: 'Double middle click', says: 'you click the middle button twice' },
  zoom: { label: 'Zooming past a mark', says: 'you zoom past the mark' },
  open: { label: 'Opening this board', says: 'you open this board' },
  make: { label: 'Making a card', says: 'you make a card' },
  close: { label: 'Closing a card', says: 'you close a card' },
  plug: { label: 'Plugging in a cord', says: 'you plug in a cord' },
  unplug: { label: 'Pulling out a cord', says: 'you pull out a cord' },
};
/** What a Desk action can do. moves: it moves the view. needs: what has to be chosen for it. */
export const DOES = {
  whole: { label: 'Show the whole board', says: 'the whole board shows', moves: true },
  full: { label: 'Zoom to 100%', says: 'the zoom goes to 100%', moves: true },
  card: { label: 'Go to a card', says: 'the view goes to a card', moves: true, needs: 'card' },
  board: { label: 'Open a board', says: 'another board opens', moves: true, needs: 'board' },
  theme: { label: 'Switch light and dark', says: 'light and dark switch' },
  sound: { label: 'Turn sounds off or on', says: 'Hetu’s sounds go off or on' },
};
export const WAYS = { both: 'In or out', in: 'Zooming in', out: 'Zooming out' };
export const MARK = { least: 0.1, most: 2, usual: 0.5 };
const ID = /^[a-z0-9][a-z0-9-]{0,39}$/,
  own = (o, k) => typeof k === 'string' && Object.hasOwn(o, k);

export const isDeskCard = (p) => p?.app === 'happen' || p?.app === 'act';
/** What one of these cards keeps with the board. Nothing is kept of what's usual. */
export function happenOf(p) {
  if (p?.app === 'happen') {
    const n = Number.isFinite(p.mark)
      ? Math.round(Math.max(MARK.least, Math.min(MARK.most, p.mark)) * 100) / 100
      : MARK.usual;
    return {
      ...(own(HAPPENS, p.when) && p.when !== 'middle' ? { when: p.when } : {}),
      ...(p.when === 'zoom'
        ? { ...(n !== MARK.usual ? { mark: n } : {}), ...(['in', 'out'].includes(p.way) ? { way: p.way } : {}) }
        : {}),
      ...(whenOf(p) === 'middle' && p.also === true ? { also: true } : {}),
    };
  }
  if (p?.app === 'act')
    return {
      ...(own(DOES, p.does) && p.does !== 'whole' ? { does: p.does } : {}),
      ...(own(DOES, p.does) && DOES[p.does].needs && ID.test(p.goes ?? '') ? { goes: p.goes } : {}),
    };
  return {};
}
export const whenOf = (p) => (own(HAPPENS, p?.when) ? p.when : 'middle');
export const doesOf = (p) => (own(DOES, p?.does) ? p.does : 'whole');
export const markOf = (p) => (Number.isFinite(p?.mark) ? p.mark : MARK.usual);

/** These cards wait for Start: a copy, a card from the library or a file, and an older version of a board bring no yes along. */
export const askAgain = (layout) =>
  layout?.panes?.some(isDeskCard)
    ? { ...layout, panes: layout.panes.map((p) => (isDeskCard(p) ? { ...p, wait: true } : p)) }
    : layout;

/** The Desk actions that this happening sets off on this board, as [{ happen, act }]. zoom: { from, to }, the zoom before and after. */
export function setOffBy(layout, what, zoom = null) {
  const card = new Map(layout.panes.map((p) => [p.id, p])),
    found = [];
  for (const c of layout.cables) {
    const happen = card.get(c.from),
      act = card.get(c.to);
    if (
      happen?.app !== 'happen' ||
      act?.app !== 'act' ||
      c.from.includes('.') ||
      c.to.includes('.') ||
      c.out !== 'trigger' ||
      c.in !== 'do' ||
      [happen, act].some((p) => p.wait || p.empty || p.off || p.frozen)
    )
      continue;
    if (whenOf(happen) !== what || (what === 'zoom' && !passes(happen, zoom))) continue;
    found.push({ happen: happen.id, act: act.id });
  }
  return found;
}
/** Whether a double middle click does what's plugged in instead of going back to 100%. A card can have it do both (also). */
export const instead = (layout) =>
  setOffBy(layout, 'middle').some((x) => !layout.panes.find((p) => p.id === x.happen).also);
/** Whether a cord that touches one of these cards may be there: from a Desk event to a Desk action, and nothing else. from, to: the panes, or nothing for one out of reach. */
export const joins = (from, to) =>
  (!isDeskCard(from) && !isDeskCard(to)) || (from?.app === 'happen' && to?.app === 'act');
/** What starts, in words, for the question before Start. nameOf(does, id): what the card or board that an action goes to is called. */
export function promises(layout, nameOf = () => '') {
  const card = new Map(layout.panes.map((p) => [p.id, p]));
  return layout.cables
    .filter((c) => card.get(c.from)?.app === 'happen' && card.get(c.to)?.app === 'act')
    .map((c) => {
      const e = card.get(c.from),
        a = card.get(c.to),
        does = doesOf(a),
        name = a.goes && nameOf(does, a.goes),
        mark = whenOf(e) === 'zoom' ? ` at ${Math.round(markOf(e) * 100)}%` : '';
      return `When ${HAPPENS[whenOf(e)].says}${mark}, ${name ? (does === 'board' ? `the board “${name}” opens` : `the view goes to “${name}”`) : DOES[does].says}`;
    });
}
/** Whether a zoom went past a Desk event's mark, the way it asks for. */
export function passes(p, { from, to } = {}) {
  const mark = markOf(p),
    into = from < mark && to >= mark,
    out = from >= mark && to < mark;
  return p.way === 'in' ? into : p.way === 'out' ? out : into || out;
}

const EACH = 200,
  ACT = 500,
  SLOW = 2000;
/** How often: an event five times a second, an action twice, and light, dark and sounds once in two seconds, since a flashing screen can hurt. */
export function makePace(now = () => performance.now()) {
  const last = new Map(),
    may = (key, gap) => {
      const t = now();
      if (t - (last.get(key) ?? -Infinity) < gap) return false;
      last.set(key, t);
      return true;
    };
  return {
    happen: (id) => may(`h ${id}`, EACH),
    act: (does) => may(DOES[does].moves ? 'view' : does, DOES[does].moves ? ACT : SLOW),
  };
}
