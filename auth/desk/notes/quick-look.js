// A quick view of what a link leads to, beside it, while the mouse rests on it: a note's text, a card as it looks now, a board from above, an item with
// its photo. It's for looking only. A press on the link does what it always did. A finger has no resting, so it holds a link whose press would leave the page they're on.
// Links to other sites have none: Hetu would have to ask those sites for it.
import { goWith } from '../cards/dress.js';
import { WIDEST } from '../cards/frozen.js';
import { boardMap, drawing } from '../boards/map.js';
import { render } from './markdown.js';
import { fadeAway } from '../shared/fading.js';

const REST = 350,
  HOLD = 400,
  LEAVE = 250,
  PATIENCE = 1500, // ms for a picture, a photo or a text that isn't here yet. After that the view opens without it
  FRESH = 15_000,
  LETTERS = 900, // of a text: more than fits
  CORDS = 60, // cards on a board, above which its map leaves out the cords, which take long to lay
  MANY = 4;

const soon = (work) =>
  Promise.race([
    Promise.resolve(work).catch(() => null),
    new Promise((go) => {
      setTimeout(go, PATIENCE, null);
    }),
  ]);
/** The beginning of a text, up to the end of a line. */
export function startOf(text, most = LETTERS) {
  const t = String(text || '')
    .replace(/\[\[([^[\]]*)\]\]/g, '$1')
    .trim();
  if (t.length <= most) return t;
  const end = t.lastIndexOf('\n', most);
  return t.slice(0, end > most / 3 ? end : most).trimEnd();
}

/**
 * h: the desk's helpers. desk: { place(id): a card on any board, as { pane, board }, or null; board(id): that board, or null; look(pane): { title, icon, accent };
 * closed(id): whether it's a sensitive card, or shown on one, so that it's seen only in its own place; picture(pane): how a card looks, as an image's address, or '', as for a stack;
 * photo(id): the same of an item in Invento }.
 */
export function makeQuickLook({ el, fill, icon }, desk) {
  let open = null;
  let had = null; // { id, at, view } of a thing out of the graph, which can take a moment to answer. Notes and cards are looked at each time, so they show as they are

  // ---------- what's shown of each kind: { pic, text, page }, any of them ----------
  async function note(id) {
    const r = await fetch(`/desk/api/notes/${id}`, { signal: AbortSignal.timeout(PATIENCE) });
    if (!r.ok) return null;
    const body = startOf((await r.json()).note?.body);
    // A picture in the note shows. Any other file is its name.
    return body
      ? {
          page: render(body, {
            onFile: (f) =>
              f.shown ? el('img', { src: f.href.split('#')[0], alt: '' }) : document.createTextNode(f.name),
          }),
        }
      : { text: 'Nothing is written in it yet.' };
  }
  function map(board, lit = '') {
    const { layout, name } = board;
    if (!layout.panes.length) return null;
    const svg = boardMap(
      drawing(layout.panes.length > CORDS ? { ...layout, cables: [] } : layout, desk.look),
      `The board ${name} from above`,
    );
    for (const g of svg.querySelectorAll('[data-id]')) g.classList.toggle('lit', g.dataset.id === lit);
    svg.classList.toggle('one', !!lit && !!svg.querySelector('.lit'));
    return svg;
  }
  /** most: dots a side. A picture that's larger isn't unpacked, and there's none. */
  async function image(src, cls, most = Infinity) {
    if (!src) return null;
    const img = el('img', { alt: '', draggable: 'false', class: cls });
    await new Promise((go, no) => {
      img.onload = go;
      img.onerror = no;
      img.src = src;
    });
    if (Math.max(img.naturalWidth, img.naturalHeight) > most) return null;
    await img.decode();
    return img;
  }
  async function card(id, about) {
    const at = desk.place(id);
    if (!at) return null;
    const { pane, board } = at;
    if (pane.app === 'note' && pane.piece) return note(pane.piece);
    const pic = await (
      pane.app === 'item' ? image(await desk.photo(pane.item), 'whole') : image(await desk.picture(pane), '', WIDEST)
    ).catch(() => null);
    return { pic: pic || map(board, pane.id), text: about };
  }
  /** x: the thing, as words.js has it. says(): its own words, where the graph has them. plain: no picture of how it is now, since the link is kept on how it was. */
  async function find(x, says, plain) {
    const [app, kind, id] = x.id.split(':');
    if (desk.closed(x.id)) return { shut: true };
    if (app === 'pieces') return note(id);
    if (app === 'desk' && kind === 'card') return plain ? { text: x.says } : card(id, x.says);
    if (app === 'desk') return { pic: map(desk.board(id)) };
    const [text, pic] = await Promise.all([
      soon(says?.(x)),
      kind === 'item' ? soon(Promise.resolve(desk.photo(id)).then((src) => image(src, 'whole'))) : null,
    ]);
    return { text, pic };
  }
  async function viewOf(x, says, plain) {
    if (had?.id === x.id && Date.now() - had.at < FRESH && !desk.closed(x.id)) return had.view;
    const view = await soon(find(x, says, plain));
    if (view && !/^(desk|pieces):/.test(x.id)) had = { id: x.id, at: Date.now(), view };
    return view;
  }
  function inside(view) {
    if (!view) return null;
    if (view.shut)
      return el('p', { class: 'quick-shut' }, icon('lock'), 'A sensitive card. It’s shown only in its place.');
    const text = view.page ? view.page.cloneNode(true) : startOf(view.text);
    return [
      view.pic ? el('div', { class: 'quick-pic' }, view.pic) : null,
      text ? el('div', { class: `quick-text${view.page ? ' notes-view' : ''}` }, text) : null,
    ];
  }

  // ---------- the view itself ----------
  function show(node, { things, what, foot }, view, stands) {
    open?.shut();
    const x = things[0],
      root = el('div', { class: 'dress card-root words-peek quick', role: 'group', 'aria-label': `About ${x.label}` });
    let going = 0;
    const mine = (open = {
      node,
      shut() {
        clearTimeout(going);
        fadeAway(root);
        removeEventListener('pointerdown', away, true);
        removeEventListener('keydown', key, true);
        if (open === mine) open = null;
      },
      stay: () => clearTimeout(going),
      leave() {
        clearTimeout(going);
        going = setTimeout(mine.shut, LEAVE);
      },
    });
    const away = (e) => {
        if (!root.contains(e.target)) mine.shut();
      },
      key = (e) => {
        if (e.key === 'Escape') mine.shut();
      };
    const head = (t) =>
      el(
        'p',
        { class: 'words-head-line', ...(t.accent ? { style: { '--accent': t.accent } } : {}) },
        icon(t.icon),
        el('b', {}, t.label),
        el('small', {}, what(t)),
      );
    const bottom = el('div', {}),
      put = (now) => fill(bottom, now ? foot.draw(now, mine.shut, async () => put(await foot.ask())) : null);
    put(stands);
    fill(
      root,
      things.slice(0, MANY).map(head),
      things.length > MANY ? el('p', { class: 'quick-more' }, `And ${things.length - MANY} more by this name.`) : null,
      el('div', { class: 'quick-in', inert: '' }, inside(view)),
      bottom,
    );
    root.addEventListener('pointerenter', mine.stay);
    root.addEventListener('pointerleave', (e) => {
      if (e.pointerType === 'mouse') mine.leave();
    });
    addEventListener('pointerdown', away, true);
    addEventListener('keydown', key, true);
    document.body.append(root);
    const text = root.querySelector('.quick-text');
    text?.classList.toggle('more', text.scrollHeight > text.clientHeight + 1);
    // Under the link, or over it for as long as it's open when there's no room, so it never changes sides. Over it, it's held by its foot.
    let over = null;
    goWith(root, node, (at) => {
      over ??= at.bottom + 6 + root.offsetHeight > innerHeight - 8 && at.top > innerHeight - at.bottom;
      const c = root.style;
      c.left = `${Math.max(8, Math.min(innerWidth - root.offsetWidth - 8, at.left - 12))}px`;
      c.top = over ? 'auto' : `${at.bottom + 6}px`;
      c.bottom = over ? `${innerHeight - at.top + 6}px` : 'auto';
    });
  }

  /**
   * Show it for this link from now on. of(): { things: what it leads to, as { id, label, icon, accent, says }, what(thing): what each is, in a line, says(thing): its own words,
   * foot: { ask(): how the link stands, draw(that, shut, again) }, plain }, or null for nothing. hold: a finger that stays on it opens it too.
   * Answers { first(event) }, for a link that the mouse or a finger is on already.
   */
  function over(node, of, { hold = false } = {}) {
    let timer = 0,
      turn = 0,
      held = false,
      down = null;
    const come = async (still, wait) => {
      const mine = ++turn,
        x = of();
      if (!x?.things.length) return;
      const [view, stands] = await Promise.all([
        x.things.length === 1 ? viewOf(x.things[0], x.says, !!x.plain) : null,
        x.foot ? soon(x.foot.ask()) : null,
        new Promise((go) => {
          setTimeout(go, wait);
        }),
      ]);
      if (mine !== turn || !node.isConnected || !still() || document.querySelector('.words-pop')) return;
      show(node, x, view, stands);
    };
    const enter = (e) => {
      if (e.pointerType !== 'mouse' || e.buttons) return;
      if (open?.node === node) return open.stay();
      clearTimeout(timer);
      // It looks for it a little before it opens, not for each link the mouse only crosses.
      timer = setTimeout(come, REST / 2, () => node.matches(':hover'), REST / 2);
    };
    node.addEventListener('pointerenter', enter);
    node.addEventListener('pointerleave', (e) => {
      if (e.pointerType !== 'mouse') return;
      clearTimeout(timer);
      turn++;
      open?.leave();
    });
    if (hold) {
      let at = null;
      const end = () => {
        clearTimeout(timer);
        at = null;
      };
      down = (e) => {
        held = false;
        if (e.pointerType === 'mouse' || !e.isPrimary) return;
        at = { x: e.clientX, y: e.clientY };
        clearTimeout(timer);
        timer = setTimeout(() => {
          held = true;
          come(() => true, 0);
        }, HOLD);
      };
      node.addEventListener('pointerdown', down);
      node.addEventListener('pointermove', (e) => {
        if (at && Math.hypot(e.clientX - at.x, e.clientY - at.y) > 8) end();
      });
      node.addEventListener('pointerup', end);
      node.addEventListener('pointercancel', end);
      // Letting go isn't a press on the link, and Android's own menu stays away.
      node.addEventListener('contextmenu', (e) => {
        if (!held) return;
        e.preventDefault();
        e.stopPropagation();
      });
      node.addEventListener(
        'click',
        (e) => {
          if (!held) return;
          held = false;
          e.preventDefault();
          e.stopImmediatePropagation();
        },
        true,
      );
    }
    return { first: (e) => (e.type === 'pointerdown' ? down?.(e) : enter(e)) };
  }
  return { over, shut: () => open?.shut() };
}
