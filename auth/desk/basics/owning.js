// "Make it yours" on Hetu's own open cards (open-kinds.js), and back to Hetu's: the same card in the same place, with its settings and cords, shown by a custom
// card whose code can change, or by Hetu's own code again. The server makes the custom card and keeps what it began as (src/custom/own.js).
import { portsOf } from '../cords/patch.js';
import { OPEN, api } from '../shared/api.js';
import { isOpenKind, markOf } from './open-kinds.js';

/** What belongs to the place on the board, whoever's code runs there. */
const STAYS = ['id', 'x', 'y', 'w', 'h', 'name', 'icon', 'colour', 'edge', 'edgeColour', 'folder', 'collapsed', 'off'];
const ownId = (id) => id.split('.').at(-1);

/** The card with other fields than those of its place. */
export const become = (p, next) => ({
  ...Object.fromEntries(STAYS.filter((k) => p[k] !== undefined).map((k) => [k, p[k]])),
  ...Object.fromEntries(Object.entries(next).filter(([, v]) => v !== undefined)),
});
/** The cords at a card that find no socket on it as it would be. */
export function loose(layout, p, next) {
  const { in: takes, out: gives } = portsOf(next),
    has = (ports, name) => name.startsWith('at-') || ports.some((x) => x.name === name);
  return layout.cables.filter((c) => (c.from === p.id && !has(gives, c.out)) || (c.to === p.id && !has(takes, c.in)));
}

/** desk: what desk.js hands over, by the names it has there. */
export function makeOwning(desk) {
  const { S, board, paneById, held, touch, flash, made, redraw, nameStep, labelFor, editCode, drawCords, openCompare } =
      desk,
    may = () => S.owner && !OPEN && !S.home,
    of = (p) => (p.app === 'made' && S.made.find((m) => m.id === p.made)?.own) || null;
  let busy = false;

  const ask = (id, body) =>
    api(`/desk/api/made/own/${ownId(id)}`, {
      ...(body ? { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) } : {}),
    })
      .then(async (r) => ({ ...(await r.json().catch(() => ({}))), ok: r.ok }))
      .catch(() => ({ ok: false }));
  /** One at a time, and only on a card that can change now. */
  async function alone(id, does) {
    if (busy || held(id)) return;
    busy = true;
    try {
      await does();
    } finally {
      busy = false;
    }
  }
  function swap(p, next, says) {
    const { layout } = board(),
      off = loose(layout, p, next);
    layout.cables = layout.cables.filter((c) => !off.includes(c));
    for (const k of Object.keys(p)) if (!(k in next)) delete p[k];
    Object.assign(p, next);
    nameStep({ says });
    touch();
    redraw(p);
    drawCords();
  }
  /** Answers whether it's theirs now. open: its code opens too. mark: only while it's as it was when that was offered (markOf). */
  const mine = async (id, open = true, mark = null) => {
    let done = false;
    if (mark !== null && !can(id, mark))
      return (flash('The card changed after Claude offered this. Ask again, or use its menu.'), false);
    await alone(id, async () => {
      const was = paneById(id),
        { app } = was,
        r = await ask(id, { kind: app, keeps: was });
      if (!r.ok) return void flash(r.error || 'It couldn’t be made yours just now. Try again in a moment.');
      const p = paneById(id);
      if (p?.app !== app) return; // it went meanwhile
      const m = r.made;
      S.made = [m, ...S.made.filter((x) => x.id !== m.id)];
      swap(
        p,
        become(p, { app: 'made', made: m.id, title: m.name, ports: m.ports, fits: 0 }),
        `made the ${labelFor(app)} yours`,
      );
      done = true;
      if (open) editCode(id);
    });
    return done;
  };
  /** Whether it can be made theirs here and now. */
  const can = (id, mark = null) => {
    const p = paneById(id);
    return may() && !S.offline && isOpenKind(p?.app) && (mark === null || markOf(p) === mark);
  };
  const back = (id) =>
    alone(id, async () => {
      const { made: art } = paneById(id);
      await made.here?.kept([id]); // what it saved last counts
      const r = await ask(id);
      if (!r.ok) return flash(r.error || 'It couldn’t go back just now. Try again in a moment.');
      const p = paneById(id);
      if (p?.made !== art) return;
      swap(p, become(p, { app: r.kind, ...r.keeps }), `went back to Hetu’s ${labelFor(r.kind)}`);
    });

  /** What a card's menu has of this. */
  function items(p) {
    if (!may()) return [];
    if (isOpenKind(p.app))
      return [
        {
          fix: true,
          label: 'Make it yours…',
          icon: 'code',
          disabled: S.offline,
          items: () => [
            { label: 'You can change this card’s code then. Its settings and cords stay.', hint: true },
            { label: 'Make it yours and open its code', icon: 'code', onSelect: () => mine(p.id) },
          ],
        },
      ];
    const own = of(p);
    if (!own) return [];
    const name = labelFor(own.kind),
      cut = loose(board().layout, p, { id: p.id, app: own.kind }).length;
    return [
      {
        fix: true,
        label: `Compare with Hetu’s ${name}…`,
        icon: 'branch',
        disabled: S.offline,
        onSelect: () => openCompare(p.id),
      },
      {
        fix: true,
        label: `Go back to Hetu’s ${name}`,
        icon: 'undo',
        disabled: S.offline,
        items: () => [
          own.moved ? { label: `Hetu’s ${name} has changed since you made this one yours.`, hint: true } : null,
          cut
            ? { label: `Unplugs ${cut} cord${cut === 1 ? '' : 's'} that Hetu’s has no socket for.`, hint: true }
            : null,
          { label: 'Yours stays in your list of cards.', hint: true },
          { label: 'Go back', icon: 'undo', onSelect: () => back(p.id) },
        ],
      },
    ];
  }
  return { items, mine, can };
}
