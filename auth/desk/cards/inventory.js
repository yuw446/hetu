// The inventory cards (app 'inventory'): their own boxes and items, kept by Hetu for each person (src/cards/inventory.js). Four cards show parts of it, joined by
// cords: Boxes, where they pick one; My items, what's in it, where they pick one; One item, to change it (inventory-item.js); and Add an item (inventory-add.js).
// What's picked is this page's alone: it isn't on the board, so nobody else sees it and a copy of the board doesn't have it.
import { api } from '../shared/api.js';
import { addCard } from './inventory-add.js';
import { makeBring } from './inventory-bring.js';
import { boxesCard } from './inventory-boxes.js';
import { itemCard } from './inventory-item.js';
import { AT, LOOSE, boxTitle, countOf, photoAt, shown, titleOf } from './inventory-rules.js';
import { photoId, sendPieces, shrink, unread } from './photo.js';

const EVERY = 30_000,
  AGAIN = 8_000, // ms between looks, and after one that failed
  SOON = 600; // after the last letter
const PICKS = 'hetu-inventory-picks',
  PHONE = matchMedia('(max-width: 640px)');

/** h: the desk's helpers. pane(id), panes(), cables(): those of the open board. goTo(id): bring that card into view.
 *  hasInvento(): whether they may use the Invento app. */
export function makeInventory(h, { pane, panes, cables, goTo, hasInvento }) {
  const { el, fill, icon } = h,
    views = new Map(); // a card's id → { root, draw }
  let all = null, // { rev, boxes, items }, as the server last said
    trouble = '',
    timer = 0,
    asking = null,
    soon = 0;
  const unsent = new Map(); // 'item 5' or 'box 2' → the fields of it that they changed and aren't saved yet

  // ---------- the server ----------
  async function call(path, method = 'GET', body = null, more = {}) {
    try {
      const raw = body instanceof Blob,
        r = await api(`${AT}${path}`, {
          method,
          headers: body && !raw ? { 'content-type': 'application/json' } : {},
          body: raw || !body ? body : JSON.stringify(body),
          signal: AbortSignal.timeout(30_000),
          ...more,
        });
      return {
        error: 'That didn’t work. Try again in a moment.',
        ...(await r.json().catch(() => ({}))),
        ok: r.ok,
        code: r.status,
      };
    } catch {
      return { ok: false, code: 0, error: 'Hetu can’t be reached just now.' };
    }
  }
  const draw = () => {
    for (const v of views.values()) v.draw();
  };
  /** What an answer says of the whole inventory. An older one that comes later doesn't count. */
  function took(r) {
    if (r.ok) {
      trouble = '';
      if (r.items && r.rev >= (all?.rev ?? 0)) all = { rev: r.rev, boxes: r.boxes, items: r.items };
    } else trouble = r.error;
    draw();
    return r;
  }
  /** Those, with this one in its place, or without it: x is null. up: from the first made to the last. */
  const put = (some, id, x, up) => {
    const rest = some.filter((y) => y.id !== id);
    return x ? [...rest, x].sort((a, b) => (up ? a.id - b.id : b.id - a.id)) : rest;
  };
  /** What an answer says one change did (src/cards/inventory.js). When something else changed too, here or on another device, look at it all again. */
  async function did(r) {
    trouble = '';
    if (all && r.rev <= all.rev) return;
    if (all?.rev === r.was && (r.item !== undefined || r.box !== undefined))
      all = {
        rev: r.rev,
        boxes: r.box === undefined ? all.boxes : put(all.boxes, r.id, r.box, true),
        items: r.item === undefined ? all.items : put(all.items, r.id, r.item, false),
      };
    else {
      await asking;
      if (!(all?.rev >= r.rev)) await look();
    }
  }
  /** Look now. Those who ask meanwhile share one answer. */
  const look = () =>
    (asking ??= call(all ? `?since=${all.rev}` : '')
      .then(took)
      .finally(() => {
        asking = null;
        plan();
      }));
  const wanted = () => panes().some((p) => p.app === 'inventory');
  function plan() {
    clearTimeout(timer);
    if (wanted() && !document.hidden)
      timer = setTimeout(() => (unsent.size ? send() : look()), trouble || unsent.size ? AGAIN : EVERY);
  }
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden && wanted()) look();
    else clearTimeout(timer);
    if (document.hidden) sendAway();
  });
  function keep(ids) {
    for (const id of views.keys()) if (!ids.has(id)) views.delete(id);
    if (!wanted()) clearTimeout(timer);
  }
  /** One change. Answers { ok, id } or { error }. A refusal is the answer to that one change, so whoever asked says it. */
  async function change(b) {
    const r = await call('', 'POST', b);
    if (r.ok) await did(r);
    draw();
    plan();
    return r;
  }

  /** The items and the boxes, with what they just typed in them. */
  const typedIn = (kind, some = []) => some.map((x) => ({ ...x, ...unsent.get(`${kind} ${x.id}`) })),
    items = () => typedIn('item', all?.items),
    boxes = () => typedIn('box', all?.boxes);
  /** Change some fields of an 'item' or a 'box'. They're sent a moment after the last letter, and again until they get through. now: at once. */
  function set(kind, id, fields, now = false) {
    const key = `${kind} ${id}`;
    unsent.set(key, { ...unsent.get(key), ...fields });
    clearTimeout(soon);
    soon = setTimeout(send, now ? 0 : SOON);
    draw();
  }
  let sending = null;
  const send = () => (sending ??= sendAll().finally(() => (sending = null)));
  const full = new Set(); // those of them there's no room for: they wait here until there is
  /** Send one's fields. Answers whether the server had something to say of them, so that the next can go. */
  async function sendOne(key, more) {
    const fields = { ...unsent.get(key) },
      [kind, id] = key.split(' ');
    const r = await call('', 'POST', { do: `${kind}-set`, id: Number(id), ...fields }, more),
      left = unsent.get(key),
      refused = !r.ok && r.code >= 400 && r.code < 500 && ![401, 429].includes(r.code);
    if (r.ok) await did(r);
    else trouble = r.error;
    if (r.code === 507) full.add(key);
    else full.delete(key);
    if (left && (r.ok || refused)) {
      for (const k of Object.keys(fields)) if (left[k] === fields[k]) delete left[k]; // they may have typed on
      if (!Object.keys(left).length) unsent.delete(key);
    }
    draw();
    return r.ok || refused || r.code === 507;
  }
  async function sendAll() {
    clearTimeout(soon);
    for (const key of [...unsent.keys()]) if (unsent.has(key) && !(await sendOne(key))) break;
    if (unsent.size && !trouble) soon = setTimeout(send, SOON);
    plan();
  }
  /** The page is going away, maybe for good: all of it at once, in a way that goes on without the page. */
  function sendAway() {
    clearTimeout(soon);
    for (const key of [...unsent.keys()]) sendOne(key, { keepalive: true });
  }
  /** Remove an item or a box, once what they typed in it is kept, so that it comes back with it. */
  async function remove(kind, id) {
    const key = `${kind} ${id}`;
    await sending;
    if (unsent.has(key)) await send();
    if (unsent.has(key) && !full.has(key)) return { ok: false, error: trouble || 'Its last changes aren’t saved yet.' };
    const r = await change({ do: `${kind}-remove`, id });
    if (r.ok) unsent.delete(key);
    draw();
    return r;
  }

  /** A photo for an item: the good one, then the small one for lists, which can do without. Answers what went wrong, or ''. */
  async function sendPhoto(item, file, id = photoId()) {
    const big = await shrink(file, 1536, 1_000_000);
    if (!big) return unread(file);
    const no = await sendPieces(big, (piece, from) =>
      call(`/photos/${id}?item=${item}&from=${from}&of=${big.size}`, 'PUT', piece),
    );
    if (no) return no;
    const small = await shrink(big, 360, 40_000);
    if (small && small.size <= 48 * 1024) await sendPieces(small, (piece) => call(`/photos/${id}/small`, 'PUT', piece));
    await asking;
    await look();
    return '';
  }

  // ---------- what's picked ----------
  let picks = {};
  try {
    picks = JSON.parse(sessionStorage.getItem(PICKS)) || {};
  } catch {}
  function pick(card, what) {
    picks[card] = what;
    try {
      sessionStorage.setItem(PICKS, JSON.stringify(picks));
    } catch {}
    draw();
  }
  /** What the card plugged in there has picked: undefined when there's no such cord. */
  function into(card, inlet) {
    const c = cables().find((x) => x.to === card && x.in === inlet);
    return c && (picks[c.from] ?? null);
  }
  /** The box that's picked for a card, while it's still there: an id, LOOSE or null. */
  const boxInto = (card) => {
    const id = into(card, 'box') ?? null;
    return id === LOOSE || boxes().some((b) => b.id === id) ? id : null;
  };
  const boxOf = (id) => boxes().find((b) => b.id === id) || null;

  /** An item's first photo, small, or a box where there's none. Its place stays the same size either way. */
  function thumb(x, cls = 'inv-thumb') {
    const none = () => el('span', { class: 'items-none' }, icon('box'));
    return el(
      'span',
      { class: cls },
      x?.photos[0]
        ? el('img', {
            src: photoAt(x.photos[0], true),
            alt: '',
            loading: 'lazy',
            decoding: 'async',
            draggable: 'false',
            onerror: (e) => e.currentTarget.replaceWith(none()),
          })
        : none(),
    );
  }
  /** The line for what's wrong, with a way to try again. */
  function troubleLine() {
    const text = el('span'),
      root = el(
        'p',
        { class: 'card-said bad', role: 'status', hidden: true },
        text,
        el('button', { type: 'button', onclick: () => (unsent.size ? send() : look()) }, 'Try again'),
      );
    return {
      root,
      draw: () => {
        root.hidden = !trouble;
        text.textContent = trouble && unsent.size ? `Not saved yet: ${trouble}` : trouble;
      },
    };
  }

  // ---------- My items ----------
  function itemsCard(p) {
    const nodes = new Map(); // an item's id → its tile, kept so that nothing flickers
    const find = el('input', {
      type: 'search',
      'aria-label': 'Find an item',
      autocomplete: 'off',
      oninput: () => draw(),
    });
    find.addEventListener('keydown', (e) => e.stopPropagation());
    const grid = el('ul', { class: 'inv-grid' }),
      none = el('p', { class: 'card-empty' }),
      bad = troubleLine();
    const n = el('b'),
      unit = el('span'),
      sum = el('small');
    const root = el(
      'div',
      { class: 'card-root' },
      el('div', { class: 'card-look text inv-look' }, find, grid, none),
      bad.root,
      el('div', { class: 'card-bar' }, el('p', { class: 'card-figure' }, n, ' ', unit, sum)),
    );
    function tile(x) {
      const key = JSON.stringify([titleOf(x), x.qty, x.photos[0]]),
        had = nodes.get(x.id);
      if (had?.key === key) return had.node;
      const press = el(
        'button',
        {
          type: 'button',
          class: 'inv-tile',
          title: titleOf(x),
          onclick: () => {
            pick(p.id, x.id);
            const to = cables().find((c) => c.from === p.id && c.out === 'item')?.to;
            if (to && PHONE.matches && pane(to)) goTo(to);
          },
        },
        thumb(x),
        el('span', { class: 'inv-name' }, titleOf(x)),
        x.qty > 1 ? el('small', { 'aria-label': countOf(x.qty, 'piece') }, `×${x.qty.toLocaleString('en-US')}`) : null,
      );
      const node = el('li', {}, press);
      nodes.set(x.id, { key, node });
      return node;
    }
    function draw() {
      bad.draw();
      const box = boxInto(p.id),
        some = shown(items(), { box, typed: find.value }),
        focused = grid.contains(document.activeElement) && document.activeElement;
      const tiles = some.map(tile);
      if (tiles.length !== grid.children.length || tiles.some((t, i) => t !== grid.children[i])) {
        fill(grid, tiles);
        if (focused?.isConnected) focused.focus({ preventScroll: true });
      }
      for (const id of nodes.keys()) if (!all?.items.some((x) => x.id === id)) nodes.delete(id);
      for (const x of some) nodes.get(x.id).node.firstChild.setAttribute('aria-pressed', String(picks[p.id] === x.id));
      const b = boxOf(box);
      find.placeholder = b ? `Find in ${boxTitle(b)}` : 'Find by name, tag or note';
      grid.hidden = !some.length;
      none.hidden = !!some.length;
      none.textContent = !all
        ? trouble
          ? ''
          : 'Getting your items…'
        : find.value.trim()
          ? 'No item fits.'
          : box !== null
            ? 'Nothing in here yet.'
            : 'No items yet. The Add an item card makes one.';
      const pieces = some.reduce((s, x) => s + x.qty, 0);
      n.textContent = all ? some.length.toLocaleString('en-US') : '–';
      unit.textContent = some.length === 1 ? 'item' : 'items';
      sum.textContent = pieces > some.length ? countOf(pieces, 'piece') : '';
    }
    return { root, draw };
  }

  const kit = {
    h,
    thumb,
    troubleLine,
    items,
    boxes,
    ready: () => !!all,
    failed: () => !!trouble,
    waits: (id) => unsent.has(`item ${id}`),
    into,
    boxInto,
    change,
    set,
    remove,
    sendPhoto,
    draw,
    boxOf,
    pick,
    picked: (card) => picks[card],
    call,
    look,
  };
  kit.bring = makeBring(kit, hasInvento);
  const CARDS = {
    boxes: (p) => boxesCard(kit, p),
    items: itemsCard,
    item: (p) => itemCard(kit, p),
    add: (p) => addCard(kit, p),
  };
  function view(p) {
    const v = (CARDS[p.part] || itemsCard)(p);
    views.set(p.id, v);
    v.draw();
    if (!all) look();
    else plan();
    return v.root;
  }
  return { view, keep, show: draw };
}
