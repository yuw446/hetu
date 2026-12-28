// Which shape of screen a page is shown and tuned in: Wide, Upright, or a ratio of their own. It's chosen on its Website card (website.js), and every card in the chain before that
// shows itself so (custom/made-shape.js). What's moved meanwhile counts for that shape alone. The rules, and how it's kept, are in shape-rules.js.
//
// The choice is this page's only: nothing of it is saved, and the board opens in Wide again.
import { portsOf } from '../cords/patch.js';
import { WIDE, nameOf, partsOf, ratioOf } from './shape-rules.js';

const NS = 'http://www.w3.org/2000/svg';
/** A screen of that shape, drawn as an icon. */
export function outline(ratio) {
  const w = Math.min(18, Math.max(7, 18 * Math.min(1, ratio))),
    h = Math.min(18, Math.max(7, 18 / Math.max(1, ratio))),
    svg = document.createElementNS(NS, 'svg'),
    box = document.createElementNS(NS, 'rect');
  for (const [k, v] of Object.entries({ x: 12 - w / 2, y: 12 - h / 2, width: w, height: h, rx: 1.5 }))
    box.setAttribute(k, v);
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('aria-hidden', 'true');
  svg.append(box);
  return svg;
}

/** The cards whose picture goes into a Website card, the first one first, as its page has them (gather in src/cards/site.js). */
export function chainInto(layout, web) {
  const at = new Map(layout.panes.map((p) => [p.id, p])),
    out = [];
  let from = layout.cables.find((c) => c.to === web && c.in === 'video')?.from;
  while (at.has(from) && !out.includes(from)) {
    out.unshift(from);
    const takes = portsOf(at.get(from)).in.filter((x) => x.type === 'video');
    from = layout.cables.find((c) => c.to === from && takes.some((x) => x.name === c.in))?.from;
  }
  return out;
}

/** A value in a few characters. */
const brief = (v) =>
  typeof v === 'number'
    ? String(Number(v.toFixed(3)))
    : typeof v === 'boolean'
      ? v
        ? 'on'
        : 'off'
      : typeof v === 'string' && v && v.length <= 24
        ? v
        : v === undefined || v === null
          ? 'as it came'
          : 'its own';
const spaced = (key) =>
  key
    .replace(/([a-z])([A-Z])/g, '$1 $2')
    .replace(/[-_]+/g, ' ')
    .replace(/^./, (c) => c.toUpperCase());

/** made(): the custom cards. */
export function makeShaping({ openMenu, icon, layout, made, menuSize, flash }) {
  const on = new Map(); // a Website card → its shape on show; none for Wide
  const now = (web) => on.get(web) || WIDE.id;
  const webs = () => layout().panes.filter((p) => p.app === 'site' && on.has(p.id));
  /** { id, first } for a card that shows another shape than Wide, or null. */
  function of(card) {
    if (!on.size) return null;
    for (const p of webs()) {
      const chain = chainInto(layout(), p.id);
      if (chain.includes(card)) return { id: on.get(p.id), first: chain[0] === card };
    }
    return null;
  }
  /** The shape's sign after the name of each card that shows it. */
  function sign() {
    for (const old of document.querySelectorAll('.pane-bar > .shape-sign')) {
      const id = old.closest('.pane').dataset.id;
      if (of(id)?.id !== old.dataset.shape) old.remove();
    }
    for (const p of on.size ? layout().panes : []) {
      const its = of(p.id),
        title = its && document.querySelector(`.pane[data-id="${CSS.escape(p.id)}"] > .pane-bar > .title`);
      if (!title || title.parentNode.querySelector(':scope > .shape-sign')) continue;
      const mark = document.createElement('span');
      mark.className = 'shape-sign';
      mark.dataset.shape = its.id;
      mark.title = `Shows ${nameOf(its.id)}. What you change here counts for that alone.`;
      mark.setAttribute('role', 'img');
      mark.setAttribute('aria-label', `Shows ${nameOf(its.id)}`);
      mark.append(outline(ratioOf(its.id)));
      title.after(mark);
    }
  }
  function show(web, id) {
    if (id === now(web)) return;
    if (id === WIDE.id) on.delete(web);
    else on.set(web, id);
    made()?.shapeTurned();
    sign();
  }

  const labelOf = (card, name) =>
    [...(made()?.controls(card) || []), ...(made()?.fields(card) || [])].find((c) => c.name === `at-${name}`)?.label ||
    made()?.viewOf(card)?.shaped.nameOf(name) ||
    spaced(name);
  async function asWide(card, shape, names) {
    const no = await made()?.viewOf(card)?.shaped.asWide(shape, names);
    if (no) flash(no);
  }
  /** What one setting has in this shape and in Wide, and the way back to Wide's. */
  function rows(card, shape, name) {
    const { shared, shapes } = partsOf(made()?.viewOf(card)?.whole);
    return [
      { hint: true, label: `Wide ${brief(shared?.[name])}` },
      { hint: true, label: `${nameOf(shape)} ${brief(shapes[shape]?.[name])}` },
      { label: 'Same as Wide again', icon: 'undo', onSelect: () => asWide(card, shape, [name]) },
    ];
  }
  /** A press on such a setting's words. Answers whether a menu opened. */
  function tell(card, name, x, y, how) {
    const v = made()?.viewOf(card),
      shape = v?.shape?.id;
    if (!shape || !Object.hasOwn(partsOf(v.whole).shapes[shape] || {}, name)) return false;
    openMenu(x, y + 10, rows(card, shape, name), { title: labelOf(card, name), icon, size: menuSize(), ...how });
    return true;
  }
  /** In a card's menu: all it has of its own for each shape, also what has no slider to press. */
  function item(p) {
    if (p.app !== 'made') return null;
    const { shapes } = partsOf(made()?.viewOf(p.id)?.whole),
      all = Object.entries(shapes);
    if (!all.length) return null;
    return {
      label: 'Values for a shape',
      icon: 'screen',
      items: () =>
        all.flatMap(([shape, own], i) => [
          ...(i ? ['sep'] : []),
          { hint: true, label: nameOf(shape) },
          ...Object.keys(own).map((name) => ({
            label: labelOf(p.id, name),
            says: brief(own[name]),
            items: () => rows(p.id, shape, name),
          })),
          ...(Object.keys(own).length > 1
            ? [
                {
                  label: 'All same as Wide again',
                  icon: 'undo',
                  onSelect: () => asWide(p.id, shape, Object.keys(own)),
                },
              ]
            : []),
        ]),
    };
  }
  /** Only these cards are there now. */
  function keep() {
    if (on.size) made()?.shapeTurned(); // a cord may have brought a card into the chain, or taken one out
    sign();
  }
  return { of, now, show, tell, item, keep };
}
