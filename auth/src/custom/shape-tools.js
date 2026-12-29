// An agent gives a custom card a value for one shape of screen (board_set_card with screen and values), as Fran does by moving a slider while the board shows Upright.
//
// - Only for a shape besides Wide, so what every other screen shows stays, and only for a shape that a Website card on that board has.
// - Only what an agent may read of the card (agents/settings-told.js): never of a sensitive, Live or closed one, one from someone else, or one whose values lead to a key, a site or a
//   card that sends something out. Only settings the card has, and a value of the same kind: a number, on or off, or a short text.
// - What the card had is kept as an older save first, so that it can be taken back.
import { KEY, WIDE, joined, partsOf, shapesOf } from '../../desk/cards/shape-rules.js';
import { isOwn } from '../../desk/custom/paste-names.js';
import { makeSliderSet } from './slider-set.js';
import { makeCanTell, shapesTold, simple } from '../agents/settings-told.js';

export const ONLY_CHAIN =
  'Only a card of a chain can be changed here: a Semantic or Picture card, a loop, a switch, a chain or a trigger; and a Usage, Repo or Video card. A slider takes settings, and a custom card screen and values. artifact_update changes its code.';
const MOST = 40;
const isGroup = (x) => !!x && typeof x === 'object' && !Array.isArray(x);

export function makeShapeTools({ desk, made, No }) {
  const canTell = makeCanTell({ desk, made }),
    setSlider = makeSliderSet({ desk, No });
  /** The settings an agent may give a value, with what they are now: { name: value }. */
  const open = (shared, own) =>
    Object.fromEntries(
      Object.entries({ ...own, ...shared }).filter(
        ([k, v]) =>
          !k.startsWith('hetu:') &&
          k !== '__proto__' &&
          !isOwn(k) &&
          ['number', 'boolean', 'string'].includes(typeof v) &&
          simple(k, v) === v,
      ),
    );
  /** b: the board, p: the card on it, a: { screen, values }. */
  return function forShape(e, b, p, a) {
    if (p.app === 'slider') return setSlider(e, b, p, a);
    if (p.app !== 'made') throw new No('values is only for a custom card.');
    const locked = desk.locks.agent(e, p.id);
    if (locked) throw new No(locked.error);
    const extra = Object.keys(a).find(
      (k) => !['board', 'card', 'screen', 'values', 'author', 'conn', 'agent'].includes(k),
    );
    if (extra) throw new No(`${extra} isn’t for a custom card. It takes screen and values.`);
    const shapes = b.layout.panes.filter((x) => x.app === 'site').flatMap(shapesOf),
      shape = String(a.screen ?? '')
        .trim()
        .toLowerCase();
    if (!shape || shape === 'wide')
      throw new No(
        'Give the screen, like upright. What Wide has counts for every shape, so Fran sets that on the card.',
      );
    if (!shapes.includes(shape) || shape === WIDE.id)
      throw new No(
        shapes.length
          ? `No Website card on ${b.name} has the shape ${shape.slice(0, 20)}. There ${shapes.length === 2 ? 'is' : 'are'} ${[...new Set(shapes)].filter(Boolean).join(', ')}. Fran adds one with the + on that card.`
          : `${b.name} has no Website card, so nothing there is shown in another shape.`,
      );
    if (!canTell(e, { p, b })) throw new No('This card’s settings aren’t open to AIs, so only Fran changes them.');
    const { shared, shapes: all } = partsOf(made.card(e, p.id).state);
    if (!isGroup(shared) && !Object.keys(all).length)
      throw new No('This card has saved no settings by name yet. Fran moves one of them first.');
    const own = { ...all[shape] },
      now = open(shared, own),
      asked = isGroup(a.values) ? Object.entries(a.values) : [];
    if (!asked.length || asked.length > MOST) throw new No(`values is { setting: value }, 1 to ${MOST} of them.`);
    for (const [k, v] of asked) {
      if (!Object.hasOwn(now, k))
        throw new No(
          `This card has no setting ${JSON.stringify(k.slice(0, 60))} that an AI may change. It has: ${Object.keys(now).slice(0, 60).join(', ') || 'none'}.`,
        );
      if (v === null) delete own[k];
      else if (typeof v !== typeof now[k] || (typeof v === 'number' && !Number.isFinite(v)) || simple(k, v) !== v)
        throw new No(
          `${k} is ${JSON.stringify(now[k])} now, so give a ${typeof now[k]} of that kind, or null for Wide’s value.`,
        );
      else own[k] = v;
    }
    const next = joined(shared, { ...all, [shape]: own });
    if (JSON.stringify(next) === JSON.stringify(joined(shared, all))) throw new No('It has those values already.');
    const r = made.replace(e, p.id, next, 'claude'); // an agent's, so a linked copy waits (boards/linked.js)
    if (r.error) throw new No(r.error);
    desk.heard(e);
    return {
      board: { id: b.id, name: b.name },
      card: p.id,
      screen: shape,
      for_shapes: shapesTold({ ...next, [KEY]: { [shape]: own } }) ?? {},
      next: 'Fran sees it by pressing that shape under the Website card. A page that’s online changes with Fran’s next Update.',
    };
  };
}
