// Someone asks Fran to come and look at something: an AI (the MCP's view_ask) or a friend who's watching a live show. The server's part is
// src/boards/looks.js. It asks in the bar an agent's tour has (tour.js, tour.css), says who, what and why, and nothing moves before Go. Left alone it folds
// to a small button, where it waits. After Go, one press leads back to where the view was.
import { api } from '../shared/api.js';
import { makeGliding } from './gliding.js';

const FOLDS = 20_000, // how long a question stands open
  STAYS = 20_000, // and the way back
  DEAF = 600; // a question can appear right under a press that was meant for the board: for so long its buttons take none

/** What there is to see, in Hetu's words: the thing's own name is in quotes. nameOf(id): what a card is called. */
export function thingOf({ cards, shows }, board, nameOf) {
  if (cards.length === 1) return `“${nameOf(cards[0])}”`;
  if (cards.length) return `${cards.length} cards on “${board}”`;
  return shows ? `a part of “${board}”` : `“${board}”`;
}

/** desk: as for the tour (touring.js), with nameOf(board, card) and guided(): whether a tour's own bar shows. */
export function makeComeLook({ el, fill, iconButton, icon }, desk) {
  const { arrive, goBack } = makeGliding(desk);
  const bar = el('div', { class: 'tour look', hidden: true, role: 'region', 'aria-label': 'Asked to look' });
  const answered = new Set(); // pressed here, which the server may not have heard yet
  let list = [],
    at = null, // what the bar is about: { ask, state: 'asked' | 'sure' | 'going' | 'there' | 'missed', back, folders, sure }
    folded = false,
    timer = 0,
    drawn = '',
    moving = 0;

  const boardOf = (x) => desk.boards().find((b) => b.id === x.board);
  const word = (label, onclick, main = false) => {
    const from = performance.now();
    return el(
      'button',
      {
        type: 'button',
        class: main ? 'tour-main' : 'tour-word',
        onclick: () => performance.now() - from > DEAF && onclick(),
      },
      label,
    );
  };
  const says = (head, line) =>
    el('div', { class: 'tour-says', role: 'status' }, el('strong', {}, head), line ? el('span', {}, line) : null);
  /** After a while, but never while the page is out of sight, or the mouse or the keyboard is on the bar. */
  function later(ms, go) {
    clearTimeout(timer);
    timer = setTimeout(() => {
      if (document.hidden || bar.matches(':hover, :focus-within')) later(ms / 4, go);
      else go();
    }, ms);
  }
  const over = () => {
    desk.mark([]);
    at = null;
    draw();
  };

  // ---------- the bar ----------
  function parts() {
    const { ask, state } = at,
      name = boardOf(ask)?.name || '',
      thing = thingOf(ask, name, (id) => desk.nameOf(ask.board, id)),
      why = ask.why ? `“${ask.why}”` : '',
      more = list.length > 1 ? `${list.length - 1} more waiting` : '',
      close = iconButton('close', 'Close', over);
    if (state === 'sure')
      return [
        says(`Go to “${name}”?`, 'Something here may be running or half written, and leaving would end it.'),
        word('Stay', () => at.sure(false)),
        word('Go', () => at.sure(true), true),
      ];
    if (state === 'missed') return [says(at.why), close];
    if (state === 'there' || state === 'going')
      return [
        says(why || `Here is ${thing}`, `${ask.by} asked you to look`),
        state === 'there' && desk.has(at.back.board)
          ? word('Back to where you were', () => {
              const { back, folders } = at;
              over();
              goBack(back, folders);
            })
          : null,
        state === 'there' ? close : null,
      ];
    const where = ask.cards.length === 1 && ask.board !== desk.here() ? `On “${name}”` : '';
    return [
      says(`${ask.by} asks you to look at ${thing}`, [why, where, more].filter(Boolean).join(' · ')),
      word('Not now', () => no(ask)),
      word('Go', () => go(ask), true),
    ];
  }
  function draw() {
    if (!at && list.length) at = { ask: list[0], state: 'asked' };
    const small = folded && at?.state === 'asked',
      asks = at && ['asked', 'sure'].includes(at.state) && !small,
      hides = !at || desk.guided(),
      key = JSON.stringify([
        hides,
        small,
        list.length,
        ...(at ? [at.state, at.ask, boardOf(at.ask)?.name, desk.here()] : []),
      ]);
    if (key === drawn) return;
    drawn = key;
    clearTimeout(timer);
    bar.hidden = hides;
    if (hides) return;
    const had = bar.contains(document.activeElement);
    bar.toggleAttribute('data-asks', !!asks);
    bar.dataset.state = small ? 'small' : at.state === 'there' || at.state === 'missed' ? 'over' : 'asked';
    if (small)
      fill(
        bar,
        el(
          'button',
          {
            type: 'button',
            class: 'look-waits',
            onclick: () => {
              folded = false;
              draw();
            },
          },
          icon('eye'),
          `${list.length} to look at`,
        ),
      );
    else fill(bar, icon('eye'), ...parts());
    if (had) bar.querySelector('button')?.focus({ preventScroll: true });
    if (at.state === 'asked' && !small)
      later(FOLDS, () => {
        folded = true;
        draw();
      });
    else if (at.state === 'there' || at.state === 'missed') later(STAYS, over);
  }

  // ---------- what's pressed ----------
  /** Answers whether the server took it: null when it can't be reached. */
  async function post(ask, what) {
    for (const b of bar.querySelectorAll('button')) b.disabled = true;
    const r = await api('/desk/api/looks', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ id: ask.id, what }),
    }).catch(() => null);
    if (!r) {
      for (const b of bar.querySelectorAll('button')) b.disabled = false; // offline: it can be pressed again
      return null;
    }
    answered.add(ask.id);
    list = list.filter((x) => x.id !== ask.id);
    drawn = '';
    return r.ok;
  }
  async function no(ask) {
    if ((await post(ask, 'no')) === null) return;
    at = null;
    draw();
  }
  const missed = (why) => {
    at = { ...at, state: 'missed', why };
    draw();
  };
  async function go(ask) {
    if (ask.board !== desk.here() && desk.atRisk()) {
      const yes = await new Promise((sure) => {
        at = { ask, state: 'sure', sure };
        draw();
      });
      at = { ask, state: 'asked' };
      draw();
      if (!yes) return;
    }
    const took = await post(ask, 'go');
    if (took === null) return;
    if (!took) return missed('That was answered already, or it isn’t there any more');
    if (desk.busy()) desk.unfocus();
    const has = () => desk.has(ask.board, ask.cards);
    if (!has()) await desk.fresh();
    if (!has()) return missed('It isn’t there any more');
    const mine = ++moving,
      off = () => moving !== mine;
    at = { ask, state: 'going', back: { board: desk.here(), at: desk.place() }, folders: [] };
    draw();
    await arrive(ask, at.folders, off);
    desk.keepCamera();
    at.state = 'there';
    draw();
  }
  // A press, a scroll or a key on the way stops it where it is.
  for (const type of ['pointerdown', 'wheel', 'touchstart', 'keydown'])
    document.addEventListener(type, () => moving++, { capture: true, passive: true });

  /** What waits now, as the server says. Heard with every look for changes. */
  function heard(asks) {
    const had = new Set(list.map((x) => x.id));
    list = asks.filter((x) => !answered.has(x.id));
    for (const id of answered) if (!asks.some((x) => x.id === id)) answered.delete(id);
    if (at && ['asked', 'sure'].includes(at.state)) {
      const still = list.find((x) => x.id === at.ask.id);
      if (!still) {
        at.sure?.(false);
        at = null;
      } else if (at.state === 'asked') at.ask = still; // a friend may have put another in its place
    }
    if (list.some((x) => !had.has(x.id))) {
      folded = false;
      if (!desk.guided()) desk.rang();
    }
    draw();
  }
  return { bar, heard };
}
