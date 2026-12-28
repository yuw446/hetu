// Items from Invento as cards: one item with its photo, or a list that can take in new items by itself. And the window to choose them in,
// by box, tag, name or hand. A board keeps only which items they are (items-rules.js). What they are comes from Invento by way of
// Hetu's graph (src/cards/items.js), about once a minute while such a card is open. The photos come straight from Invento, to whoever may see them there.
import { colourCss } from './dress.js';
import { MOST_PICKS, asText, fits, found, inOrder, isItemCard, itemsOf } from './items-rules.js';
import { fadeAway } from '../shared/fading.js';
import { showWindow, startIn } from '../shared/typing.js';

const EVERY = 60_000,
  AGAIN = 10_000; // ms between looks, and after one that failed
const time = (iso) => {
  const d = new Date(iso);
  return d.toDateString() === new Date().toDateString()
    ? d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })
    : d.toLocaleDateString([], { month: 'short', day: 'numeric' });
};
const day = (iso) => new Date(iso).toLocaleDateString([], { month: 'short', day: 'numeric' });
const pieces = (n) => (n === 1 ? 'piece' : 'pieces');

/** h: the desk's helpers. pane(id): that pane, if it's on the open board. panes(): all of them. name(id, text): call the card that. set(id, change): change a
 *  list's box, tags and picks. changed(): what some card gives out may be new.
 *  known(id, item, place): fill that place on an item's card with what they know about the item (garden.js). */
export function makeItems(h, { pane, panes, name, set, changed, known = () => {}, mentions = null }) {
  const { el, fill, icon, iconButton } = h,
    views = new Map(); // pane id → its card
  let shelf = null,
    trouble = '',
    timer = 0,
    asking = null; // shelf: { ok, at, boxes, items, gone }, as the server last said

  async function ask() {
    let r = null;
    try {
      const x = await fetch('/desk/api/items', { signal: AbortSignal.timeout(30_000) });
      if (x.ok) r = await x.json();
      else
        trouble = x.status === 401 ? 'You’ve been signed out. Sign in again in another tab.' : 'Hetu isn’t answering.';
    } catch {
      trouble = 'Hetu can’t be reached.';
    }
    const news = r && JSON.stringify([r.items, r.gone]) !== JSON.stringify([shelf?.items, shelf?.gone]);
    if (r) {
      shelf = r;
      trouble = '';
    }
    for (const v of views.values()) v.draw();
    if (r) names();
    if (news) changed();
  }
  /** Look now. Those who ask meanwhile share one answer. */
  const look = () =>
    (asking ??= ask().finally(() => {
      asking = null;
      plan();
    }));
  function plan() {
    clearTimeout(timer);
    if (wanted() && !document.hidden) timer = setTimeout(look, trouble ? AGAIN : EVERY);
  }
  const wanted = () => panes().some(isItemCard);
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden && wanted()) look();
    else clearTimeout(timer);
  });

  /** A card is called what it shows: the item, or the list's box and tags. */
  function titleOf(p) {
    if (p.app === 'item') return itemsOf(p, shelf)[0]?.name || p.title;
    const box = shelf.boxes.find((b) => b.id === p.box),
      of = box ? box.name || box.code : p.box ? p.title?.split(':')[0] : '';
    return [of, (p.tags || []).join(', ')].filter(Boolean).join(': ') || 'Items from Invento';
  }
  function names() {
    for (const p of panes())
      if (isItemCard(p)) {
        const t = titleOf(p)?.trim().slice(0, 300);
        if (t && t !== p.title) name(p.id, t);
      }
  }

  const textOf = (id) => {
    const p = pane(id);
    return shelf?.at && p ? asText(p, shelf) : undefined;
  };
  function keep(ids) {
    for (const id of views.keys()) if (!ids.has(id)) views.delete(id);
    if (!wanted()) clearTimeout(timer);
    else if (!shelf && !trouble) look();
  }

  /** A photo, or a box where there's none or it can't be seen here. */
  function photo(x, cls) {
    const none = () => el('span', { class: 'items-none' }, icon('box')),
      node = el('span', { class: cls });
    if (x?.photo)
      node.append(
        el('img', {
          src: x.photo,
          alt: '',
          loading: 'lazy',
          decoding: 'async',
          draggable: 'false',
          onerror: (e) => e.currentTarget.replaceWith(none()),
        }),
      );
    else node.append(none());
    return node;
  }
  /** Draw a photo again only when it's another one, so nothing flickers. */
  const swap = (node, x, cls) => {
    const key = x?.photo || '';
    if (node.dataset.photo === key) return node;
    const next = photo(x, cls);
    next.dataset.photo = key;
    node.replaceWith(next);
    return next;
  };
  const late = () => trouble || (shelf && !shelf.ok ? 'Invento isn’t answering.' : '');
  const lateLine = () => (late() && shelf?.at ? `${late()} This is from ${time(shelf.at)}.` : late());

  // ---------- one item ----------
  function itemView(p) {
    let pic = photo(null, 'items-pic');
    const title = el('p', { class: 'items-name' }),
      where = el('p', { class: 'items-where' }),
      notes = el('p', { class: 'items-notes' }),
      about = el('section', { class: 'items-known', hidden: true });
    const lookBox = el(
      'div',
      { class: 'card-look items-one' },
      pic,
      el('div', { class: 'items-facts' }, title, where, notes),
      about,
    );
    const pick = el(
      'button',
      {
        type: 'button',
        hidden: true,
        'data-set': '',
        'aria-haspopup': 'dialog',
        onclick: async () => {
          const r = pane(p.id) && (await choose({ single: true }));
          if (r) {
            set(p.id, { item: r.items[0].id });
            draw();
            names();
            changed();
          }
        },
      },
      'Choose an item',
    );
    const off = el('div', { class: 'card-off', hidden: true }, el('p'), pick),
      bad = el('p', { class: 'card-said', role: 'status', hidden: true });
    const qty = el('b'),
      unit = el('span'),
      figure = el('p', { class: 'card-figure' }, qty, ' ', unit),
      seen = el('p', { class: 'card-figure' }, el('span'));
    let url = '',
      of = null; // of: the item the thoughts on it are about
    const open = iconButton('open', 'Open in Invento', () => window.open(url, '_blank', 'noopener'));
    const said = mentions
      ? iconButton(
          'flow',
          'What mentions it',
          (e) => mentions(e.currentTarget, `invento:item:${(pane(p.id) || p).item}`),
          { 'aria-haspopup': 'dialog' },
        )
      : null;
    const root = el(
      'div',
      { class: 'card-root' },
      lookBox,
      off,
      bad,
      el('div', { class: 'card-bar' }, figure, seen, open, said),
    );
    function draw() {
      const now = pane(p.id) || p,
        x = shelf && itemsOf(now, shelf)[0],
        none = !x,
        unset = !now.item;
      pick.hidden = !unset;
      pick.disabled = !shelf?.at;
      root.classList.toggle('items-gone', !!x?.gone);
      if (now.item && of !== now.item) {
        of = now.item;
        known(p.id, of, about);
      }
      lookBox.hidden = none;
      off.hidden = !none;
      figure.hidden = none || !!x.gone;
      seen.hidden = !x?.gone;
      open.hidden = !x?.url || !!x.gone;
      if (said) said.hidden = none || !!x.gone;
      if (none) {
        off.firstChild.textContent =
          late() ||
          (unset
            ? 'This card shows one item from Invento.'
            : shelf
              ? 'This item isn’t in Invento any more. You can close the card.'
              : 'Getting it from Invento…');
        bad.hidden = true;
        return;
      }
      pic = swap(pic, x, 'items-pic');
      url = x.url;
      title.textContent = x.name;
      where.textContent = [x.box_name, ...x.tags].filter(Boolean).join(' · ') || 'In no box';
      notes.textContent = x.notes;
      qty.textContent = x.qty.toLocaleString('en-US');
      unit.textContent = pieces(x.qty);
      if (x.gone) seen.firstChild.textContent = `Last seen ${day(x.seen)}`;
      bad.textContent = x.gone ? 'No longer in Invento.' : lateLine();
      bad.classList.toggle('bad', !x.gone);
      bad.hidden = !bad.textContent;
    }
    return { root, draw };
  }

  // ---------- a list ----------
  function listView(p) {
    const list = el('ul', { class: 'items-list' }),
      none = el('p', { class: 'card-empty' }),
      bad = el('p', { class: 'card-said bad', role: 'status', hidden: true });
    const lookBox = el('div', { class: 'card-look text items-look' }, list, none);
    const count = el('b', {}, '–'),
      unit = el('span', {}, 'items'),
      sum = el('small');
    const tune = iconButton(
      'tune',
      'Choose what’s in it',
      async () => {
        const now = pane(p.id),
          r = now && (await choose({ list: now }));
        if (r) {
          set(p.id, r.list);
          draw();
          names();
          changed();
        }
      },
      { 'aria-haspopup': 'dialog', 'data-set': '' },
    );
    const root = el(
      'div',
      { class: 'card-root' },
      lookBox,
      bad,
      el('div', { class: 'card-bar' }, el('p', { class: 'card-figure' }, count, ' ', unit, sum), tune),
    );
    let drawn = '';
    function draw() {
      const now = pane(p.id) || p,
        all = shelf ? itemsOf(now, shelf) : [],
        here = all.filter((x) => !x.gone),
        n = here.reduce((a, x) => a + x.qty, 0),
        key = JSON.stringify(all);
      if (key !== drawn) {
        drawn = key;
        fill(list, all.map(row));
      }
      list.hidden = !all.length;
      none.hidden = !!all.length;
      none.textContent = !shelf
        ? late() || 'Getting them from Invento…'
        : now.follow
          ? 'Nothing here yet. What you add in Invento shows up by itself.'
          : 'Nothing here. Choose items with the button below.';
      count.textContent = shelf ? here.length.toLocaleString('en-US') : '–';
      unit.textContent = here.length === 1 ? 'item' : 'items';
      sum.textContent = here.length ? `${n.toLocaleString('en-US')} ${pieces(n)}` : '';
      bad.textContent = shelf ? lateLine() : '';
      bad.hidden = !bad.textContent;
      tune.disabled = !shelf;
    }
    const row = (x) =>
      el(
        'li',
        {},
        el(
          x.url && !x.gone ? 'a' : 'div',
          {
            class: `items-row${x.gone ? ' items-gone' : ''}`,
            ...(x.url && !x.gone
              ? { href: x.url, target: '_blank', rel: 'noopener', title: `${x.name}: open in Invento` }
              : { title: x.name }),
          },
          photo(x, 'items-thumb'),
          el(
            'span',
            { class: 'items-what' },
            el('span', {}, x.name),
            el('small', {}, x.gone ? `No longer in Invento. Last seen ${day(x.seen)}` : x.tags.join(' · ')),
          ),
          x.gone ? null : el('small', {}, x.qty.toLocaleString('en-US')),
        ),
      );
    return { root, draw };
  }
  function view(p) {
    const v = p.app === 'item' ? itemView(p) : listView(p);
    views.set(p.id, v);
    v.draw();
    if (!shelf) look();
    return v.root;
  }

  // ---------- the window to choose them in ----------
  /** single: just one item, for a card that has none yet. list: the list to change, or null for new cards. room: how many cards the board still takes. Answers { items: [{ id, name }] } for a card each, { list }, a list's own fields,
   *  or null when it was closed. */
  function choose({ list: old = null, single = false, room = single ? 1 : 0, restore = document.activeElement } = {}) {
    let one = !!old,
      on = new Set(),
      box = old?.box || '',
      typed = '',
      done = null;
    const tags = new Set(old?.tags || []);
    const boxes = el('select', {
      'aria-label': 'Box',
      onchange: () => {
        box = boxes.value;
        tags.clear();
        base(true);
      },
    });
    const find = el('input', {
      type: 'search',
      'aria-label': 'Find an item',
      autocomplete: 'off',
      oninput: () => {
        typed = find.value;
        rows();
      },
    });
    const chips = el('div', { class: 'items-chips', role: 'group', 'aria-label': 'Tags' }),
      list = el('ul', { class: 'items-list' }),
      none = el('p', { class: 'card-empty' });
    const all = el('input', {
        type: 'checkbox',
        onchange: () => {
          for (const x of shown())
            if (all.checked) on.add(x.id);
            else on.delete(x.id);
          rows();
        },
      }),
      count = el('span', { role: 'status' });
    const follow = el('input', { type: 'checkbox', checked: !old || old.follow || null, onchange: () => foot() }),
      newer = el('span'),
      auto = el('label', { class: 'items-auto' }, follow, newer);
    const ways = ['A card each', 'One list'].map((text, i) =>
      el(
        'button',
        {
          type: 'button',
          'aria-pressed': 'false',
          onclick: () => {
            one = !!i;
            foot();
          },
        },
        text,
      ),
    );
    const go = el('button', {
      type: 'button',
      class: 'card-go',
      onclick: () => {
        const mine = inBase(),
          picked = inOrder(mine.filter((x) => on.has(x.id)));
        done = one
          ? {
              list: {
                box: box || undefined,
                tags: tags.size ? [...tags] : undefined,
                follow: follow.checked || undefined,
                picks: follow.checked ? undefined : picked.map((x) => x.id),
                skips: follow.checked ? mine.filter((x) => !on.has(x.id)).map((x) => x.id) : undefined,
              },
            }
          : { items: picked };
        dialog.close();
      },
    });
    const wait = el('p', { class: 'items-wait', role: 'status' });
    const body = [
      el('div', { class: 'items-by' }, boxes, find),
      chips,
      el('div', { class: 'items-all', hidden: single || null }, el('label', {}, all, count), wait),
      el('div', { class: 'card-look text items-look' }, list, none),
      auto,
      el(
        'footer',
        { class: 'items-foot' },
        old || single ? null : el('div', { class: 'items-ways', role: 'group', 'aria-label': 'Add them as' }, ways),
        go,
      ),
    ];
    const dialog = el(
      'dialog',
      { class: 'connect items-choose', style: { '--accent': colourCss('violet') }, 'aria-labelledby': 'items-title' },
      el(
        'div',
        { class: 'card-root' },
        el(
          'header',
          {},
          el('h2', { id: 'items-title' }, 'Items from Invento'),
          iconButton('close', 'Close', () => dialog.close()),
        ),
        body,
      ),
    );

    const inBase = () => shelf.items.filter((x) => fits(x, { box, tags: [...tags] })),
      shown = () => inBase().filter((x) => found(x, typed));
    /** Another box or tag. fresh: everything in it is ticked. */
    function base(fresh) {
      if (fresh) on = new Set(single ? [] : inBase().map((x) => x.id));
      const counts = new Map(),
        within = shelf.items.filter((x) => fits(x, { box }));
      for (const x of within) for (const t of x.tags) counts.set(t, 0);
      for (const x of inBase()) for (const t of x.tags) counts.set(t, counts.get(t) + 1);
      for (const t of tags) if (!counts.has(t)) counts.set(t, 0);
      const focused = chips.contains(document.activeElement) && document.activeElement.dataset.tag;
      fill(
        chips,
        [...counts]
          .sort(([a], [b]) => a.localeCompare(b))
          .map(([t, n]) =>
            el(
              'button',
              {
                type: 'button',
                class: 'items-chip',
                'data-tag': t,
                'aria-pressed': String(tags.has(t)),
                disabled: (!n && !tags.has(t)) || null,
                onclick: () => {
                  if (!tags.delete(t)) tags.add(t);
                  base(true);
                },
              },
              t,
              ' ',
              el('small', {}, n),
            ),
          ),
      );
      if (focused) [...chips.children].find((c) => c.dataset.tag === focused)?.focus();
      chips.hidden = !counts.size;
      find.placeholder = box ? 'Find in this box' : 'Find an item';
      rows();
    }
    const nodes = new Map(); // an item's id → its row, kept so that a tick or a letter moves nothing
    function rows() {
      const now = inOrder(shown());
      fill(
        list,
        now.map((x) => {
          if (!nodes.has(x.id)) {
            const tick = el('input', {
              type: single ? 'radio' : 'checkbox',
              name: single ? 'one-item' : null,
              onchange: () => {
                if (single) on.clear();
                if (tick.checked) on.add(x.id);
                else on.delete(x.id);
                foot();
              },
            });
            nodes.set(x.id, {
              tick,
              node: el(
                'li',
                {},
                el(
                  'label',
                  { class: 'items-row' },
                  tick,
                  photo(x, 'items-thumb'),
                  el(
                    'span',
                    { class: 'items-what' },
                    el('span', { title: x.name }, x.name),
                    el('small', {}, x.tags.join(' · ')),
                  ),
                  el('small', {}, x.qty.toLocaleString('en-US')),
                ),
              ),
            });
          }
          const r = nodes.get(x.id);
          r.tick.checked = on.has(x.id);
          return r.node;
        }),
      );
      list.hidden = !now.length;
      none.hidden = !!now.length;
      none.textContent = shelf.items.length ? 'No item fits.' : 'There’s nothing in Invento yet.';
      foot();
    }
    function foot() {
      const mine = inBase(),
        n = mine.filter((x) => on.has(x.id)).length,
        seen = shown(),
        ticked = seen.filter((x) => on.has(x.id)).length,
        tagged = [...tags].map((t) => `“${t}”`).join(' and ');
      all.checked = !!seen.length && ticked === seen.length;
      all.indeterminate = ticked > 0 && ticked < seen.length;
      all.disabled = !seen.length;
      count.textContent = `${n} of ${mine.length}`;
      for (const [i, b] of ways.entries()) b.setAttribute('aria-pressed', String(one === !!i));
      auto.hidden = !one;
      newer.textContent = `Add new items${tagged ? ` tagged ${tagged}` : ''}${box ? ' in this box' : ''} by themselves`;
      const left = one && follow.checked ? mine.length - n : n,
        most = one ? MOST_PICKS : room,
        full = left > most;
      wait.textContent = !full
        ? ''
        : one
          ? `A list keeps at most ${MOST_PICKS} by hand.`
          : room
            ? `This board has room for ${room} more. One list fits them all.`
            : 'This board is full.';
      go.disabled = full || (!n && !(one && follow.checked));
      go.textContent = old
        ? 'Save'
        : single
          ? 'Show this item'
          : one
            ? 'Add the list'
            : n === 1
              ? 'Add 1 card'
              : `Add ${n} cards`;
    }
    function start() {
      if (box && !shelf.boxes.some((b) => b.id === box)) box = '';
      const held = new Map();
      for (const x of shelf.items) held.set(x.box, (held.get(x.box) || 0) + 1);
      if (!old)
        box = shelf.boxes.filter((b) => held.get(b.id)).sort((a, b) => held.get(b.id) - held.get(a.id))[0]?.id || '';
      fill(
        boxes,
        el('option', { value: '' }, 'Every box'),
        shelf.boxes.map((b) => el('option', { value: b.id }, [b.code, b.name].filter(Boolean).join(' '))),
      );
      boxes.value = box;
      if (old) {
        on = new Set(itemsOf(old, shelf).map((x) => x.id));
        base(false);
      } else base(true);
    }
    return new Promise((answer) => {
      let pressed = null;
      dialog.addEventListener('pointerdown', (e) => {
        pressed = e.target;
      });
      dialog.addEventListener('click', (e) => {
        if (e.target === dialog && pressed === dialog) dialog.close();
      });
      dialog.addEventListener('keydown', (e) => e.stopPropagation()); // the board has keys of its own
      dialog.addEventListener('close', () => {
        fadeAway(dialog);
        if (restore?.isConnected) restore.focus({ preventScroll: true });
        answer(done);
      });
      for (const n of [boxes, find, all, go, ...ways]) n.disabled = true;
      go.textContent = old ? 'Save' : single ? 'Show this item' : 'Add';
      none.textContent = 'Getting them from Invento…';
      auto.hidden = true;
      document.body.append(dialog);
      showWindow(dialog);
      look().then(() => {
        if (!dialog.open) return;
        if (!shelf?.at) {
          none.textContent = `${late() || 'Invento isn’t answering.'} Try again in a moment.`;
          return;
        }
        for (const n of [boxes, find, all, go, ...ways]) n.disabled = false;
        start();
        startIn(find, dialog);
      });
    });
  }
  const show = () => {
    for (const v of views.values()) v.draw();
  };
  /** The photo of an item, for a quick view of it, or ''. */
  const photoOf = async (id) => {
    if (!shelf) await look();
    return shelf?.items?.find((x) => x.id === id)?.photo || '';
  };
  return { view, show, textOf, keep, choose, photoOf, titleOf: (p) => (shelf ? titleOf(p) : p.title) };
}
