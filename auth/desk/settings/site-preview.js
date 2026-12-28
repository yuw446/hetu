// The preview in the window for websites (site.js): the page itself, running and clickable, at the size of a computer or a phone, before anything goes online.
// It takes the place of the window's middle; the address and the press stay at the foot. Hetu keeps the page for half an hour (src/cards/site-preview.js).
import { qrPicture } from './qr.js';
import { FAILED } from './site-ask.js';

const SIZES = { computer: [1280, 800], phone: [390, 844] };

/** body: the window's middle, hidden meanwhile. ask(to, look, more): asks Hetu to keep the page of that look (preview), or for a link to it (preview/link).
 *  button: opens the preview. stage: what shows it. at(look, off, warning): what the window knows now. off: nothing can be asked. warning: the one there, which stands here too. end(): the window closed. */
export function sitePreview({ el, fill, iconButton, body, ask }) {
  let look = null, // what the window shows now
    of = '', // the page in the frame, by its hash
    key = '', // what Hetu keeps it under
    care = null, // the window's warning
    size = matchMedia('(max-width: 700px)').matches ? 'phone' : 'computer',
    turn = 0;
  const button = el('button', { type: 'button', class: 'plain site-play', onclick: () => open() }, 'Preview the page'),
    room = el('div', { class: 'site-room' }),
    code = el('div', { class: 'site-code', hidden: true }),
    warn = el('div', { class: 'site-warn' }),
    ways = el(
      'button',
      { type: 'button', class: 'plain', hidden: true, 'aria-expanded': 'false', onclick: () => elsewhere(code.hidden) },
      'Open elsewhere',
    ),
    back = iconButton('back', 'Back to what goes out', () => close()),
    sizes = Object.keys(SIZES).map((s) =>
      el(
        'button',
        {
          type: 'button',
          'aria-pressed': String(s === size),
          onclick: () => {
            size = s;
            for (const b of sizes) b.setAttribute('aria-pressed', String(b.dataset.size === s));
            fit();
          },
          'data-size': s,
        },
        s === 'phone' ? 'Phone' : 'Computer',
      ),
    ),
    stage = el(
      'div',
      { class: 'site-stage', hidden: true },
      el(
        'div',
        { class: 'site-tools' },
        back,
        el('div', { class: 'site-kind', role: 'group', 'aria-label': 'Size of the page' }, ...sizes),
        ways,
      ),
      warn,
      room,
      code,
    );

  /** The page at its real size, made smaller to fit. */
  function fit() {
    const frame = room.querySelector('iframe');
    if (!frame) return;
    const [w, h] = SIZES[size],
      k = Math.min(1, room.clientWidth / w, room.clientHeight / h);
    Object.assign(frame.style, {
      width: `${w}px`,
      height: `${h}px`,
      left: `${(room.clientWidth - w * k) / 2}px`,
      top: `${(room.clientHeight - h * k) / 2}px`,
      transform: `scale(${k})`,
    });
  }
  const watch = new ResizeObserver(fit);
  watch.observe(room);

  /** A link for a tab or a phone. Hetu makes it only now: until then nothing leads to the page from outside. */
  async function elsewhere(on) {
    code.hidden = !on;
    ways.setAttribute('aria-expanded', String(on));
    fill(code);
    if (!on) return;
    const mine = turn;
    fill(code, el('p', { role: 'status' }, 'Making a link…'));
    const r = await ask('preview/link', look || {}, { key });
    if (mine !== turn || code.hidden) return;
    if (!r.ok) return fill(code, el('p', { role: 'status' }, r.error || FAILED));
    const picture = el('div', {});
    picture.innerHTML = qrPicture(r.link, 'QR code of the preview');
    fill(
      code,
      el('a', { class: 'plain', href: r.link, target: '_blank', rel: 'noopener noreferrer' }, 'Open in a tab'),
      picture,
      el('p', {}, 'Or point your phone’s camera at this.'),
      care?.cloneNode(true) || null,
      el('p', {}, 'The link works for 30 minutes, for whoever has it. The page isn’t online.'),
    );
  }
  /** Without a page: none yet, or one that no longer fits what the window shows. */
  const empty = (...says) => {
    key = '';
    ways.hidden = true;
    elsewhere(false);
    fill(room, el('p', { role: 'status' }, ...says));
  };
  async function load() {
    const mine = ++turn,
      now = look;
    of = now.hash;
    empty('Getting the page…');
    const r = await ask('preview', now);
    if (mine !== turn) return;
    if (!r.ok) {
      of = '';
      empty(
        r.error || FAILED,
        ' ',
        el('button', { type: 'button', class: 'plain site-again', onclick: () => look?.hash && load() }, 'Try again'),
      );
      return;
    }
    key = r.key;
    ways.hidden = !r.links;
    fill(
      room,
      el('iframe', {
        src: r.frame,
        title: 'The page as visitors will get it',
        sandbox: 'allow-scripts',
        referrerpolicy: 'no-referrer',
      }),
    );
    fit();
  }
  const warned = () => fill(warn, (!stage.hidden && care?.cloneNode(true)) || null);
  function open() {
    body.hidden = true;
    stage.hidden = false;
    warned();
    back.focus({ preventScroll: true });
    load();
  }
  /** The frame goes, so that the page stops running. */
  function end() {
    turn++;
    of = '';
    empty();
  }
  function close() {
    end();
    stage.hidden = true;
    body.hidden = false;
    button.focus({ preventScroll: true });
  }
  return {
    button,
    stage,
    end: () => {
      end();
      watch.disconnect();
    },
    at(now, off, warning) {
      look = now;
      care = warning;
      warned();
      button.disabled = off || !now?.hash;
      if (stage.hidden || off) return;
      if (now?.hash && now.hash !== of) load();
      else if (!now?.hash) {
        turn++;
        of = '';
        empty(now?.hold || now?.wrong || now?.no || 'There’s no page to show just now.');
      }
    },
  };
}
