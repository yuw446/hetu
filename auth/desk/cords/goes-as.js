// The line in a cord's menu that says which form it goes by, and lets somebody choose another that both ends know (forms.js, picking.js).
//
// The desk hands over what it needs, by the names it has there.
import { plugged, refusal, sameCord } from './patch.js';
import { orOf } from './forms.js';
import { formOf, waysOf } from './picking.js';

const upper = (s) => `${s[0].toUpperCase()}${s.slice(1)}`;
export function makeGoesAs(desk) {
  const { board, held, touch, drawCords, flowSoon, flash } = desk;
  /** The form a cord goes by, and the others that both ends know. */
  function formItem(cord) {
    const l = board().layout,
      ways = waysOf(l, cord),
      now = formOf(l, cord, desk.textInto(cord.to, cord.in).find((x) => x.id === cord.from)?.text);
    if (!now) return null;
    return ways.length > 1
      ? {
          fix: true,
          label: `Goes as ${now}`,
          icon: 'cord',
          items: () =>
            ways.map((w) => ({
              label: upper(w.on ? now : orOf(w.forms)),
              checked: w.on,
              icon: w.on ? 'check' : null,
              onSelect: () => w.on || goAs(cord, w.cord),
            })),
        }
      : { hint: true, label: `Goes as ${now}` };
  }
  /** Have a cord go by another form: the same two cards, by other ports. */
  function goAs(cord, next) {
    if (held(cord.to)) return;
    const b = board(),
      l = { ...b.layout, cables: b.layout.cables.filter((c) => !sameCord(c, cord)) },
      no = refusal(l, next);
    if (no) return flash(no);
    b.layout.cables = plugged(l, { ...next, ...(cord.wireless ? { wireless: true } : {}) });
    touch(b);
    drawCords();
    flowSoon();
  }
  return formItem;
}
