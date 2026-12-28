// Which two ports a cord joins, when a card has several that do the same (forms.js). It's picked once, when somebody plugs the cord in or chooses another form in its menu,
// from what both cards state with their sockets. Nothing a card's code does while it runs changes it, and neither card is told: so nothing goes back along a cord.
import { portsOf, refusal, sameCord } from './patch.js';
import { formIn, shared, together } from './forms.js';

const portsAt = (layout, id, side) => portsOf(layout.panes.find((p) => p.id === id))[side];
/** The ports at both ends that this cord could join: [outlet, inlet] pairs. */
function pairs(layout, cord) {
  const outs = together(portsAt(layout, cord.from, 'out'), cord.out),
    ins = together(portsAt(layout, cord.to, 'in'), cord.in);
  return outs.flatMap((o) => ins.map((i) => [o, i]));
}
const joining = (cord, [o, i]) => ({ ...cord, out: o.name, in: i.name });

/** The cord as it should go in: by the first form in the outlet's list that the inlet takes too, else between ports of the same type, else as it is. */
export function picked(layout, cord) {
  const all = pairs(layout, cord);
  if (all.length < 2) return cord;
  const may = (pair) => !refusal(layout, joining(cord, pair)),
    best = all.filter(([o, i]) => shared(o, i).length),
    pair =
      best.find(may) || all.find(([o, i]) => o.name === cord.out && i.name === cord.in && may([o, i])) || all.find(may);
  return pair ? joining(cord, pair) : cord;
}
/** The cords there are between the two sockets this one joins, whatever form they go by. */
export function between(layout, cord) {
  const all = pairs(layout, cord).map((pair) => joining(cord, pair));
  return layout.cables.filter((c) => all.some((x) => sameCord(x, c)));
}
/** The ways a cord could go: [{ cord, forms, on }], the one it goes by now among them. */
export const waysOf = (layout, cord) =>
  pairs(layout, cord)
    .map((pair) => ({ cord: joining(cord, pair), forms: shared(...pair) }))
    .filter((w) => w.forms.length)
    .map((w) => ({ ...w, on: sameCord(w.cord, cord) }));
/** The form a cord brings, or '' when its card doesn't say. text: what it brings now. */
export function formOf(layout, cord, text) {
  const out = portsAt(layout, cord.from, 'out').find((p) => p.name === cord.out),
    inn = portsAt(layout, cord.to, 'in').find((p) => p.name === cord.in);
  if (!out?.forms && !inn?.forms) return '';
  return out?.type === 'video' ? 'video' : formIn(text) || (out?.forms?.length === 1 ? out.forms[0] : '');
}
