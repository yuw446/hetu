// What X-ray is pointing at just now, out of all that an answer names or a tour's stop has: the last name written while an answer comes, the name
// under the mouse, or the one that was pressed last. It only says which. The desk draws it (xrayNumbers in xraying.js), and the view stays where it is.

/** see: { turn() → the answer that's lit or null, writing() → the one that's being written or null, stop() → { id, n } of the tour's stop while that's what is pointed at, or null, told(turn) → what it names (toldOf in xray.js), part() → what lies behind the part of a page that's picked (xray-page.js) or null, changed() }. */
export function makeNow(see) {
  let over = null, // what's under the mouse or has the keyboard: { t, k } a name in an answer, or { part } a control or display of the stop: { card, is, name, label }
    kept = null; // the same, for what was pressed last, as long as its answer or stop is
  const same = (a, b) =>
    a?.t === b?.t && a?.k === b?.k && a?.part?.name === b?.part?.name && a?.part?.is === b?.part?.is;
  const set = (x) => {
    if (same(over, x)) return;
    over = x;
    see.changed();
  };
  /** For a name's button: it points while the mouse or the keyboard is on it. A finger points by pressing. */
  const on = (x) => ({
    onpointerenter: (e) => e.pointerType !== 'touch' && set(x),
    onpointerleave: () => same(over, x) && set(null),
    onfocus: (e) => e.currentTarget.matches(':focus-visible') && set(x),
    onblur: () => same(over, x) && set(null), // not what the mouse is on by now: a press there takes the keyboard from this one
  });
  const keep = (x) => {
    kept = x;
    see.changed();
  };
  /** The cards, cords, controls and displays to light, by their own ids: { cards: id → its number, cords, inside, now: the one it points at, or null }, or null when the whole board shows. */
  function lit() {
    const behind = over ? null : see.part?.();
    if (behind) return behind;
    const t = over?.t || see.turn();
    if (t) {
      const told = see.told(t).filter((x) => !x.part),
        k = over?.t ? over.k : kept?.t === t ? kept.k : '';
      if (!told.length) return null;
      return {
        cards: new Map(told.filter((x) => x.card).map((x) => [x.card, x.n])),
        cords: told.filter((x) => x.cord).map((x) => ({ ...x.cord, n: x.n })),
        inside: told.filter((x) => x.within).map((x) => ({ ...x.within, n: x.n })),
        now: told.find((x) => x.k === k) || (see.writing() === t ? told.at(-1) : null),
      };
    }
    // On a tour the stop has its number, and the rest of the board fades back.
    const at = see.stop();
    if (!at) return null;
    const part = [over?.part, kept?.part].find((x) => x?.card === at.id);
    return {
      cards: new Map([[at.id, at.n]]),
      cords: [],
      inside: part ? [{ ...part, n: '' }] : [],
      now: part ? { within: part, n: '', name: part.label || part.name, of: part.of } : null,
    };
  }
  return { on, keep, lit };
}
