// X-ray's tour of a board: one card at a time, in the order things flow, with a few words on each. Fran presses Next or Back, and the view
// moves only then. The words are the cards' own, as on the map, so no AI is asked and it costs nothing. Whoever wants more asks in X-ray's
// field, where the stop is what's pointed at. Nothing of it is kept.
import { placed } from './xray-places.js';
import { THINGS } from '../shared/icons.js';

export const STOPS = 12; // at most: a longer tour isn't one anybody finishes
const PARTS = 8; // controls and displays of a card, at most
const NAMES = 3; // cards named in where it comes from or goes on to; the rest are counted

/** The cards of a tour, in order: { stops: [id], of: how many cards there are }. Each group that cords join comes whole, largest first, from what feeds to
 *  what's fed. Then the cards without a cord. When there are too many, the ones with the most cords stay. */
export function routeOf({ cards, cords }, most = STOPS) {
  const ids = cards.map((c) => c.id),
    { at } = placed(ids, cords),
    group = new Map(ids.map((id) => [id, id]));
  const root = (id) => {
    while (group.get(id) !== id) id = group.get(id);
    return id;
  };
  const joins = new Map(ids.map((id) => [id, new Set()]));
  for (const { from, to } of cords)
    if (from !== to && joins.has(from) && joins.has(to)) {
      joins.get(from).add(to);
      joins.get(to).add(from);
      group.set(root(to), root(from));
    }
  const kept = new Set(ids.toSorted((a, b) => joins.get(b).size - joins.get(a).size).slice(0, most)),
    top = new Map(); // where each group begins
  for (const id of ids) top.set(root(id), Math.min(top.get(root(id)) ?? Infinity, at.get(id).row));
  const stops = ids
    .filter((id) => kept.has(id))
    .sort((a, b) => {
      const x = at.get(a),
        y = at.get(b);
      if (!joins.get(a).size || !joins.get(b).size)
        return !joins.get(a).size - !joins.get(b).size || x.row - y.row || x.col - y.col;
      return top.get(root(a)) - top.get(root(b)) || x.col - y.col || x.row - y.row;
    });
  return { stops, of: ids.length };
}

const listed = (names) => {
  const some = names.length > NAMES ? [...names.slice(0, NAMES - 1), `${names.length - NAMES + 1} more`] : names;
  return some.length > 1 ? `${some.slice(0, -1).join(', ')} and ${some.at(-1)}` : some[0];
};
/** Where a card stands in the flow, in a line, or ''. */
export function flowOf(id, { cards, cords }) {
  const name = new Map(cards.map((c) => [c.id, c.name])),
    its = (mine, other) => [
      ...new Set(cords.filter((c) => c[mine] === id && c[other] !== id && name.has(c[other])).map((c) => c[other])),
    ],
    from = its('to', 'from').map((x) => name.get(x)),
    to = its('from', 'to').map((x) => name.get(x));
  return [from.length ? `Fed by ${listed(from)}.` : '', to.length ? `Goes on to ${listed(to)}.` : '']
    .filter(Boolean)
    .join(' ');
}

/**
 * The tour's part of the panel. h: the desk's helpers. see: { board() → { cards, cords } as on the map, go(id): point at that card and bring it into view, parts(id) → its controls and displays: [{ is, name, label }], now: what's pointed at (xray-now.js), more(id): a question about it, ready to send, ended() }.
 * Answers { root, begin(): go to the first stop, at() → { id, n } of the stop, sync(): drawn again after the board changed, answers false when no card is left }.
 */
export function makeTour({ el, icon }, see) {
  const { stops: all, of } = routeOf(see.board());
  let stops = all,
    now = 0;
  const name = el('h3', {}),
    says = el('p', {}),
    flow = el('p', { class: 'xray-flow' }),
    parts = el('div', { class: 'xray-parts', role: 'group', 'aria-label': 'What’s on this card' }),
    count = el('span', { class: 'xray-stop' }),
    words = el('div', { class: 'xray-says', role: 'status', tabindex: '0' }, name, says, flow, parts);
  let has = '';
  /** The card's own controls and displays, by the names on it. One points at it on the card. */
  function drawParts(id) {
    const all = see.parts(id).slice(0, PARTS),
      now = JSON.stringify([id, all]);
    if (now === has) return;
    has = now;
    parts.hidden = !all.length;
    parts.replaceChildren(
      ...all.map((x) => {
        const part = { card: id, is: x.is, name: x.name, label: x.label, of: name.textContent };
        return el(
          'button',
          {
            type: 'button',
            class: 'xray-name',
            title: `${THINGS[x.is].name}. Press to point at it on the card`,
            ...see.now.on({ part }),
            onclick: () => see.now.keep({ part }),
          },
          el('b', {}, icon(THINGS[x.is].sign)),
          el('span', {}, x.label || x.name),
        );
      }),
    );
  }
  const back = el('button', { type: 'button', class: 'tour-word', onclick: () => step(-1) }, 'Back'),
    next = el('button', { type: 'button', class: 'tour-main', onclick: () => step(1) }, 'Next'),
    more = el(
      'button',
      {
        type: 'button',
        class: 'xray-open',
        title: 'Puts a question about this card in the field, for you to send',
        onclick: () => see.more(stops[now]),
      },
      'Tell me more',
    );
  const root = el(
    'section',
    { class: 'xray-tour', 'aria-label': 'A tour of this board' },
    words,
    el('div', { class: 'xray-steps' }, back, next, count, more),
  );
  function step(by) {
    if (now + by >= stops.length) return see.ended();
    now = Math.max(0, now + by);
    words.scrollTop = 0;
    draw();
    see.go(stops[now]);
  }
  function draw() {
    const b = see.board(),
      there = new Map(b.cards.map((c) => [c.id, c])),
      left = stops.filter((id) => there.has(id));
    if (!left.length) return false;
    if (left.length < stops.length) {
      // Its card was taken off: the next one that's still there is the stop.
      const on = stops.slice(now).find((id) => there.has(id));
      stops = left;
      now = on ? left.indexOf(on) : left.length - 1;
    }
    const id = stops[now],
      c = there.get(id),
      last = now === stops.length - 1,
      put = (n, text) => {
        if (n.textContent !== text) n.textContent = text;
      };
    put(name, c.name);
    put(says, c.says || 'This card doesn’t say what it does yet.');
    put(flow, flowOf(id, b));
    drawParts(id);
    put(count, `${now + 1} of ${stops.length}`);
    count.title = of > stops.length ? `The board has ${of} cards. These are the most connected ones` : '';
    put(next, last ? 'Done' : 'Next');
    back.disabled = !now;
    return true;
  }
  draw();
  return {
    root,
    at: () => ({ id: stops[now], n: now + 1 }),
    sync: draw,
    begin: () => {
      see.go(stops[now]);
      next.focus({ preventScroll: true });
    },
  };
}
