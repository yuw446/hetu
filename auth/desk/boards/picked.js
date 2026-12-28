// Which card is selected, for an agent that's asked about "this card" (board_selected; the server's part is src/boards/picked.js).
// The server hears it only when it changed: with the page's usual look for changes, and as they turn to another window.
import { api } from '../shared/api.js';

/**
 * desk: board() (the id of the board whose cards are laid out), own(id) (a card's name there, or of the board card it's in), chosen() (ids), filled() (the id of the card that fills the window), traced() ({ id } or
 * { cord } being looked at), has(id), fault(id) (what the page noted of a card, '' for the board), unsaved(), phone(), zoom().
 */
export function makePicked(desk) {
  let used = null,
    told = ''; // the last card they pressed or typed in
  const cardOf = (target) => target?.closest?.('.pane')?.dataset.id || null;
  document.addEventListener(
    'pointerdown',
    (e) => {
      const id = cardOf(e.target);
      if (id) used = id;
      else if (e.target.closest?.('.stage') && !e.target.closest('.cord')) used = null; // the empty board
    },
    true,
  );
  document.addEventListener(
    'keydown',
    (e) => {
      if (e.key === 'Escape') used = null;
      else used = cardOf(e.target) || used;
    },
    true,
  );

  function now() {
    const cards = (how, ids) => ({ how, cards: ids.filter(desk.has) }),
      cord = desk.traced()?.cord,
      chosen = desk.chosen();
    return chosen.length
      ? cards('chosen', chosen)
      : desk.filled()
        ? cards('filled', [desk.filled()])
        : cord
          ? { ...cards('cord', [cord.from, cord.to]), cord }
          : desk.traced()?.id
            ? cards('traced', [desk.traced().id])
            : cards('used', used ? [used] : []);
  }
  async function tell() {
    const seen = now(),
      picked = {
        board: desk.board(),
        ...seen,
        cards: seen.cards.map(desk.own),
        ...(seen.cord ? { cord: { ...seen.cord, from: desk.own(seen.cord.from), to: desk.own(seen.cord.to) } } : {}),
      };
    const faults = Object.fromEntries(
      ['', ...seen.cards].map((id) => [id && desk.own(id), desk.fault(id)]).filter(([, said]) => said),
    );
    const what = JSON.stringify([picked, faults]);
    if (what === told) return;
    told = what;
    const page = {
      width: innerWidth,
      height: innerHeight,
      phone: desk.phone(),
      touch: matchMedia('(pointer: coarse)').matches,
      zoom: desk.zoom(),
      browser: navigator.userAgent,
      version: /\/v\/([0-9a-f]+)\//.exec(import.meta.url)?.[1] || '',
    };
    const r = await api('/desk/api/picked', {
      method: 'POST',
      keepalive: true,
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ ...picked, faults, unsaved: desk.unsaved(), page }),
    }).catch(() => null);
    if (!r?.ok && told === what) told = ''; // the next look says it again
  }
  // Before they're in the other window, where they may ask at once. A press in a card with a page of its own looks the same from here.
  window.addEventListener('blur', () =>
    setTimeout(() => {
      if (document.activeElement?.tagName === 'IFRAME') used = cardOf(document.activeElement) || used;
      tell();
    }, 0),
  );
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) tell();
  });
  /** With every look for changes. asked: the server doesn't know what's selected. */
  return {
    heard(asked) {
      if (asked) told = '';
      tell();
    },
    /** They went back to this card. */ use(id) {
      used = id;
    },
  };
}
