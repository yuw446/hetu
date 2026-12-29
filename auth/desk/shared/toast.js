// A notice at the top of the screen that can't be missed: that something is under way, that it worked, or that it didn't and why. It's for a step whose
// result can't be seen on the board, such as putting a page online. One at a time: the next takes the place of the last.
import { icon } from './icons.js';
import { say } from './speak.js';

const LASTS = 10_000,
  GOES = 200, // ms, as --fade
  FIRST = 3; // rows that show while a list is folded
let box = null,
  timer = 0;

/** A window that's open lies above the page, and nothing outside it can be pressed. So the notice goes into the one on top, and out again when that closes. */
const place = () => {
  const open = [...document.querySelectorAll('dialog:modal')].filter((d) => d.open).at(-1) || document.body;
  if (box.parentElement !== open) open.append(box);
};
/** It fades, and is gone after that. */
export function endToast() {
  clearTimeout(timer);
  const it = box;
  box = null;
  if (!it) return;
  it.classList.add('going');
  setTimeout(() => it.remove(), GOES);
}
const wait = (ms) => {
  clearTimeout(timer);
  timer = setTimeout(() => (box?.matches(':hover, :focus-within') ? wait(ms) : endToast()), ms);
};
/** Show these in a notice of this kind, in place of the last. over: only change what's in that one, when it's still up. */
function put(el, kind, inside, lasts, over = null) {
  const fits = isToast(over),
    held = fits && box.contains(document.activeElement);
  if (!fits) {
    clearTimeout(timer);
    box?.remove();
    // An alert is read as it comes. A status that comes with its words in it often isn't, so those are said (speak.js), once.
    box = el('div', kind === 'bad' ? { role: 'alert' } : { role: 'status', 'aria-live': 'off' });
  }
  box.className = `toast ${kind}`;
  box.replaceChildren(...inside.filter(Boolean));
  place();
  if (held) box.querySelector('.icon').focus();
  if (kind === 'busy' || kind === 'bad') clearTimeout(timer);
  else wait(lasts);
}
/** Whether this notice, as toast() answered it, is still up. */
export const isToast = (it) => !!it && it === box;

/** kind: 'busy' stays until the next one, 'good' goes by itself, 'bad' stays until it's closed. more: a line under the text. link: an address to open.
 *  lasts: ms that a 'good' one stays. el and iconButton: the desk's. Answers the notice. */
export function toast({ el, iconButton }, { kind, text, more = '', link = '', lasts = LASTS }) {
  put(
    el,
    kind,
    [
      icon(kind === 'good' ? 'check' : kind === 'bad' ? 'info' : 'globe'),
      el('p', {}, el('b', {}, text), more ? el('span', {}, more) : null),
      link ? el('a', { href: link, target: '_blank', rel: 'noopener noreferrer' }, 'Open') : null,
      kind === 'busy' ? null : iconButton('close', 'Close this notice', endToast),
    ],
    lasts,
  );
  if (kind !== 'bad')
    say(
      [text, more]
        .filter(Boolean)
        .map((s) => s.replace(/\.$/, ''))
        .join('. '),
    );
  return box;
}
/** A row's icon in its card's colour. Set here, since the page takes no style written in its text. */
const kindOf = ({ icon: name, colour }) => {
  const svg = icon(name);
  svg.style.color = colour;
  return svg;
};
/** Several things at once, each with a row: { icon, colour, text, more, bad, go, act }. go: a press on its name. act: its button, { label, icon, about, go }. bad: what went wrong
 *  with that. head: a line over them when there's more than one. The first FIRST show, the rest at a press. over: the notice this one changes, which then stays where it is. */
export function toastList({ el, iconButton }, { head, rows, lasts = LASTS, over = null, all = false }) {
  const had = isToast(over) ? [...box.querySelectorAll('.toast-list > li')].map((li) => li.textContent) : null,
    one = rows.length === 1,
    lis = rows.map((r, i) =>
      el(
        'li',
        { hidden: !all && i >= FIRST },
        kindOf(r),
        el(
          'div',
          { class: 'toast-text' },
          r.go ? el('button', { type: 'button', class: 'toast-name', onclick: r.go }, r.text) : el('b', {}, r.text),
          r.more ? el('span', {}, r.more) : null,
          r.bad ? el('span', { class: 'bad', role: 'alert' }, r.bad) : null,
        ),
        r.act
          ? el(
              'button',
              { type: 'button', class: 'toast-act', 'aria-label': r.act.about, onclick: r.act.go },
              icon(r.act.icon),
              r.act.label,
            )
          : null,
      ),
    ),
    rest = lis.slice(FIRST),
    more =
      rest.length && !all
        ? el(
            'button',
            {
              type: 'button',
              class: 'toast-act toast-more',
              onclick: () => {
                for (const li of rest) {
                  li.classList.add('card-fade');
                  li.hidden = false;
                }
                more.remove();
                box.dataset.all = '';
              },
            },
            icon('unfold'),
            `${rest.length} more`,
          )
        : null,
    close = iconButton('close', 'Close this notice', endToast);
  if (had) for (const li of lis) li.classList.toggle('card-fade', !had.includes(li.textContent)); // only what's new in it fades in
  put(
    el,
    `list${one ? ' one' : ''}`,
    one
      ? [el('ul', { class: 'toast-list' }, ...lis), close]
      : [
          el('div', { class: 'toast-head' }, el('span', {}, head), close),
          el('ul', { class: 'toast-list' }, ...lis),
          more,
        ],
    lasts,
    over,
  );
  const fresh = had ? lis.filter((li) => li.classList.contains('card-fade')) : lis;
  say(
    [had || one ? '' : head, ...fresh.map((li) => li.querySelector('.toast-text').innerText.replace(/\n+/g, ', '))]
      .filter(Boolean)
      .join('. '),
  );
  if (all) box.dataset.all = '';
  return box;
}
/** Call it when a window has closed: what it said last is still said. dialog: that window. */
export function keepToast(dialog) {
  if (box && dialog.contains(box)) place();
}
