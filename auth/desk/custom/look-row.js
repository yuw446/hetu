// The row under a card that offers a look (hetu.look): what it would change, "Use in all of Hetu", and the way back. The desk draws it, in Hetu's
// own look whatever is in use (data-own-look), and the card's code can neither press it nor tell what was pressed.
import { changesIn, cleanLook, LOOK_COLOURS, MAX_OFFER, ownNames, readable, sameLook } from './looks.js';

const SOON = 250,
  SETTLE = 600;
/** Whether a press on a row that code brought about counts: a real one, on a row that hasn't moved or changed for a moment. anew(): it changed just now. */
export function settledRow(root, clock = () => performance.now()) {
  let place = '',
    since = 0;
  const moved = () => {
    const r = root.getBoundingClientRect(),
      now = [r.left, r.top, r.width].map(Math.round).join();
    if (now !== place) {
      place = now;
      since = clock();
    }
  };
  return {
    moved,
    anew: () => {
      since = clock();
    },
    takes: (e) => {
      moved();
      return e.isTrusted && clock() - since > SETTLE;
    },
  };
}
/** el: the desk's. look: { now(), use(card, look) → what went wrong or '' }. root: where the row goes. card: its id. changed(): its height may be other. */
export function makeLookRow({ el, fill }, { look, root, card, given = () => false, clock = () => performance.now() }) {
  const settled = settledRow(root, clock);
  let offer = null,
    there = false,
    timer = 0,
    watch = 0,
    busy = false,
    wrong = '';
  const says = el('span', { class: 'look-says', role: 'status' }),
    does = el('span', { class: 'look-does' }),
    more = el('div', { class: 'look-more' });
  const row = el('div', { class: 'made-look card-root', 'data-own-look': '' }, says, does, more);
  const ready = (e) => !busy && settled.takes(e);
  async function use(next) {
    busy = true;
    wrong = '';
    draw();
    wrong = await look.use(card, next);
    busy = false;
    draw();
  }
  const button = (words, next, kind = '') =>
    el(
      'button',
      {
        type: 'button',
        class: kind || null,
        disabled: busy || null,
        onclick: (e) => {
          if (ready(e)) use(next);
        },
      },
      words,
    );
  const many = (n, one) => `${n} ${one}${n === 1 ? '' : 's'}`;
  function draw() {
    const now = look.now(),
      mine = !!offer && sameLook(now, offer),
      focused = root.contains(document.activeElement);
    const { look: shown, stronger } = readable(offer),
      names = ownNames(offer),
      n = changesIn(offer);
    const side = (k, s, i) => shown[s][k] || LOOK_COLOURS[k][i];
    const spots = offer
      ? Object.keys(LOOK_COLOURS)
          .filter((k) => offer.light[k] || offer.dark[k])
          .slice(0, 5)
          .map((k) => {
            const s = el('i', { class: 'look-spot', 'aria-hidden': 'true' });
            s.style.background = `light-dark(${side(k, 'light', 0)}, ${side(k, 'dark', 1)})`;
            return s;
          })
      : [];
    fill(
      says,
      mine
        ? 'In use in all of Hetu'
        : offer
          ? many(n, 'change')
          : now
            ? 'All of Hetu has a look of yours'
            : 'Nothing changed yet',
      spots,
    );
    fill(
      does,
      now ? button('Back to Hetu’s own', null) : null,
      mine
        ? null
        : el(
            'span',
            {},
            (() => {
              const b = button(now ? 'Use the changes' : 'Use in all of Hetu', offer, 'look-use');
              b.disabled = busy || !offer;
              return b;
            })(),
          ),
    );
    fill(
      more,
      wrong ? el('p', { class: 'bad' }, wrong) : null,
      stronger
        ? el(
            'p',
            {},
            `${many(stronger, 'colour')} ${stronger === 1 ? 'is' : 'are'} made stronger, so words stay readable.`,
          )
        : null,
      offer && given() ? el('p', {}, 'This card’s code came from someone else.') : null,
      names.length
        ? el(
            'details',
            {},
            el('summary', {}, `${many(names.length, 'name')} of its own`),
            el('p', {}, names.map((x) => `“${x}”`).join(', ')),
          )
        : null,
    );
    more.hidden = !more.childNodes.length;
    if (focused && !root.contains(document.activeElement))
      does.querySelector('button:not(:disabled)')?.focus({ preventScroll: true });
  }
  function read(text) {
    let next = null;
    try {
      next = cleanLook(JSON.parse(text));
    } catch {
      /* not a look */
    }
    if (there && sameLook(next, offer)) return;
    offer = next;
    there = true;
    wrong = '';
    settled.anew();
    if (row.parentNode !== root) root.append(row);
    root.hidden = false;
    watch ||= setInterval(() => (root.isConnected ? settled.moved() : end()), SOON);
    draw();
  }
  const end = () => {
    clearInterval(watch);
    watch = 0;
    clearTimeout(timer);
    timer = 0;
  };
  let last = null;
  return {
    /** Something the card's code sent. Only the last one in a while is looked at. */
    take(text) {
      if (typeof text !== 'string' || text.length > MAX_OFFER) return false;
      last = text;
      timer ||= setTimeout(
        () => {
          timer = 0;
          read(last);
        },
        there ? SOON : 0,
      );
      return true;
    },
    draw() {
      if (there) draw();
    },
    clear() {
      end();
      offer = null;
      there = false;
      wrong = '';
      row.remove();
      root.hidden = true;
    },
  };
}
