// "Draw on": a heavy custom card that a computer of its owner's draws for this screen (drawn.js). This is the choice in the card's menu, and which cards may.
// The choice is kept in this browser, never in the board: it's about this screen, and no agent and no board file can make it.
import { OPEN, api } from '../shared/api.js';
import { ownId } from '../boards/nest.js';
import { safe } from '../settings/safe.js';
import { OWN } from './heavy.js';

const KEY = 'hetu-drawn-on',
  OLD = 60_000; // ms after which the list of computers is asked for again
export const STAYS = 'Not for this card: it’s private, locked or live, or something private reaches it.';

/** Every card that leads to this one, however far along the cords, and itself. */
export function before({ cables }, id) {
  const all = new Set([id]),
    next = [id];
  while (next.length) {
    const to = next.pop();
    for (const c of cables)
      if (c.to === to && !all.has(c.from)) {
        all.add(c.from);
        next.push(c.from);
      }
  }
  return all;
}

/** kit(): { iconButton, openMenu, menuIcon }, the desk's. may(): whether this person's desk can do it at all. sensitive(): sensitive.js, once it's there. reload(id): open the card anew. */
export function makeDrawnChoice({
  kit,
  may,
  paneById,
  flows,
  sensitive,
  reload,
  disk = () => localStorage,
  ask = api,
  now = Date.now,
}) {
  let places = [], // the computers that can now: [{ id, name }]
    asked = -Infinity;
  const cardOf = new WeakMap(); // a button on a card's bar → the card
  const back = new Map(); // cards that came home, with why: until someone asks again, they're drawn here
  const read = () => {
    try {
      const x = JSON.parse(disk().getItem(KEY));
      return x && typeof x === 'object' && !Array.isArray(x) ? x : {};
    } catch {
      return {};
    }
  };
  function keep(id, to) {
    const all = read();
    if (to) all[ownId(id)] = { to: to.id, name: to.name };
    else delete all[ownId(id)];
    try {
      disk().setItem(KEY, JSON.stringify(all));
    } catch {}
  }
  /** anew: a computer came or went, so the list is asked for whatever its age. */
  async function look(anew = false) {
    if (!can() || (!anew && now() - asked < OLD)) return;
    asked = now();
    const r = await ask('/desk/api/draw').catch(() => null);
    if (!r?.ok) return;
    places = (await r.json()).places || [];
    showAll();
  }
  const can = () => !OPEN && may() && !!globalThis.RTCPeerConnection && !safe.on();
  /** Why it stays on this screen, or ''. Looked at before anything goes over, so that a new cord brings the card home before what it carries passes. */
  function why(id) {
    if (!can()) return 'Cards are drawn on this screen now.';
    const s = sensitive(),
      own = ownId(id);
    if (s && (s.is(own) || s.isLive(own))) return STAYS;
    for (const x of before(flows(), id))
      if (OWN.has(paneById(x)?.app) || s?.kind(ownId(x)) === 'private' || s?.isClosed(ownId(x))) return STAYS;
    return '';
  }
  const chosen = (id) => {
    const x = read()[ownId(id)];
    return typeof x?.to === 'string' && typeof x.name === 'string' ? { id: x.to, name: x.name } : null;
  };
  function choose(id, to) {
    back.delete(id);
    keep(id, to);
    showAll();
    reload(id);
  }
  const all = (id) => {
    const is = chosen(id);
    return is && !places.some((x) => x.id === is.id) ? [...places, is] : places;
  };
  function show(b, id) {
    const is = chosen(id),
      on = !!is && !back.has(id) && !why(id),
      name = on ? `Drawn on ${is.name}` : 'Draw on…';
    b.hidden = !all(id).length;
    b.setAttribute('aria-pressed', String(on));
    b.setAttribute('aria-label', name);
    b.title = name;
  }
  /** Where it can be drawn, one of them on. */
  function items(id) {
    const is = chosen(id),
      no = why(id);
    return [
      {
        label: 'This screen',
        one: true,
        icon: is ? 'screen' : 'check',
        checked: !is,
        onSelect: () => is && choose(id, null),
      },
      ...all(id).map((x) => ({
        label: x.name,
        one: true,
        icon: is?.id === x.id ? 'check' : 'server',
        checked: is?.id === x.id,
        disabled: !!no,
        onSelect: () => choose(id, x),
      })),
      {
        label: no || 'For a card too heavy for this screen. Both have to be on the same home network.',
        hint: true,
      },
    ];
  }
  function showAll() {
    for (const b of globalThis.document?.querySelectorAll('[data-act="drawn-on"]') || [])
      if (cardOf.has(b)) show(b, cardOf.get(b));
  }
  globalThis.addEventListener?.('hetu:computers', () => look(true)); // ../agents/ais.js
  return {
    look,
    why,
    chosen,
    choose,
    /** Where it's drawn when it opens now: { id, name }, or null for here. */
    at: (id) => (back.has(id) || why(id) ? null : chosen(id)),
    /** It came home by itself, and why. */
    cameBack: (id, words) => {
      back.set(id, words);
      showAll();
    },
    whyBack: (id) => back.get(id) || '',
    /** For the card's menu, or null where there's no such computer. */
    item(p) {
      if (p.app !== 'made' || !can()) return null;
      look();
      return all(p.id).length ? { label: 'Draw on', icon: 'screen', items: () => items(p.id) } : null;
    },
    /** On the card's bar, while a computer can draw it: it says where that is, and opens the choice. */
    button(p) {
      if (p.app !== 'made' || !can()) return null;
      const b = kit().iconButton(
        'screen',
        'Draw on…',
        () => {
          const at = b.getBoundingClientRect();
          kit().openMenu(at.left, at.bottom + 4, () => items(p.id), {
            icon: kit().menuIcon,
            title: 'Draw on',
            restore: b,
          });
        },
        { 'data-act': 'drawn-on', 'aria-haspopup': 'menu' },
      );
      cardOf.set(b, p.id);
      show(b, p.id);
      return b;
    },
  };
}
