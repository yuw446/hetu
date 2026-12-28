// The cards of a board that aren't on it any more, as a tab of "This board" (board-cards.js): a list on the left, and the chosen one on
// the right, with where it stood, what it comes back with, and what it doesn't. The server keeps them (src/boards/closed.js); desk.js puts them back.
import { api } from '../shared/api.js';
import { portsOf } from '../cords/patch.js';

const call = async (path, body) => {
  try {
    const r = await api(path, {
      method: body ? 'POST' : 'GET',
      headers: body ? { 'content-type': 'application/json' } : {},
      body: body && JSON.stringify(body),
    });
    const j = await r.json().catch(() => ({}));
    return { ...j, ok: r.ok, error: r.ok ? '' : j.error || 'That didn’t work. Try again in a moment.' };
  } catch {
    return { ok: false, error: 'You seem to be offline.' };
  }
};
const clock = (ms) => new Date(ms).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
const day = (ms) => {
  const d = new Date(ms),
    today = new Date(),
    before = new Date(today.getFullYear(), today.getMonth(), today.getDate() - 1);
  if (d.toDateString() === today.toDateString()) return 'Today';
  if (d.toDateString() === before.toDateString()) return 'Yesterday';
  return d.toLocaleDateString([], {
    month: 'short',
    day: 'numeric',
    ...(d.getFullYear() === today.getFullYear() ? { weekday: 'short' } : { year: 'numeric' }),
  });
};

/** The list as it's shown: a card each, and a stack with the cards closed along with it as one. rows: as the server says. Answers [{ id, at, by, pane, rows }]. */
export function asShown(rows) {
  const by = new Map(rows.map((r) => [r.pane.id, r])),
    over = (r) => {
      const f = r.pane.folder && by.get(r.pane.folder);
      return f && f.pane.app === 'folder' && f.at === r.at ? f : null;
    };
  const top = (r) => {
    const seen = new Set();
    let t = r;
    for (let f; (f = over(t)) && !seen.has(f); t = f) seen.add(f);
    return t;
  };
  const all = new Map();
  for (const r of rows) {
    const t = top(r);
    if (!all.has(t)) all.set(t, []);
    all.get(t).push(r);
  }
  return [...all].map(([t, some]) => ({
    id: t.pane.id,
    at: t.at,
    by: t.by,
    pane: t.pane,
    rows: [t, ...some.filter((r) => r !== t)],
  }));
}

/** What a card had that isn't kept, by its kind. */
const LOSES = {
  camera: 'Pictures and recordings aren’t kept',
  capture: 'Pictures and recordings aren’t kept',
  screen: 'Recordings aren’t kept',
  media: 'Its file has to be picked again',
  mic: 'Recordings aren’t kept',
  flyer: 'Its page and guests are kept for a week',
  gmail: 'What it held is kept for a week',
  apppage: 'The page itself stays in its app',
};

/**
 * The tab: { list, panel, load() }. frame: { open(yes), close(), small() } of the window. board: { id, name }. kindOf(pane): what kind of card it is, in words. map(pane): { rooms, spot }, the board's cards as boxes and where this one stood.
 * plan(rows): { no, cords: [{ from, to, out, in, ok }] }, why it can't come back or '', and which cords come along. nameById(id): what a card on the board is called.
 * back(rows): put them back. Answers what went wrong, or '' and then this closes. mayForget(rows): asks for the check when one is sensitive.
 */
export function closedCards(
  frame,
  { el, fill, icon, iconButton, board, saved, nameOf, badgeOf, kindOf, nameById, map, plan, back, mayForget },
) {
  const at = `/desk/api/boards/${encodeURIComponent(board.id)}/closed`;
  let rows = [],
    cards = [],
    chosen = '';
  const list = el('div', { class: 'v-list' }, el('p', { class: 'v-quiet' }, 'Loading…')),
    panel = el('section', { class: 'v-panel', 'aria-label': 'The closed card', tabindex: '-1' });

  const nameOfEnd = (id) => {
    const own = id.split('.')[0],
      r = rows.find((x) => x.pane.id === own);
    return r ? nameOf(r.pane) : nameById(own);
  };
  const paneAt = (id) => rows.find((x) => x.pane.id === id)?.pane;
  const count = (n) => `${n} card${n === 1 ? '' : 's'}`,
    isStack = (c) => c.pane.app === 'folder' && !c.pane.board,
    inside = (c) => c.rows.filter((r) => r.pane.app !== 'folder' || r.pane.board).length;
  function item(c) {
    return el(
      'button',
      {
        type: 'button',
        class: 'v-item',
        'data-id': c.id,
        'aria-current': c.id === chosen ? 'true' : null,
        onclick: () => choose(c.id, true),
      },
      badgeOf(c.pane),
      el(
        'span',
        { class: 'v-what' },
        el('span', { class: 'v-name' }, nameOf(c.pane)),
        el('small', {}, isStack(c) ? `Stack, ${count(inside(c))}` : kindOf(c.pane)),
      ),
      el(
        'span',
        { class: 'v-when' },
        c.by === 'claude'
          ? el(
              'span',
              { class: 'v-by', role: 'img', 'aria-label': 'Closed by Claude', title: 'Closed by Claude' },
              icon('spark'),
            )
          : null,
        el('time', {}, clock(c.at)),
      ),
    );
  }
  function drawList() {
    const days = new Map();
    for (const c of cards) {
      const d = day(c.at);
      if (!days.has(d)) days.set(d, []);
      days.get(d).push(c);
    }
    fill(
      list,
      cards.length
        ? [...days].map(([d, some]) => el('section', { class: 'v-day' }, el('h3', {}, d), some.map(item)))
        : el('p', { class: 'v-quiet' }, 'Nothing here. Cards you close on this board wait here.'),
    );
  }
  function closePanel() {
    frame.open(false);
    list.querySelector('[aria-current]')?.focus();
  }
  function choose(id, open = false) {
    const c = cards.find((x) => x.id === id);
    chosen = c ? id : '';
    for (const b of list.querySelectorAll('.v-item')) {
      if (b.dataset.id === chosen) b.setAttribute('aria-current', 'true');
      else b.removeAttribute('aria-current');
    }
    if (!c) {
      frame.open(false);
      return fill(panel);
    }
    if (open) {
      frame.open(true);
      if (frame.small()) panel.focus({ preventScroll: true });
    }
    show(c);
  }
  function draw(c, body, foot) {
    fill(
      panel,
      el(
        'header',
        { class: 'v-head' },
        iconButton('back', 'All closed cards', closePanel, { class: 'icon v-back' }),
        el(
          'div',
          {},
          el('h3', {}, nameOf(c.pane)),
          el(
            'small',
            {},
            `${c.by === 'claude' ? 'Claude closed it' : 'Closed'} ${day(c.at).replace(/^(Today|Yesterday)$/, (d) => d.toLowerCase())}, ${clock(c.at)}`,
          ),
        ),
      ),
      el('div', { class: 'v-changes' }, [body].flat(Infinity)),
      el('footer', { class: 'v-foot' }, foot),
    );
  }
  /** The board drawn small, with the card where it stood. */
  function picture(c) {
    const { rooms, spot } = map(c.pane),
      all = [...rooms, spot],
      x = Math.min(...all.map((r) => r.x)),
      y = Math.min(...all.map((r) => r.y)),
      w = Math.max(...all.map((r) => r.x + r.w)) - x,
      h = Math.max(...all.map((r) => r.y + r.h)) - y,
      pad = Math.max(w, h) * 0.02;
    const NS = 'http://www.w3.org/2000/svg',
      svg = document.createElementNS(NS, 'svg'),
      box = (r, cls) => {
        const n = document.createElementNS(NS, 'rect');
        for (const [k, v] of Object.entries({
          x: r.x,
          y: r.y,
          width: r.w,
          height: r.h,
          rx: Math.min(12, r.h / 4),
          class: cls,
        }))
          n.setAttribute(k, v);
        svg.append(n);
      };
    svg.setAttribute('viewBox', `${x - pad} ${y - pad} ${w + 2 * pad} ${h + 2 * pad}`);
    svg.setAttribute('role', 'img');
    svg.setAttribute('aria-label', 'Where it stood on the board');
    svg.classList.add('c-map');
    for (const r of rooms) box(r, '');
    box(spot, 'c-spot');
    return svg;
  }
  const port = (id, side, name) => {
    const p = paneAt(id) || null,
      x = p && portsOf(p)[side].find((q) => q.name === name);
    return x?.short || x?.label?.split(':')[0].replace(/ (in|out)$/, '') || '';
  };
  function show(c, told = '') {
    const { no, cords } = plan(c.rows),
      mine = new Set(c.rows.map((r) => r.pane.id)),
      own = (id) => mine.has(id.split('.')[0]);
    const line = (x) =>
      el(
        'p',
        { class: 'v-set' },
        icon('cord'),
        el(
          'span',
          {},
          [nameOfEnd(x.from), port(x.from, 'out', x.out)].filter(Boolean).join(': '),
          ' → ',
          [nameOfEnd(x.to), port(x.to, 'in', x.in)].filter(Boolean).join(': '),
        ),
      );
    const outer = cords.filter((x) => !(own(x.from) && own(x.to))),
      comes = outer.filter((x) => x.ok),
      stays = outer.filter((x) => !x.ok);
    const why = (x) => {
      const other = own(x.from) ? x.to : x.from;
      return paneAt(other.split('.')[0])
        ? 'comes with the other card, once that’s back'
        : 'what it goes into or comes out of is gone or taken';
    };
    const loses = [
      ...new Set([
        ...c.rows.map((r) => (r.pane.was ? 'Off, until you turn it on' : '')),
        ...c.rows.map((r) =>
          r.pane.api || r.pane.app === 'key' ? 'It asks for your yes again before a key is used' : '',
        ),
        ...c.rows.map((r) => LOSES[r.pane.app] || ''),
      ]),
    ].filter(Boolean);
    draw(
      c,
      [
        told ? el('p', { class: 'v-told bad', role: 'status' }, told) : null,
        picture(c),
        isStack(c)
          ? el(
              'ul',
              { class: 'v-rows' },
              c.rows
                .slice(1)
                .filter((r) => r.pane.app !== 'folder' || r.pane.board)
                .map((r) =>
                  el(
                    'li',
                    {},
                    badgeOf(r.pane),
                    el('span', { class: 'v-name' }, nameOf(r.pane)),
                    el('small', {}, kindOf(r.pane)),
                  ),
                ),
            )
          : null,
        comes.length
          ? el(
              'div',
              { class: 'v-card' },
              el('h4', {}, comes.length === 1 ? 'Its cord comes back' : `Its ${comes.length} cords come back`),
              comes.map(line),
            )
          : null,
        stays.length
          ? el(
              'div',
              { class: 'v-card' },
              el('h4', {}, 'Not plugged in'),
              stays.map((x) => el('div', {}, line(x), el('small', {}, why(x)))),
            )
          : null,
        loses.length
          ? el(
              'div',
              { class: 'v-card' },
              el('h4', {}, 'Good to know'),
              loses.map((t) => el('p', { class: 'v-quiet' }, t)),
            )
          : null,
        no ? el('p', { class: 'bad' }, no) : null,
      ],
      [
        iconButton('trash', 'Delete it for good…', () => askForget(c), { class: 'icon c-forget' }),
        el(
          'button',
          {
            type: 'button',
            class: 'v-go',
            disabled: no ? '' : null,
            onclick: async (e) => {
              e.currentTarget.disabled = true;
              e.currentTarget.setAttribute('aria-busy', 'true');
              const problem = await back(c.rows);
              if (problem) show(c, problem);
              else frame.close();
            },
          },
          icon('undo'),
          'Bring it back',
        ),
      ],
    );
  }
  function askForget(c) {
    const cancel = el(
      'button',
      {
        type: 'button',
        class: 'v-plain',
        onclick: () => {
          show(c);
          panel.focus({ preventScroll: true });
        },
      },
      'Cancel',
    );
    const yes = el(
      'button',
      {
        type: 'button',
        class: 'v-go danger',
        onclick: async () => {
          yes.disabled = cancel.disabled = true;
          if (!(await mayForget(c.rows))) return show(c);
          const r = await call(`${at}/forget`, { cards: c.rows.map((x) => x.pane.id) });
          if (!r.ok) return show(c, r.error);
          took(r.cards);
          (list.querySelector('.v-item') || panel).focus({ preventScroll: true });
        },
      },
      'Delete it',
    );
    draw(
      c,
      [
        el('h4', { class: 'v-ask' }, isStack(c) ? 'Delete this stack for good?' : 'Delete this card for good?'),
        el(
          'p',
          {},
          `It goes from this list, and what it kept goes with it. Notes stay in your notes, and a custom card’s code stays in the + panel.`,
        ),
        el('p', { class: 'v-quiet' }, 'Older versions of the board still show that it was there.'),
      ],
      [cancel, yes],
    );
    cancel.focus();
  }
  /** The list came. The newest is chosen, or the one that was, if it's still there. */
  function took(now) {
    rows = now;
    cards = asShown(rows);
    const id = cards.some((c) => c.id === chosen) ? chosen : cards[0]?.id || '';
    drawList();
    choose(id);
  }

  return {
    list,
    panel,
    load: async () => {
      await saved();
      const r = await call(at);
      if (!list.isConnected) return;
      if (!r.ok) fill(list, el('p', { class: 'v-quiet bad' }, r.error));
      else took(r.cards);
    },
  };
}
