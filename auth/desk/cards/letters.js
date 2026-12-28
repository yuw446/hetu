// What visitors of a website wrote to its owner, on its Website card (website.js): an envelope in the bar with how many are new, and over the bar, once that's
// pressed, the messages and the two switches. The server keeps them (src/cards/site-letters.js).
//
// They're strangers' words. They're put here as plain text, with no link to press but the address for an answer, and go nowhere else on the desk: no outlet, no
// chat, no note, and no part of the board that's saved.
import { setIcon } from '../shared/icons.js';
import { api } from '../shared/api.js';

const PATH = '/desk/api/site/letters',
  ARMED = 4000; // ms a second press has to come in
/** 'Today, 3:12 PM', 'Dec 28, 3:12 PM', and with its year when that isn't this one's. */
export function whenCame(at, now = new Date()) {
  const d = new Date(at),
    time = d.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
  if (d.toDateString() === now.toDateString()) return `Today, ${time}`;
  const year = d.getFullYear() === now.getFullYear() ? {} : { year: 'numeric' };
  return `${d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', ...year })}, ${time}`;
}
/** A mail link with that address and nothing else in it. */
export const mailTo = (address) => `mailto:${encodeURIComponent(address).replace('%40', '@')}`;
/** What the switch doesn't say by itself. l: what the server says of the box. */
export const boxSays = (l, online) => {
  if (!online) return 'The page is offline, so nobody can write now.';
  if (l.on && !l.there) return 'Press Update to put the box on the page.';
  if (!l.on && l.there) return 'Nobody can write now. The next Update takes the box off the page.';
  if (l.full) return 'The box is full. Delete some, so that new ones can come.';
  return '';
};

/** The button and what it opens. changed(): the counts on the cards may be others now. */
export function lettersView({ el, fill, iconButton }, { flash, changed }) {
  const mark = el('span', { class: 'site-mark' }),
    fresh = el('span', {}),
    list = el('ul', { class: 'card-list', 'aria-label': 'Messages from visitors' }),
    says = el('p', { role: 'status' }),
    tick = (label, on, off) => {
      const box = el('input', { type: 'checkbox', onchange: () => send({ do: box.checked ? on : off }) });
      return { box, row: el('label', {}, box, el('span', {}, label)) };
    },
    may = tick('Visitors can write to me', 'on', 'off'),
    mail = tick('Email me when one comes', 'mail', 'no-mail'),
    all = twice('Delete all', 'Delete all?', () => send({ do: 'empty', id: newest })),
    strip = el(
      'div',
      { class: 'card-more site-letters', hidden: true },
      list,
      says,
      el('div', { class: 'site-letters-set' }, may.row, mail.row, all),
    ),
    button = el(
      'button',
      {
        type: 'button',
        class: 'site-post',
        hidden: true,
        'aria-expanded': 'false',
        onclick: () => {
          open = !open;
          lay();
          if (open) ask();
        },
      },
      mark,
      fresh,
    );
  setIcon(mark, 'mail', 'Messages');
  mark.removeAttribute('title');
  let open = false,
    box = null, // of the page this card has now (website.js)
    held = null, // what the server said last
    newest = 0;

  /** A button that deletes at the second press: nothing brings these back. */
  function twice(name, sure, go) {
    let armed = 0;
    const b = el('button', { type: 'button' }, name),
      calm = () => {
        clearTimeout(armed);
        armed = 0;
        b.textContent = name;
      };
    b.addEventListener('click', () => {
      if (armed) {
        calm();
        go();
        return;
      }
      b.textContent = sure;
      armed = setTimeout(calm, ARMED);
    });
    b.addEventListener('blur', calm);
    return b;
  }
  async function ask(what = null) {
    const site = box?.site;
    if (!site) return;
    let r = null;
    try {
      r = await (what
        ? api(PATH, {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ name: site, ...what }),
          })
        : api(`${PATH}?name=${site}`));
    } catch {}
    if (site !== box?.site) return; // another page has this card since
    if (!r?.ok) {
      flash(what ? 'That didn’t go through. Try again.' : 'The messages can’t be read just now.');
      lay();
      return;
    }
    const was = new Set(held?.letters.filter((x) => !x.seen).map((x) => x.id));
    held = await r.json();
    for (const x of held.letters) if (was.has(x.id)) x.seen = false; // it stays marked while it's open
    newest = held.letters[0]?.id ?? 0;
    lay();
    if (what?.do === 'seen') changed();
    else if (open && box.fresh && held.letters.some((x) => !x.seen)) ask({ do: 'seen', id: newest });
    else if (what) changed();
  }
  const send = (what) => ask(what);

  const row = (x) =>
    el(
      'li',
      x.seen ? {} : { class: 'fresh' },
      el(
        'div',
        {},
        el('p', { dir: 'auto' }, x.words),
        el(
          'small',
          {},
          x.seen ? '' : el('b', {}, 'New '),
          whenCame(x.at),
          ...(x.answer ? [' · ', el('a', { href: mailTo(x.answer) }, x.answer)] : []),
        ),
      ),
      remove(x.id),
    );
  function remove(id) {
    let armed = 0;
    const calm = () => {
      clearTimeout(armed);
      armed = 0;
      setIcon(b, 'trash', 'Delete');
      b.classList.remove('armed');
    };
    const b = iconButton('trash', 'Delete', () => {
      if (armed) {
        calm();
        send({ do: 'delete', id });
        return;
      }
      setIcon(b, 'check', 'Delete for good');
      b.classList.add('armed');
      armed = setTimeout(calm, ARMED);
    });
    b.addEventListener('blur', () => armed && calm());
    return b;
  }
  let drawn = '';
  function lay() {
    button.hidden = !box;
    strip.hidden = !box || !open;
    button.setAttribute('aria-expanded', String(!strip.hidden));
    if (!box) return;
    fresh.textContent = box.fresh ? String(box.fresh) : '';
    button.title = box.fresh
      ? `${box.fresh} new ${box.fresh === 1 ? 'message' : 'messages'}`
      : 'Messages from visitors';
    button.setAttribute('aria-label', button.title);
    if (strip.hidden || !held) return;
    may.box.checked = held.on;
    may.box.disabled = !box.online && !held.on;
    mail.row.hidden = !('mail' in held) || !held.on;
    mail.box.checked = !!held.mail;
    all.hidden = held.letters.length < 2;
    const tells = boxSays(held, box.online) || (held.letters.length || !held.on ? '' : 'No messages yet.');
    says.textContent = tells;
    says.hidden = !tells;
    list.hidden = !held.letters.length;
    const key = JSON.stringify(held.letters);
    if (key === drawn) return;
    drawn = key;
    fill(list, ...held.letters.map(row));
  }
  return {
    button,
    strip,
    /** now: the box of the page this card has, or null. */
    show(now) {
      const came = open && now?.site === box?.site && now?.count !== held?.letters.length;
      if (now?.site !== box?.site) {
        held = null;
        drawn = '';
      }
      box = now;
      lay();
      if (open && box && (came || !held)) ask();
    },
  };
}
