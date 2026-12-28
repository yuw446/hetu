// A new card that was wished for on a cord ("Make it now", ../agents/wish-start.js) goes into that cord by itself.
//
// - It begins plugged in and passed by (desk/boards/layers.js), so what the cord carries goes straight on while nothing is made yet.
// - Its first code brings its own sockets: the cords move to those that fit, and the card is no longer passed by. When only its inlet fits, it listens
//   along and the old cord is whole again. When that doesn't fit either, the old cord comes back and the card stands beside it.
// - A cord that can't go past a card (to one that runs on the server, or of pictures) stays as it is until that first code. Then the card goes into it
//   by the rules for an agent's cords, and if those refuse it, nothing is unplugged.
import { between, cordNotes, plugged, portsOf, refusal, sameCord } from '../../desk/cords/patch.js';
import { whyNotBy } from '../../desk/boards/layers.js';
import { isEmpty } from '../agents/new-card.js';

/** The sockets of the empty card. Video and sound have only one name. */
const nameFor = (type, side) => (['video', 'sound'].includes(type) ? type : side);
const paneIn = (layout, id) => layout.panes.find((p) => p.id === id);
const typeOut = (layout, cord) => portsOf(paneIn(layout, cord.from)).out.find((x) => x.name === cord.out)?.type;
const has = (layout, cord) => layout.cables.some((c) => sameCord(c, cord));

/** What an empty card takes in and gives out in this cord, as { inlets, outlets }, or null when nothing can go past one there. */
export function socketsIn(layout, cord) {
  const type = cord && has(layout, cord) && typeOut(layout, cord);
  if (!type) return null;
  const port = (side, label) => [{ name: nameFor(type, side), type, label }],
    ports = { inlets: port('in', 'In'), outlets: port('out', 'Out') },
    // Made as the board would have it, to ask the rules. An outlet of midi, pictures or files isn't one that a custom card can have.
    pane = { id: 'new', app: 'made', off: true, ports: { in: ports.inlets, out: ports.outlets } };
  if (['midi', 'image', 'power', 'file'].includes(type)) return null;
  const two = between(layout, cord, pane);
  return two && !whyNotBy(putIn(layout, cord, pane, two), pane.id) ? ports : null;
}
const putIn = (layout, cord, pane, two) => ({
  ...layout,
  panes: [...layout.panes.filter((p) => p.id !== pane.id), pane],
  cables: [...layout.cables.filter((c) => !sameCord(c, cord)), ...two],
});
/** Put this pane, which is on the layout, into the cord and pass it by. Answers whether it is. */
export function passedIn(layout, cord, pane) {
  const two = between(layout, cord, pane);
  if (!two) return false;
  pane.off = true;
  Object.assign(layout, { cables: putIn(layout, cord, pane, two).cables });
  return true;
}

/** Plug the cord in again that this card was put into. */
export function backOut(layout, cord, id) {
  const { wireless } = layout.cables.find((c) => c.to === id) || {};
  layout.cables = layout.cables.filter((c) => c.from !== id && c.to !== id);
  if (!has(layout, cord) && !refusal(layout, cord))
    layout.cables = plugged(layout, { ...cord, ...(wireless ? { wireless } : {}) });
}

/** The first of these sockets that takes the place of the empty card's: named like it, like the socket at the cord's far end, or the first of its type. */
const taking = (ports, old, far) => {
  const all = ports.filter((x) => x.type === old.type);
  return [old.name, ...far].map((n) => all.find((x) => x.name === n)).find(Boolean) || all[0];
};
/** The empty card on this layout gets its first code: its cords go to the sockets of that. pane still has the old ones. Answers the cords that were there and aren't now. */
export function firstPorts(layout, pane, next) {
  const was = layout.cables,
    [into, out] = [pane.ports?.in?.[0], pane.ports?.out?.[0]];
  delete pane.off;
  if (!into || !out) return [];
  const ins = was.filter((c) => c.to === pane.id && c.in === into.name),
    outs = was.filter((c) => c.from === pane.id && c.out === out.name),
    toIn = taking(next.in, into, [...ins.map((c) => c.out), ...outs.map((c) => c.in)]),
    toOut = taking(next.out, out, [...outs.map((c) => c.in), ...ins.map((c) => c.out)]),
    whole = toIn && toOut;
  pane.ports = next;
  layout.cables = was.filter((c) => !ins.includes(c) && !outs.includes(c));
  const plug = (cord) => {
    if (!refusal(layout, cord)) layout.cables = plugged(layout, cord);
  };
  if (toIn) for (const c of ins) plug({ ...c, in: toIn.name });
  if (whole) for (const c of outs) plug({ ...c, out: toOut.name });
  else
    for (const a of ins)
      for (const z of outs)
        plug({
          ...{ from: a.from, out: a.out, to: z.to, in: z.in, ...cordNotes(z) },
          ...(a.wireless && z.wireless ? { wireless: true } : {}),
        });
  return was.filter((c) => !has(layout, c));
}

/** The cord to this card's inlet from where the wished one begins, or null. */
function lends(layout, cord, pane) {
  const type = typeOut(layout, cord),
    into = type && taking(portsOf(pane).in, { name: cord.out, type }, [cord.in]),
    one = into && { from: cord.from, out: cord.out, to: pane.id, in: into.name };
  return one && !refusal(layout, one) ? one : null;
}

/** Whether this is an empty card's first code. */
export const isFirst = (had, next) => isEmpty(had.code) && !isEmpty(next.code);

/** wishedOn(email, card): the cord a card was wished for on, or null. plugIn: what plugs an agent's cords in, by its rules (made-place.js). live(email, cards): why an agent
 *  may not change what leads to these, or ''. */
export function makeInCord({ desk, plugIn, wishedOn, live, No }) {
  /** Put a card with its first sockets into the cord it was wished for on, where that's still whole. Answers 'in', 'listens' or '', and throws or answers '' without a change that stays. */
  function goIn(e, board, layout, id, cord) {
    const p = paneIn(layout, id),
      old =
        p && !layout.cables.some((c) => c.from === id || c.to === id) && layout.cables.find((c) => sameCord(c, cord));
    if (!old || desk.lampsFrom(e).has(old.to) || live(e, [old.to])) return '';
    if (desk.locks.list(e).some((x) => x === old.from || x === old.to)) return ''; // those change only after a check
    const two = between(layout, old, p),
      one = !two && lends(layout, old, p);
    if (!two && !one) return '';
    if (two) layout.cables = layout.cables.filter((c) => c !== old);
    plugIn(e, board, layout, two || [one]);
    if (old.wireless) for (const c of layout.cables) if (two?.some((x) => sameCord(x, c))) c.wireless = true;
    return two ? 'in' : 'listens';
  }
  /** A card that just got its first code goes into its cord, if it isn't there. What refuses it leaves the board as it is. Answers the cord that went. */
  function late(e, board, id) {
    const cord = wishedOn(e, id);
    let how = '';
    if (!cord) return [];
    try {
      const r = desk.change(e, board, (layout) => {
        how = goIn(e, board, layout, id, cord);
        return how ? undefined : { error: 'The cord stays as it is.' };
      });
      return r.status === 200 && how === 'in' ? [cord] : [];
    } catch (err) {
      if (err instanceof No) return [];
      throw err;
    }
  }
  /** What comes of the cord once this empty card has these sockets: { how, sockets }. how: 'in' the cord, 'listens' along it, 'beside' it, or '' when it isn't about one. sockets: those that get a cord. */
  function comesOf(e, { p, b }, ports) {
    const cord = wishedOn(e, p.id),
      layout = structuredClone({ ...b.layout, panes: b.layout.panes, cables: b.layout.cables }),
      pane = paneIn(layout, p.id),
      of = (how) => ({
        how,
        sockets: layout.cables.flatMap((c) => [...(c.to === p.id ? [c.in] : []), ...(c.from === p.id ? [c.out] : [])]),
      });
    if (!cord || !pane) return of('');
    const had = (end) => layout.cables.some((c) => c[end] === pane.id);
    if (pane.off) {
      if (!had('to') || !had('from')) return of('');
      firstPorts(layout, pane, ports);
      return of(!had('to') ? 'beside' : had('from') ? 'in' : 'listens');
    }
    if (!has(layout, cord)) return of('');
    const was = layout.cables;
    pane.ports = ports;
    try {
      return of(goIn(e, b.id, layout, pane.id, cord) || 'beside');
    } catch (err) {
      if (!(err instanceof No)) throw err;
      layout.cables = was;
      return of('beside');
    }
  }
  return { late, comesOf };
}
