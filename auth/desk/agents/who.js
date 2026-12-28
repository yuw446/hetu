// Who's here, as in a document that several people have open: a round icon for them and for each AI connected over the MCP, one square
// one for all of their computers that are there (devices.js). They stand at the desk's top right, on the card each is working on, and on the tab of the board
// an AI is at when it isn't this one. Pressing one says what it's doing and takes them there.
//
// It's drawn from what the server says as it happens (src/agents/live.js), through ais.js. Names are other programs' own words, so they're only
// ever put in as text. Boards belong to one person, so nobody else can be here yet.
import { icon } from '../shared/icons.js';
import { colourCss } from '../cards/dress.js';
import { titleOf, ago } from './ais.js';
import { asOne, devicesView, onHover } from './devices.js';
import { FACES } from './user-levels.js';
import { placeIn } from './work.js';

const DAY = 24 * 3600_000,
  MOST = 4,
  MOST_PHONE = 2;

/** Which AIs get an icon of their own: those that did something in the last hour, wait, are paused or are new, up to a number. Whoever
 *  waits or works is never the one left out. They keep the order they were connected in, so that none changes places. */
export function standing(x, over, most) {
  const at = (c) => x.calls.find((k) => k.conn === c.conn && k.state !== 'refused' && !over(k));
  const all = x.connections.filter((c) => c.hour || c.waiting || c.paused || at(c) || x.now - c.since < DAY);
  const rank = (c) => (c.waiting ? 0 : at(c) ? 1 : c.hour ? 2 : 3),
    kept = new Set([...all].sort((a, b) => rank(a) - rank(b)).slice(0, most));
  return all.filter((c) => kept.has(c));
}

/**
 * desk: { bar(), card(), tabs(), here(), board(id): its name, has(card): on this board, boardOf(card), title(card), node(card): the pane that
 * stands for it, uses(computer): whether a card here is answered there, go(board, card), changed(): the faces changed,
 * nameOf(card): on any board, lined(): where a card stands in a computer's line is different now }.
 * list: { row(conn): an AI's row with its switch, name and limit, all(): open the list of them, now(): the server's time }.
 */
export function makeWho(h, desk, list) {
  const { el, fill } = h;
  const icons = new Map(),
    tags = new Map(); // a key → its button; "computer card" → the tag on that card
  const says = el('span', { class: 'who-says', role: 'status' }),
    more = el('button', {
      class: 'who-face more',
      type: 'button',
      'aria-haspopup': 'dialog',
      onclick: () => {
        close();
        list.all();
      },
    });
  let x = null,
    over = () => true,
    open = '',
    shown = null,
    me = 0,
    pressed = null,
    hover = null,
    looking = false, // open only because the mouse is there
    faces = '',
    lined = '',
    beat = 0;

  const small = () => matchMedia('(max-width: 640px)').matches;
  const working = (c) => x.calls.find((k) => k.conn === c.conn && k.state !== 'refused' && !over(k));
  const goTo = (board, card) =>
    el(
      'button',
      {
        type: 'button',
        onclick: () => {
          close();
          desk.go(board, card);
        },
      },
      icon('aim'),
      card ? 'Go to its card' : 'Go to its board',
    );
  const others = () => x.pages.filter((p) => p.id !== me);

  /** Everyone, in their places: { key, kind, face, name, state, away, does }. */
  function everyone() {
    const also = others(),
      ai = standing(x, over, small() ? MOST_PHONE : MOST).map((c) => {
        const at = working(c),
          near = c.at?.board === desk.here(),
          state = c.paused ? 'off' : c.waiting ? 'ask' : at ? 'on' : '';
        const where = c.at && desk.board(c.at.board) ? (near ? 'on this board' : `on ${desk.board(c.at.board)}`) : '';
        return {
          key: c.conn,
          kind: 'agent',
          face: FACES[c.kind] || FACES.other,
          name: c.name,
          state,
          away: !near && state !== 'ask',
          does: [c.paused ? 'paused' : c.waiting ? 'waits for your yes' : at ? titleOf(at) : 'quiet', where]
            .filter(Boolean)
            .join(', '),
        };
      });
    const mine = asOne(x.computers, (c) => c.cards.some(desk.has) || desk.uses(c.id), desk.nameOf),
      pcs = mine ? [mine] : [];
    // They're shown beside someone else, not on their own, and not on a phone, where the boards' names need the room.
    return small()
      ? [...ai, ...pcs]
      : ai.length || pcs.length || also.length
        ? [
            {
              key: 'me',
              kind: 'person',
              letter: [...(x.name || '?')][0].toUpperCase(),
              name: 'You',
              state: '',
              away: false,
              does: also.length ? `also open on ${devices()}` : 'here',
            },
            ...ai,
            ...pcs,
          ]
        : [];
  }
  const devices = () => {
    const n = new Map();
    for (const p of others()) n.set(p.on, (n.get(p.on) || 0) + 1);
    return [...n]
      .map(([on, k]) => (on ? `${on}${k > 1 ? ` (${k} pages)` : ''}` : k > 1 ? `${k} other pages` : 'another page'))
      .join(' and ');
  };

  /** what: from ais.js, as it is now. gist: what stands out. isOver(call): whether it's been over for long enough. */
  function show(what, gist, isOver) {
    x = what;
    over = isOver;
    me = x.me ?? me;
    const all = everyone(),
      hidden = x.connections.length - all.filter((w) => w.kind === 'agent').length,
      bar = desk.bar();
    bar.hidden = !all.length && !hidden;
    const same = new Map(); // two of one kind are told apart by a number
    for (const w of all) {
      let b = icons.get(w.key);
      if (!b) {
        b = el('button', {
          class: 'who-face',
          type: 'button',
          'aria-haspopup': 'dialog',
          'aria-expanded': 'false',
          onclick: () => press(w.key),
        });
        icons.set(w.key, b);
        if (w.kind === 'machine')
          (hover ??= onHover(desk.card(), {
            free: () => !open && !document.querySelector('.spend:not([hidden])'),
            open: () => press('machines', true),
            looking: () => looking,
            close,
          }))(b);
      }
      const n = (same.get(w.face) || 0) + 1,
        drawn = `${w.letter || w.face} ${n} ${w.count || 1}`;
      if (w.face) same.set(w.face, n);
      b.className = ['who-face', w.kind, w.state, w.away ? 'away' : '', w.count > 1 ? 'many' : '']
        .filter(Boolean)
        .join(' ');
      if (b.dataset.drawn !== drawn) {
        b.dataset.drawn = drawn;
        fill(
          b,
          w.letter || icon(w.face),
          n > 1 ? el('small', { 'aria-hidden': 'true' }, String(n)) : null,
          w.count > 1 ? el('b', { 'aria-hidden': 'true' }, String(w.count)) : null,
          el('i', { 'aria-hidden': 'true' }),
        );
      }
      const label = `${w.name}: ${w.does}`;
      if (b.getAttribute('aria-label') !== label) {
        if (w.kind !== 'machine') b.title = label; // the list that opens under the mouse says it
        b.setAttribute('aria-label', label);
      }
    }
    for (const [key, b] of icons)
      if (!all.some((w) => w.key === key)) {
        b.remove();
        icons.delete(key);
        if (open === key) close();
      }
    more.hidden = !hidden;
    const rest = `+${hidden}`;
    if (more.textContent !== rest) {
      more.textContent = rest;
      more.title = 'All connected AIs';
      more.setAttribute('aria-label', `${hidden} more. All connected AIs`);
    }
    // Words only when someone waits for them. They grow to the left, so no icon moves.
    const words = gist.is === 'ask' ? `${gist.who} ${gist.what}` : '';
    if (says.textContent !== words) fill(says, words ? [el('b', {}, gist.who), ` ${gist.what}`] : null);
    const row = [says, ...all.map((w) => icons.get(w.key)), more];
    if (row.some((n, i) => bar.children[i] !== n))
      row.forEach((n, i) => {
        if (bar.children[i] !== n) bar.insertBefore(n, bar.children[i] || null);
      });
    tagCards();
    markTabs();
    stand();
    if (open) shown?.();
    const is = JSON.stringify(x.connections.map((c) => [c.conn, c.name, c.kind]));
    if (is !== faces) {
      faces = is;
      desk.changed();
    }
  }

  /** Where the cards that wait for a computer stand in its line. It's told in guesses that change with the time, so while there's a line it's looked at every second. */
  function stand() {
    clearTimeout(beat);
    const cards = x.computers.flatMap((c) => (c.line || []).slice(1).map((k) => k.card)),
      is = JSON.stringify([
        cards.map((k) => [k, placeIn(x.computers, k, list.now())]),
        x.computers.map((c) => (c.line || []).map((k) => [k.id, k.got, k.begun, k.began])),
      ]);
    if (is !== lined) {
      lined = is;
      desk.lined();
    }
    if (!document.hidden && x.computers.some((c) => c.line?.length))
      beat = setTimeout(() => {
        stand();
        ticking?.();
      }, 1000);
  }
  const placeOf = (card) => (x ? placeIn(x.computers, card, list.now()) : '');

  /** A card's job on one of their computers, as stage.js takes it: null when none has it, undefined while that isn't known. began: by this device's clock. */
  function jobOf(card) {
    if (!x || x.lost) return undefined;
    for (const c of x.computers) {
      const k = c.line?.find((y) => y.card === card);
      if (k) return { on: c.name, got: !!k.got, begun: !!k.begun, began: k.began && k.began - list.now() + Date.now() };
    }
    return null;
  }

  /** A computer's name on the card it's answering. */
  function tagCards() {
    const now = new Set();
    for (const c of x.computers)
      for (const card of c.cards) {
        const node = desk.node(card),
          key = `${c.id} ${card}`;
        if (!node) continue;
        now.add(key);
        if (!tags.has(key))
          tags.set(
            key,
            el(
              'div',
              { class: 'machine-tag' },
              el('span', { class: 'who-face machine small', 'aria-hidden': 'true' }, icon('laptop')),
              el('span', {}, c.name),
            ),
          );
        if (tags.get(key).parentNode !== node) node.append(tags.get(key));
      }
    for (const [key, t] of tags)
      if (!now.has(key)) {
        t.remove();
        tags.delete(key);
      }
  }
  /** On another board's tab, or on what stands for a group that's folded: the AIs that are there. Past two, a number stands for the rest. */
  function markTabs() {
    for (const tab of desk.tabs().querySelectorAll('[data-board], [data-boards], [data-top]')) {
      const ids = (tab.dataset.boards || tab.dataset.board || tab.dataset.top)
        .split(' ')
        .filter((id) => id !== desk.here());
      const on = x.connections.filter((c) => !c.paused && c.at && ids.includes(c.at.board)),
        faces = on.slice(0, on.length > 2 ? 1 : 2),
        is = on.map((c) => c.conn).join(' '),
        had = tab.querySelector('.who-at');
      if ((had?.dataset.is || '') === is) continue;
      had?.remove();
      if (on.length)
        tab.querySelector('.tab-name').after(
          el(
            'span',
            {
              class: 'who-at',
              'data-is': is,
              title: `${on.map((c) => c.name).join(' and ')} ${on.length > 1 ? 'are' : 'is'} here`,
            },
            faces.map((c) => el('span', { class: 'who-face agent small' }, icon(FACES[c.kind] || FACES.other))),
            on.length > 2 ? el('span', { class: 'who-face agent small' }, `+${on.length - 1}`) : null,
          ),
        );
    }
  }

  // ---------- what a press opens ----------
  let ticking = null;
  /** look: only while the mouse is there. A press on the icon then keeps it open, and the next one closes it. */
  function press(key, look = false) {
    if (open === key && looking) return keep(true);
    if (open === key) return close();
    close();
    open = key;
    looking = look;
    pressed = icons.get(key);
    pressed.classList.toggle('looked', look);
    pressed.setAttribute('aria-expanded', 'true');
    const card = desk.card(),
      foot = el('div', { class: 'spend-foot who-foot' }),
      conn = x.connections.some((c) => c.conn === key);
    if (conn) {
      const row = list.row(key);
      let was = '';
      fill(
        card,
        el(
          'div',
          { class: 'ai-list', style: { '--accent': colourCss('teal') } },
          el('ul', { class: 'ai-rows' }, row.root),
        ),
        foot,
      );
      shown = () => {
        const c = x.connections.find((k) => k.conn === key);
        if (!c) return close();
        row.refresh(x);
        const at = c.at && desk.board(c.at.board) ? c.at : null,
          is = JSON.stringify(at);
        if (is !== was) {
          was = is;
          fill(
            foot,
            at ? goTo(at.board, at.card) : null,
            el(
              'button',
              {
                type: 'button',
                onclick: () => {
                  close();
                  list.all();
                },
              },
              'All AIs',
            ),
          );
        }
      };
    } else if (key === 'me') {
      const line = el('small', {});
      fill(card, el('div', { class: 'who-is' }, el('b', {}, 'You'), line), foot);
      shown = () => {
        const says = others().length ? `Also open on ${devices()}` : 'Only this page is open.';
        if (line.textContent !== says) line.textContent = says;
      };
    } else {
      const view = devicesView(
        h,
        {
          nameOf: desk.nameOf,
          now: list.now,
          ago,
          go: (k) => {
            const board = desk.has(k) ? desk.here() : desk.boardOf(k);
            return board
              ? () => {
                  close();
                  desk.go(board, k);
                }
              : null;
          },
        },
        () => keep(false),
      );
      fill(card, view.root);
      shown = () => view.refresh(x.computers);
      ticking = view.tick;
    }
    // The list hangs from its icon, so that the mouse gets there. The others keep to the corner.
    card.style.right =
      key === 'machines' ? `${Math.max(12, innerWidth - pressed.getBoundingClientRect().right)}px` : '';
    shown();
    card.hidden = false;
    card.setAttribute('aria-label', pressed.getAttribute('aria-label'));
    card.onkeydown = (e) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        close();
        focus();
      }
    };
    if (!look) (card.querySelector('button') || pressed).focus({ preventScroll: true });
  }
  /** It stays open without the mouse from now on. */
  function keep(focus) {
    looking = false;
    pressed.classList.remove('looked');
    if (focus) (desk.card().querySelector('button') || pressed).focus({ preventScroll: true });
  }
  function close() {
    if (!open) return;
    icons.get(open)?.setAttribute('aria-expanded', 'false');
    icons.get(open)?.classList.remove('looked');
    open = '';
    looking = false;
    shown = ticking = null;
    desk.card().hidden = true;
  }
  /** Back to the icon that was pressed. */
  function focus() {
    (pressed?.isConnected ? pressed : more.hidden ? desk.bar().querySelector('button') : more)?.focus();
  }
  /** What stands for an AI on a card it's working on. */
  const face = (conn) => {
    if (conn === 'agent') return { name: 'Claude Code', icon: FACES.code }; // ours, in a card's Work chat (src/agents/agent.js)
    const c = x?.connections.find((k) => k.conn === conn);
    return c ? { name: c.name, icon: FACES[c.kind] || FACES.other } : null;
  };
  return { show, close, focus, face, cardsJobs: { placeOf, jobOf } };
}
