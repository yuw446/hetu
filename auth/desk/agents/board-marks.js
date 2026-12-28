// What the board's panel (board-panel.js) asks of the chat in it: the numbers of an answer, and cards that are pointed at on the board.
import { startIn } from '../shared/typing.js';
const NAMED = /\[\[(card):([\w-]{1,64})\]\]|\[\[(control|display):([\w-]{1,64})\/([a-z0-9_-]{1,24})\]\]/g;
/** What an answer names, in order, each once: [{ k, card }] for a card, [{ k, within: { card, is, name } }] for a control or display in one. here(id): whether a card is on the open board. */
export function namedIn(words, here) {
  const all = new Map();
  for (const [, , card, is, its, name] of String(words ?? '').matchAll(NAMED)) {
    if (!here(card || its)) continue;
    const x = card ? { k: `card:${card}`, card } : { k: `${is}:${its}/${name}`, within: { card: its, is, name } };
    all.set(x.k, x);
  }
  return [...all.values()];
}

/** What's linked that went along with a message, folded under it. all: [{ card, lines }]. */
export const makeWentAlong =
  ({ el, icon }) =>
  (all, name) =>
    el(
      'details',
      { class: 'talk-along' },
      el('summary', {}, icon('flow'), 'With what’s linked'),
      all.flatMap((c) => [
        all.length > 1 ? el('b', {}, name(c.card)) : null,
        el(
          'ul',
          {},
          c.lines.map((x) => el('li', {}, x)),
        ),
      ]),
    );

/** area, links: the field and its links (talk-links.js). of(): the talk. inside(card): its controls and displays. order: the button for “What it's told”. clear(): empties the chat, and answers what's wrong. */
export function inPanel({ area, links, beside, of, here, name, inside, menu, order, clear, tell }) {
  const saidIn = () => of()?.said || [];
  /** What an answer names that's there, numbered as it comes: as toldOf in xray.js. */
  function told(t) {
    const all = namedIn(saidIn().find((m) => m.id === t)?.words, here).flatMap((x) => {
      if (x.card) return [{ ...x, thing: 'card', name: name(x.card) }];
      const its = inside(x.within.card).find((y) => y.is === x.within.is && y.name === x.within.name);
      return its ? [{ ...x, thing: x.within.is, name: its.label || its.name, of: name(x.within.card) }] : [];
    });
    return all.map((x, i) => ({ ...x, n: i + 1 }));
  }
  const mine = {
    names: null, // for a name with a number: { on(x): what it does under the mouse, press(x, what it names), inside(card): its controls and displays }, x: { t: the answer, k: as in namedIn }
    changed: null, // called when the talk or the draft did
    also: null, // what goes with a message beside its words
    went: null, // called once a message left the field
    back: null, // called once one that wasn't sent is in it again, with what went with it
    beside, // the room at the right of the linked cards, over the field
    /** The answer whose numbers are on the board: the last thing said, while it's an AI's. */
    newest() {
      const m = saidIn().at(-1);
      return m?.id && told(m.id).length ? m.id : null;
    },
    told,
    /** The number a card has just now, or 0. */
    numberOf: (id) => told(mine.newest()).find((x) => x.card === id)?.n || 0,
    pointed: () => links.cards().filter(here),
    point: links.point,
    pointCord: (from, to) => links.putAll(['the cord from ', from, 'to ', to]),
    quote(words, card) {
      links.putAll([`${words} in `, card]);
      startIn(area);
    },
    /** A question, ready to send. What's typed already stays, and the card goes with it. */
    ask(before, card, after) {
      if (area.value.trim()) {
        if (!links.cards().includes(card.card)) links.point(card);
      } else links.putAll([before, card, after]);
      startIn(area);
    },
    picking: links.picking,
    more: (at) => [
      { label: 'What it’s told', icon: 'flag', onSelect: () => order.click() },
      {
        label: 'Clear this chat…',
        icon: 'trash',
        disabled: !saidIn().length,
        onSelect: () =>
          menu(at, [{ label: 'Clear it for good', icon: 'trash', onSelect: async () => tell(await clear(), true) }], {
            title: 'It can’t be brought back',
          }),
      },
    ],
  };
  return mine;
}
