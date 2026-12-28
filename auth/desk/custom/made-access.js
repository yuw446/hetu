import { heading } from '../agents/uses.js';
import { ownId } from '../boards/nest.js';
import { soundRole } from '../sound/synth-rules.js';
import { ROOM } from './made-room.js';
import { inMb } from './room.js';
import { whyOf, whyRun } from './why.js';
import { CRASHED } from './last-time.js';
// What each custom card may do, for the Access window (access.js), and taking that back.

export function makeMadeAccess(kit) {
  const {
    call,
    sealed,
    taken,
    since,
    allowed,
    UNSEALED,
    SEALS,
    ticksIn,
    noTick,
    boards,
    pane,
    draws,
    nameFor,
    away,
    views,
    sitesCall,
    loadSites,
    keysCall,
    loadKeys,
    soundStamp,
    heard,
    later,
    askOf,
    notYet,
    waitsSoon,
    heardBacks,
    sources,
    fedOfOne,
    listed,
    heldWords,
    nameOf,
    of,
    lookAgain,
  } = kit;
  // ---------- for Access (access.js) ----------
  /** Whether a card waits for a yes that's theirs to give: one card counts once, and not after "not now". */
  const waitsFor = (v) =>
    (!!v.wait && !notYet(v.wait)) ||
    v.ticks.length > 0 ||
    !!heard?.asks(v.id) ||
    (!v.wait && !!v.loaded && v.needs().some((x) => x.counts && !v.refused.has(x.host)));
  const count = () => [...views].filter((v) => pane(v.id) && !away(v.id) && !v.trial && waitsFor(v)).length;
  /** Everything about one custom card there: { made, name, whose, hosts, waits, run, needs, next, allowed, reaches }, or null while that isn't known. */
  function accessOf(id) {
    const v = of(id);
    if (!v?.version || v.trial) return null;
    const w = v.wait,
      card = ownId(id),
      stamp = v.stamp + since(v.made),
      allowed = [],
      when = (at) => at || 0;
    const back = (text, go) => async () => {
      const r = await go();
      if (!r.ok) return r.error || 'That didn’t work. Try again.';
      await Promise.all([loadKeys(), loadSites()]);
      lookAgain();
      return '';
    };
    if (!v.whose.held && (v.whose.given || (!sealed() && allowedHere(v))))
      allowed.push({
        id: 'code',
        icon: 'code',
        name: v.whose.given ? 'Runs its code' : 'Opens in this browser',
        at: when(v.ranAt),
        says: v.whose.given
          ? 'Someone else wrote it. Taking it back stops it everywhere, and ends its other yeses.'
          : 'This browser can’t seal it. Taking it back closes it here and in your other browsers, and ends its other yeses.',
        back: () => takeBack(v),
      });
    for (const c of kit.sites?.cards || [])
      if (c.card === card && c.stamp === v.stamp)
        allowed.push({
          id: `site ${c.host}`,
          icon: 'globe',
          out: true,
          name: `Asks ${c.host}`,
          site: c.host,
          at: when(c.at),
          says: 'What’s plugged into it can be sent there.',
          back: back('', () => sitesCall(`/cards/${card}/${c.host}`, 'DELETE')),
        });
    for (const k of kit.keys)
      for (const c of k.cards)
        if (c.card === card && c.stamp === v.stamp && v.hosts.includes(k.host))
          allowed.push({
            id: `key ${k.id}`,
            icon: 'key',
            out: true,
            name: `Uses your ${k.name} key`,
            site: k.host,
            at: when(c.at),
            says: `What’s plugged into it can be sent to ${k.host}.`,
            back: back('', () => keysCall(`/${k.id}/cards/${card}`, 'DELETE')),
          });
    for (const x of kit.plugs.cords)
      if (x.card === card)
        allowed.push({
          id: `cord ${x.key}`,
          icon: 'key',
          out: true,
          name: `Uses your ${kit.keys.find((k) => k.id === x.key)?.name || ''} key`,
          at: 0,
          says: 'Through the Key card that’s plugged in. Unplug that to end it.',
        });
    for (const host of v.hosts)
      if (v.whose && kit.sites) {
        const x = leave_(v, host);
        if (x?.bare && !x.own)
          allowed.push({
            id: `open ${host}`,
            icon: 'globe',
            out: true,
            name: `Asks ${host}`,
            site: host,
            at: 0,
            says: x.here
              ? 'This board’s list opens it to its custom cards, to read.'
              : 'Settings opens it to all your cards, under Sites.',
          });
      }
    if (v.room.most)
      allowed.push({
        id: ROOM,
        icon: 'disk',
        name: `Keeps up to ${inMb(v.room.most)} MB`,
        at: when(v.room.at),
        says: `Uses ${v.roomSays()}. Taking it back deletes nothing: it can still read what’s there, and add nothing.`,
        back: v.endRoom,
      });
    for (const note of ticksIn(id, stamp))
      allowed.push({
        id: `tick ${note}`,
        icon: 'note',
        name: `Ticks boxes in ${noteName(note)}`,
        at: 0,
        says: 'Allowed in this browser.',
        back: async () => {
          noTick(id, stamp, note);
          return '';
        },
      });
    if (heard?.has(id, soundStamp(v))) {
      const mic = soundRole(pane(id)) === 'mic';
      allowed.push({
        id: 'sound',
        icon: 'mic',
        name: mic ? 'Uses the microphone' : 'Sees how loud a microphone is',
        at: 0,
        says: mic
          ? 'Allowed in this browser. Its code gets only how loud it is. Taking it back turns the microphone off.'
          : 'Allowed in this browser.',
        back: async () => {
          heard.refuse(id);
          lookAgain();
          waitsSoon();
          return '';
        },
      });
    }
    for (const d of draws?.list() || [])
      if (d.made === v.made)
        allowed.push({
          id: `draws ${d.as}`,
          icon: 'chart',
          name: d.as === 'chart' ? 'Draws every chart' : `Draws charts called “${d.as}”`,
          at: when(d.at),
          says: 'Its code gets the numbers of each chart it draws, and nothing else.',
          back: async () => {
            const no = await draws.stop(d.as);
            if (!no) {
              lookAgain();
              waitsSoon();
            }
            return no;
          },
        });
    return {
      made: v.made,
      name: v.name,
      whose: v.whose,
      hosts: v.hosts,
      counts: waitsFor(v),
      notNow: !!w && notYet(w),
      run: w && { kind: w.kind, w, why: whyRun(v), words: w.kind === 'held' ? heldWords(w) : runWords(v, w) },
      code: v.whose.held ? () => call(`/${v.made}`).then((r) => r.code || '') : null,
      needs: w || !v.loaded ? [] : v.needs().map((x) => ({ ...x, refused: v.refused.has(x.host) })),
      next: w && v.knows ? v.needs().map((x) => ({ ...x, refused: v.refused.has(x.host) })) : [],
      allowed,
      reaches: fedOfOne(id).map((x) => ({ id: x, name: nameOf(x) || 'a card' })),
      ticks: v.ticks.length > 0,
      hears: heard?.asks(id) ? soundRole(pane(id)) : '',
      hearsWhy: whyOf(v, 'microphone'),
    };
  }
  const leave_ = (v, host) => v.leave(host),
    allowedHere = (v) => !!allowed(v.made, v.version);
  const noteName = (id) => {
    const p = boards()
      .flatMap((b) => b.layout.panes)
      .find((x) => x.app === 'note' && x.piece === id);
    return p ? `“${nameFor(p.id) || p.title || 'a note'}”` : 'a note that isn’t on a board now';
  };
  /** Why a card that isn't a stranger's waits. */
  const runWords = (v, w) =>
    [
      w.kind === 'safe'
        ? 'Safe mode is on in this browser, so no card’s code runs until you say so.'
        : w.kind === 'start'
          ? w.stuck === CRASHED
            ? 'It ran when Hetu closed suddenly last time.'
            : 'It stopped answering last time, and could stop the page again.'
          : `${UNSEALED}${SEALS}`,
      w.fresh ? 'Something was plugged in since your last yes.' : '',
      w.kind === 'start'
        ? ''
        : sources(v).length
          ? `${heading(sources(v))} now: ${listed(sources(v))}.`
          : 'Nothing of yours is plugged in now.',
    ].filter(Boolean);
  /** They take back that a card's code runs: on every board and in every browser. */
  async function takeBack(v) {
    const r = await call(`/${v.made}/back`, 'POST', { stamp: v.stamp });
    if (!r.ok) return r.error || 'That didn’t work. Try again.';
    const now = await call('/backs');
    heardBacks(now.ok ? now.backs : { ...Object.fromEntries(taken), [v.made]: (taken.get(v.made) || 0) + 1 });
    await Promise.all([loadKeys(), loadSites()]);
    lookAgain();
    return '';
  }
  /** "Not now", for all a card asks at this moment. It stays on the list. */
  function notNow(id) {
    const v = of(id);
    if (!v) return;
    if (v.wait) later.set(id, askOf(v.wait));
    else if (v.loaded) for (const x of v.needs()) v.refused.add(x.host);
    v.noMoreTicks('You didn’t allow it.');
    if (!v.wait) v.access();
    waitsSoon();
  }

  return { count, accessOf, notNow };
}
