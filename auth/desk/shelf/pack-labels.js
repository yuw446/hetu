// The labels of a pack (custom/labels.js), worked out from its board file. The shelf has them (src/shelf/shelf-page.js), and the window that installs a
// board works them out again from the file that arrived, so what another page says about it never counts.
import { isPlace } from '../cards/source-rules.js';
import { labelsOf } from '../custom/labels.js';

const NOTHING = { key: 'nothing', icon: 'shield', calm: true, name: 'Asks for nothing', says: 'It works by itself.' };
/** What's said of code. sealed: whether this browser can seal it, or undefined where that isn't known, as on the shelf. */
const SEALS = {
  true: 'It runs sealed off, after you say so.',
  false: 'It runs after you say so. This browser can’t seal it off fully: Chrome or Edge on a computer can.',
  undefined: 'It runs sealed off, after you say so. Only Chrome or Edge on a computer can seal it fully.',
};

/**
 * doc: a board file as src/boards/boardfile.js read it. sealed: as above. without: the cards that won't work for this person, by id.
 * Answers [{ key, icon, name, says, out, calm }], those by which something can leave first, and never none.
 */
export function packLabels(doc, { sealed, without = {} } = {}) {
  const codes = new Map(doc.code.map((a) => [a.id, a])),
    cords = doc.boards.flatMap((b) => b.cords),
    panes = doc.boards
      .flatMap((b) => b.cards)
      .filter((c) => !Object.hasOwn(without, c.id))
      .map((c) => {
        const a = codes.get(c.code);
        return {
          ...c,
          app: isPlace(c) ? c.app : c.kind,
          asks: a?.services || [],
          ...(a ? { ports: { in: a.inlets, out: a.outlets } } : {}),
        };
      }),
    byId = new Map(panes.map((p) => [p.id, p]));
  /** The cards that reach one by cords, however far. */
  const feeds = (pane) => {
    const found = new Set(),
      next = [pane.id];
    while (next.length) {
      const to = next.pop();
      for (const c of cords)
        if (c.to === to && !found.has(c.from)) {
          found.add(c.from);
          next.push(c.from);
        }
    }
    found.delete(pane.id);
    return [...found].map((id) => byId.get(id)).filter(Boolean);
  };
  const labels = labelsOf(panes, { hosts: (p) => p.asks, feeds, sealed: sealed !== false }).map((l) =>
    l.key === 'code'
      ? {
          ...l,
          name: `${l.cards.length} ${l.cards.length === 1 ? 'card' : 'cards'} with code`,
          says: SEALS[sealed],
        }
      : l,
  );
  return labels.length ? labels : [NOTHING];
}

/** The rows of a list with them, each with its sign. */
export const labelRows = ({ el, icon }, labels) =>
  labels.map((l) =>
    el(
      'li',
      { class: `pack-label${l.out ? ' out' : l.calm ? ' calm' : ''}` },
      el('span', { class: 'badge quiet' }, icon(l.icon)),
      el('span', { class: 'share-name' }, el('b', {}, l.name), el('small', {}, l.says)),
    ),
  );
