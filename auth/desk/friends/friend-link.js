// A friend's own link in the window of "Share live…": the address with Copy and Share, and its QR code as a picture that can be scanned off the screen or saved.
// It's asked for only while the window is open. It lets nobody in without the code that Hetu emails to that friend.
// Beside them there may be one link with a key in it (ANYONE), which opens it for whoever has it.
import { qrOf } from '../settings/qr.js';
import { icon, setIcon } from '../shared/icons.js';

/** Stands for whoever has the link with the key, where a friend's address would. */
export const ANYONE = 'anyone';
const EDGE = 4, // the empty squares round it that a camera needs
  DOT = 16;
/** The QR code as a PNG, black on white whatever the theme. */
function pictureOf(text) {
  const rows = qrOf(text),
    canvas = document.createElement('canvas'),
    pen = canvas.getContext('2d');
  canvas.width = canvas.height = (rows.length + 2 * EDGE) * DOT;
  pen.fillStyle = '#fff';
  pen.fillRect(0, 0, canvas.width, canvas.height);
  pen.fillStyle = '#000';
  rows.forEach((row, y) =>
    row.forEach((dark, x) => dark && pen.fillRect((x + EDGE) * DOT, (y + EDGE) * DOT, DOT, DOT)),
  );
  return canvas.toDataURL('image/png');
}

/** call(path, body): ask Hetu. wrong(text): say what went wrong. */
export function linkPanel({ el, info, fill, iconButton }, { call, wrong }) {
  const root = el('section', { class: 'show-link', 'aria-label': 'Their link' });
  let who = '', // whose link it is
    drawn = null,
    links = new Map(); // who → their link, as long as they're shown to

  const words = (url) =>
    who === ANYONE
      ? el(
          'div',
          { class: 'show-words show-more' },
          el(
            'p',
            {},
            el('b', { class: 'show-key' }, url.split('#key=')[1]),
            `Whoever has the link or types this key at ${new URL(url).host} can watch.`,
          ),
          info(
            'show-key',
            'About the key',
            'That goes for a friend you took off too, until this ends or you untick it.',
          ),
        )
      : el('p', { class: 'show-words' }, el('b', {}, `Only for ${who}`), ' Hetu emails them a code to open it.');
  const waiting = (text) =>
    fill(
      root,
      el('div', { class: 'show-code' }, el('div', { class: 'show-qr none' }, icon('link')), el('p', {}, text)),
    );
  function show(url) {
    const field = el('input', {
        type: 'text',
        readonly: true,
        value: url,
        'aria-label': `Link for ${who}`,
        spellcheck: false,
      }),
      src = pictureOf(url),
      copy = iconButton('copy', 'Copy the link', async () => {
        try {
          await navigator.clipboard.writeText(url);
          setIcon(copy, 'check', 'Copied');
          setTimeout(() => setIcon(copy, 'copy', 'Copy the link'), 2000);
        } catch {
          field.select();
          wrong('The link couldn’t be copied by itself. It’s chosen now, so copy it from there.');
        }
      }),
      share = navigator.share
        ? iconButton('share', 'Share the link', () =>
            navigator.share({ url }).catch((e) => e.name !== 'AbortError' && wrong('The link couldn’t be shared.')),
          )
        : null;
    field.addEventListener('focus', () => field.select());
    fill(
      root,
      el('div', { class: 'show-at' }, field, copy, share),
      el(
        'div',
        { class: 'show-code' },
        el('img', { class: 'show-qr', src, alt: `QR code of the link for ${who}` }),
        el(
          'div',
          {},
          words(url),
          el(
            'a',
            { class: 'plain show-save', href: src, download: 'Hetu live QR code.png' },
            icon('download'),
            'Save picture',
          ),
        ),
      ),
    );
  }
  async function draw() {
    const mine = who;
    if (drawn === mine) return;
    drawn = mine;
    if (!mine) return waiting('Their link and QR code show here once it’s live.');
    if (!links.has(mine)) {
      const r = await call('link', mine === ANYONE ? { key: true } : { person: mine });
      if (r.ok) links.set(mine, r.link);
      if (mine !== who) return;
      if (!r.ok) {
        drawn = null; // the next look asks again
        return waiting(r.error || 'The link can’t be shown just now.');
      }
    }
    show(links.get(mine));
  }
  return {
    el: root,
    choose(x) {
      who = x;
      draw();
    },
    /** inside: who has a link now. Answers whose is shown. */
    about(inside) {
      links = new Map([...links].filter(([x]) => inside.includes(x)));
      if (!inside.includes(who)) who = inside[0] || '';
      draw();
      return who;
    },
  };
}
