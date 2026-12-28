import { ownId, joined } from '../boards/nest.js';
import { STEPS } from '../cords/patch.js';
import {
  readsFrom,
  reaching,
  everyName,
  feeders,
  ahead,
  hersIn,
  FILE_OPEN,
  heading,
  openName,
} from '../agents/uses.js';
import { calledIn } from '../cards/dress.js';
import { safe } from '../settings/safe.js';
// Which cards a custom card hears from and reaches, and whether its yes still covers them.

export function makeReach(kit) {
  const { sealed, since, boards, pane, thing, nameFor, whole } = kit;
  // ---------- what comes in ----------
  /**
   * The cards with something of theirs that reach a card by its cords, by their own ids. A folded chain is followed into its board, and
   * out of the board it runs: what's plugged in there comes only with a run, so that long way is looked at twice a second at most.
   */
  function sources(v, now = true) {
    const l = whole(v.id),
      near = readsFrom(l, v.id),
      at = (id) => l.panes.find((p) => p.id === id),
      app = (id) => at(id)?.app,
      hers = (id) => (app(id) === 'made' ? hersIn(at(id)) : [ownId(id)]);
    if (!near.some((id) => ['chain', 'enter'].includes(app(id)))) v.far = null;
    else if (now || !v.far || performance.now() - v.far.at > 500) {
      const all = joined(boards()),
        from = new Set(
          near.flatMap((id) => [
            ...hers(id),
            ...feeders(all, ownId(id))
              .filter(({ pane: p }) => p.app !== 'leave' && p.app !== 'enter')
              .flatMap(({ pane: p }) => hersIn(p)),
          ]),
        );
      v.far = { at: performance.now(), ids: [...from] };
    }
    // The item it was given by hand counts as one more, and so does the file it's open with.
    const mine = thing(v.id)?.id;
    return [
      ...new Set([...[...near, v.id].flatMap(hers), ...(v.far?.ids || []), ...(mine ? [`item:${mine}`] : [])]),
    ].filter((id) => id !== ownId(v.id));
  }
  /** The same as the server works it out when a yes arrives (reaching in uses.js): for every card of an artifact, whichever board it's on, and for one card. */
  const fedOfAll = (made) =>
    reaching(
      joined(boards()),
      boards()
        .flatMap((b) => b.layout.panes)
        .filter((q) => q.app === 'made' && q.made === made)
        .map((q) => q.id),
    );
  const fedOfOne = (id) => reaching(joined(boards()), [ownId(id)]);
  const listed = (ids) => {
    const all = everyName(ids.map((id) => nameOf(id) || 'a card'));
    return all.length > 1 ? `${all.slice(0, -1).join(', ')} and ${all.at(-1)}` : all[0] || '';
  };
  /** What must be known before a yes to a stranger's code: whose it is, that Hetu doesn't know it, and what of theirs reaches it now. Its name is its maker's word. */
  const heldWords = (w) => [
    `Someone else wrote “${w.name}”, and it came in a ${w.linked ? 'link' : 'file'}. Hetu doesn’t know its code.`,
    w.fed.length
      ? `${heading(w.fed)} now: ${listed(w.fed)}.${sealed() ? '' : ' This browser can’t stop it from sending that out.'}`
      : 'Nothing of yours is plugged in now.',
  ];
  const nameOf = (id) => {
    if (id.startsWith('item:')) return 'an item from Invento';
    if (id.startsWith(FILE_OPEN)) return openName(boards(), id);
    const p =
      pane(id) ||
      boards()
        .flatMap((b) => b.layout.panes)
        .find((x) => x.id === id);
    return kit.titleOf(id) || calledIn(p) || (p && nameFor(id));
  };
  /** The cards after this one that do something with what it gives, however far, also in a folded chain, by their own ids. Looked at once a second at most, or when something on the board changed. */
  const DOES = new Set([...STEPS, 'made', 'records', 'pd']);
  function onward(v, now = true) {
    if (now || !v.led || performance.now() - v.led.at > 1000)
      v.led = {
        at: performance.now(),
        ids: ahead(joined(boards()), ownId(v.id))
          .filter(({ pane: p }) => p.id !== ownId(v.id) && DOES.has(p.app))
          .map(({ pane: p }) => p.id),
      };
    return v.led.ids;
  }
  /** What a yes in safe mode covers besides the code: the cards with something of theirs that reach it, every cord at it, the cards those lead on to, and the sites open to it because they're open to all. */
  const reach = (v, now = true) =>
    [
      ...(v.toAll?.() || []),
      ...onward(v, now).map((id) => `>>${id}`),
      ...sources(v, now),
      ...new Set(
        whole(v.id)
          .cables.filter((c) => c.from === v.id || c.to === v.id)
          .map((c) => (c.to === v.id ? `${c.from}>${c.in}` : `${c.out}>${c.to} ${c.in}`)),
      ),
    ].sort();
  /** The yes for a card as it is now, to be given when they press. */
  const safeYes = (v, code) => {
    const yes = { code, reach: reach(v), name: nameOf(v.id) || v.name };
    return () => safe.agree(v.id, yes);
  };
  /** Whether what runs is more than they said yes to in safe mode. */
  const outgrown = (v, now = true) =>
    !v.trial && safe.on() && !safe.may(v.id, { code: v.stamp + since(v.made), reach: reach(v, now) });
  /** Those that weren't there when they last said yes to it. */
  const unknown = (v, now) => sources(v, now).filter((id) => !v.fed.has(id));
  /** Whether a card may be given something now. One that opened because its agent is trusted asks first when something new is plugged in. */
  function may(v) {
    if (v.lean && unknown(v, false).length)
      v.open(); // that ends what runs at once
    else if (v.port && outgrown(v, false)) v.open();
    return !!v.port;
  }

  return { sources, fedOfAll, fedOfOne, listed, heldWords, nameOf, onward, reach, safeYes, outgrown, unknown, may };
}
