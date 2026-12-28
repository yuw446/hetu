// A frozen card: a picture of how it was, with a notice over it that says so (the rules are in frozen-rules.js). What it was made of is out of the page,
// so it costs no more than a picture does. The server keeps the picture (src/cards/frozen.js), so it's there on another device too.
import { api } from '../shared/api.js';
import { ownId } from '../boards/nest.js';
import { stillLook } from './still-look.js';

const PIECE = 48 * 1024,
  MOST = 1_500_000,
  PATIENCE = 3000; // as in src/cards/frozen.js; ms that one picture may take
/** Dots a side, as stillLook makes. A card's own code can answer with a small file that unpacks to far more, so whoever shows one looks at its size first. */
export const WIDEST = 4096;
const RASTER = /^data:image\/(webp|png|jpeg);base64,[A-Za-z0-9+/=]+$/;
/**
 * What a card gave as its picture, if it's one. own: the desk drew it, so it may be a drawing (SVG) too. A custom card's page is its author's, so its word isn't
 * taken for it, and never a drawing: a few lines of one can take for ever to show, which would stop the desk each time the board is opened.
 */
export const safeStill = (x, own = false) =>
  typeof x === 'string' &&
  x.length <= MOST * 1.4 &&
  (RASTER.test(x) || (own && x.startsWith('<svg ') && x.endsWith('</svg>')))
    ? x
    : '';
/** Its address for an <img>. Nothing in an SVG runs or loads there. */
const srcOf = (x) => (x.startsWith('<svg ') ? `data:image/svg+xml;charset=utf-8,${encodeURIComponent(x)}` : x);
/** The day it was frozen, as short as it can be. */
export function dayOf(at, now = new Date()) {
  const d = new Date(at),
    same = (a, b) => a.toDateString() === b.toDateString();
  if (same(d, now)) return 'today';
  return d.toLocaleDateString([], {
    month: 'short',
    day: 'numeric',
    ...(d.getFullYear() === now.getFullYear() ? {} : { year: 'numeric' }),
  });
}
/** What stands around a card and hides it, or is only for now: not in its picture. */
const BARE = ['collapsed', 'tucked', 'windowed', 'past', 'past-in', 'settling', 'behind', 'leaving', 'xray-mapped'];

/** h: the desk's helpers. iconFor(pane): its icon. sealed(id, text, options): the picture a custom card's own page draws. kept: whether the server can keep one. unfreeze(id). plain(): only icons, no pictures (safe mode). ask: the way to the server. */
export function makeFrozen(h, { iconFor, sealed, kept, unfreeze, plain = () => false, ask = api }) {
  const { el, icon } = h,
    had = new Map(); // card → { at, still }: those taken in this page, until it's loaded again

  /** A picture of this card as it is now, or '' when there can't be one: another site's page in it, or it isn't drawn yet. missed(list): what isn't in it as it should be, and left(element): what to leave out of one of Hetu's own (still-look.js). */
  async function take(p, node, missed = null, left = null) {
    const body = node?.querySelector(':scope > .pane-body'),
      inside = body?.firstElementChild;
    if (!inside || inside.matches('.pane-wait')) return '';
    const w = Math.round(body.offsetWidth) || p.w - 2,
      scale = Math.min(2, Math.max(1, devicePixelRatio || 1)),
      high = Math.round(body.offsetHeight) || p.h - 42,
      opts = { w, h: high, scale, most: MOST, bare: BARE, tell: !!missed, left };
    const work =
      p.app === 'made'
        ? sealed(p.id, stillLook.toString(), { scale, most: MOST, tell: !!missed })
        : body.querySelector('iframe')
          ? ''
          : stillLook(inside, opts);
    try {
      const got = await Promise.race([work, new Promise((go) => setTimeout(go, PATIENCE, ''))]),
        told = !!missed && typeof got === 'object';
      if (told && Array.isArray(got?.lost)) missed(got.lost.slice(0, 9));
      return safeStill(told ? got?.picture : got, p.app !== 'made');
    } catch (e) {
      console.warn('frozen', e);
      return '';
    }
  }
  /** Keep it: here at once, and on the server for the next time. */
  async function keep(id, at, still) {
    had.set(id, { at, still });
    if (!still || !kept()) return;
    const blob = still.startsWith('<svg ')
      ? new Blob([still])
      : new Blob([Uint8Array.from(atob(still.slice(still.indexOf(',') + 1)), (c) => c.charCodeAt(0))]);
    for (let from = 0; from < blob.size; from += PIECE)
      for (let n = 0; ; n++) {
        const r = await ask(`/desk/api/frozen/${ownId(id)}?at=${at}&from=${from}&of=${blob.size}`, {
          method: 'PUT',
          body: blob.slice(from, from + PIECE),
        }).catch(() => null);
        if (r?.ok) break;
        if (n >= 3 || (r && r.status !== 429 && r.status < 500)) return; // without one it has a plain face the next time
        await new Promise((next) => setTimeout(next, 700 * (n + 1)));
      }
  }
  async function bring(p) {
    if (plain()) return '';
    const mine = had.get(p.id);
    if (mine?.at === p.frozen) return srcOf(mine.still || '');
    if (!kept()) return '';
    const at = `/desk/api/frozen/${ownId(p.id)}?at=${p.frozen}`,
      r = await ask(at).catch(() => null);
    if (!r?.ok) return '';
    if ((r.headers.get('content-type') || '').startsWith('image/')) {
      await r.body?.cancel();
      return at;
    }
    return srcOf(safeStill(await r.text(), p.app !== 'made'));
  }
  /** How a card looks, for a quick view of it: as it was frozen, or as it is now, where it's drawn. An address for an <img>, or ''. */
  const picture = async (p, node) =>
    plain() ? '' : p.frozen ? bring(p) : node && !p.collapsed ? srcOf(await take(p, node)) : '';
  function view(p) {
    const face = el('div', { class: 'frozen-plain', 'aria-hidden': 'true' }, icon(iconFor(p))),
      root = el(
        'div',
        { class: 'card-root frozen-card' },
        face,
        el(
          'div',
          { class: 'frozen-note' },
          icon('freeze'),
          el('span', {}, `Frozen ${dayOf(p.frozen)}`),
          el('button', { type: 'button', 'data-use': '', onclick: () => unfreeze(p.id) }, 'Unfreeze'),
        ),
      );
    bring(p).then((src) => {
      if (src) {
        const img = el('img', {
          class: 'frozen-still',
          alt: '',
          draggable: 'false',
          decoding: 'async',
          onload: () => {
            if (Math.max(img.naturalWidth, img.naturalHeight) <= WIDEST) face.replaceWith(img);
          },
        });
        img.src = src;
      }
    });
    return root;
  }
  return {
    take,
    keep,
    picture,
    view,
    forget: (ids) => {
      for (const id of had.keys()) if (!ids.has(id)) had.delete(id);
    },
  };
}
