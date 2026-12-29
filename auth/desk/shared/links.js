// Addresses that open Hetu at something: a board, a card on it, that card's code, a page of Settings, a pack from the shelf, the quick search with words in it, or a new
// note or custom card that's filled in but not added. Anyone can write such an address, so opening one only shows and fills in. Whatever saves, runs, sends or allows
// something stays a press of theirs. What's in a text comes after the #, which browsers never send, so it reaches no server and no log.
// No page is needed to read this file: the server makes its addresses with it too (src/agents/links.js).

import { fadeAway } from './fading.js';
import { showWindow } from './typing.js';

const ID = /^[a-z0-9][a-z0-9-]{0,39}$/; // a board's or a card's (layout.js)
/** A pack's name, and the SHA-256 of one of its releases. Nothing else goes from an address into another one, or is shown (../shelf/packs.js). */
export const PACK = /^[a-z]{1,20}$/,
  RELEASE = /^[0-9a-f]{64}$/;
/** The pages of Settings by their word in an address. */
export const PAGES = {
  board: 'Board',
  boards: 'Hetu’s boards',
  sound: 'Board', // sounds and mods had pages of their own, and their addresses still lead to them
  mods: 'Developer',
  menu: 'Double-click menu',
  computers: 'Computers',
  vouching: 'Vouching',
  passkeys: 'Passkeys',
  sites: 'Sites',
  storage: 'Storage',
  performance: 'Performance',
  developer: 'Developer',
  keys: 'API keys',
};
export const MOST = { find: 200, title: 300, note: 20_000, name: 60, code: 120_000, address: 1_000_000 };

export const boardLink = (id, here) => `${here}/?board=${id}`;
export const cardLink = (id, here) => `${here}/?card=${id}`;
export const packLink = ({ pack, release }, here) => `${here}/?pack=${pack}${release ? `&release=${release}` : ''}`;

// Characters that don't show could hide something in a text: controls, those that turn its direction round, and those with no width. Tabs, new lines
// and the two joiners that emoji and some scripts need stay, and so does the sign that gives an emoji its colours (U+FE0F).
const HIDDEN =
  /[\u0000-\u0008\u000b-\u001f\u007f-\u009f\u00ad\u034f\u061c\u115f\u1160\u180b-\u180f\u200b\u200e\u200f\u2028-\u202e\u2060-\u206f\u2800\u3164\ufe00-\ufe0e\ufeff\uffa0\ufff9-\ufffb\u{e0000}-\u{e0fff}]/gu;
const even = (text) => text.replace(/\r\n?/g, '\n'),
  plain = (text) => even(text).replace(HIDDEN, ''),
  line = (text) => plain(text).replace(/\s+/g, ' ').trim();

/**
 * What an address asks for, or null when it's none of these: { board }, { card, open }, { settings }, { pack, release }, { play }, { find }, { note: { title, body, cut } } or
 * { code: { name, code, hid } }. It asks for one thing. wrong: it's meant as one, but can't be read. open: with its code in the editor. cut: the
 * text was too long. hid: characters that don't show were taken out of the code. here: this Hetu's own address.
 */
export function readLink(href, here) {
  let u;
  try {
    u = new URL(href, `${here}/`);
  } catch {
    return null;
  }
  if (u.origin !== here || u.pathname !== '/' || u.username || u.password) return null;
  const q = u.searchParams,
    id = (x) => (ID.test(x) ? x : null),
    wrong = { wrong: true };
  if (q.has('card')) {
    const card = id(q.get('card'));
    return card ? { card, open: q.has('code') } : wrong;
  }
  if (q.has('board')) {
    const board = id(q.get('board'));
    return board ? { board } : wrong;
  }
  if (q.has('settings')) {
    const at = q.get('settings');
    return Object.hasOwn(PAGES, at) ? { settings: at } : wrong;
  }
  if (q.has('pack')) {
    const [pack, release] = [q.get('pack'), q.get('release')];
    if (!PACK.test(pack) || (release !== null && !RELEASE.test(release))) return wrong;
    return { pack, ...(release ? { release } : {}) };
  }
  if (q.has('play')) return PACK.test(q.get('play')) ? { play: q.get('play') } : wrong;
  if (!q.has('fill') && !/^#(find|note|title|code|name)=/.test(u.hash)) return null;
  if (u.hash.length > MOST.address) return wrong;
  const h = new URLSearchParams(u.hash.slice(1));
  if (h.has('find')) {
    const find = line(h.get('find'));
    return find && find.length <= MOST.find ? { find } : wrong;
  }
  if (h.has('code')) {
    const said = even(h.get('code')),
      code = plain(said);
    return code.trim() && code.length <= MOST.code
      ? { code: { name: line(h.get('name') || '').slice(0, MOST.name), code, hid: code !== said } }
      : wrong;
  }
  const title = line(h.get('title') || '').slice(0, MOST.title),
    body = plain(h.get('note') || '')
      .replace(/\n(?:[^\S\n]*\n){3,}/g, '\n\n\n')
      .trim(); // a long run of empty lines could push the rest out of sight
  return title || body
    ? { note: { title, body: body.slice(0, MOST.note).replace(/[\ud800-\udbff]$/, ''), cut: body.length > MOST.note } }
    : wrong;
}
/** An address for what readLink made of one. */
export function linkTo(x, here) {
  const fill = (o) =>
    `${here}/?fill#${Object.entries(o)
      .filter(([, v]) => v)
      .map(([k, v]) => `${k}=${encodeURIComponent(v)}`)
      .join('&')}`;
  return x.board
    ? boardLink(x.board, here)
    : x.card
      ? `${cardLink(x.card, here)}${x.open ? '&code' : ''}`
      : x.settings
        ? `${here}/?settings=${x.settings}`
        : x.pack
          ? packLink(x, here)
          : x.find
            ? fill({ find: x.find })
            : x.note
              ? fill({ title: x.note.title, note: x.note.body })
              : x.code
                ? fill({ name: x.code.name, code: x.code.code })
                : '';
}

// Signing in goes by way of Google and back to "/", so what was asked for waits in this tab meanwhile: only what was read out of the address. It's
// read afresh when it's taken, once.
const KEEP = 'hetu-link',
  WAITS = 15 * 60_000;
export function keepLink(asked, here, { store = () => sessionStorage, now = Date.now } = {}) {
  try {
    store().setItem(KEEP, JSON.stringify({ asked, href: linkTo(asked, here), at: now() }));
  } catch {}
}
/** What waits, as readLink gives it, or null. */
export function takeLink(here, { store = () => sessionStorage, now = Date.now } = {}) {
  try {
    const kept = JSON.parse(store().getItem(KEEP) || 'null');
    store().removeItem(KEEP);
    if (!kept || !(now() - kept.at >= 0 && now() - kept.at < WAITS)) return null;
    if (kept.asked?.wrong) return { wrong: true };
    const to = readLink(kept.href, here);
    if (!to) return null;
    if (to.note) to.note.cut = kept.asked.note?.cut === true;
    if (to.code) to.code.hid = kept.asked.code?.hid === true; // told of what was there at first
    return to;
  } catch {
    return null;
  }
}

// Another page can open a link in a window behind its own and bring it forward just as they double-clicks. So a press or a key counts here only once
// this page has been in front for a moment.
const SOON = 600,
  TYPES = ['pointerdown', 'mousedown', 'pointerup', 'mouseup', 'click', 'dblclick', 'keydown'];
/** root: hold off its buttons, each time the page comes back, until the window it is closes. Without one: the whole page, frames too, until the first press that counts. */
export function steady(root = null) {
  let since = Infinity,
    off = false,
    held = false; // held: a press was begun too early, so what it ends in doesn't count either
  const front = () => document.hasFocus() && document.visibilityState === 'visible';
  const ready = () => {
    if (!front()) since = Infinity;
    else if (since === Infinity) since = performance.now();
    return performance.now() - since >= SOON;
  };
  const back = () => {
    since = Infinity;
    ready();
  };
  const stop = () => {
    off = true;
    for (const t of TYPES) removeEventListener(t, hear, true);
    for (const t of ['focus', 'pageshow']) removeEventListener(t, back);
    document.removeEventListener('visibilitychange', back);
    if (!root) delete document.documentElement.dataset.steady;
  };
  function hear(e) {
    if (!e.isTrusted || (root && !(root.contains(e.target) && e.target.closest?.('button')))) return;
    const press = e.type === 'pointerdown',
      key = e.type === 'keydown';
    if (press) held = false;
    if (!ready() || (key && e.repeat) || (held && !key)) {
      if (press) held = true;
      e.preventDefault();
      e.stopImmediatePropagation();
      return;
    }
    if (!root && (press || key || e.type === 'click')) stop();
  }
  for (const t of TYPES) addEventListener(t, hear, true);
  for (const t of ['focus', 'pageshow']) addEventListener(t, back);
  document.addEventListener('visibilitychange', back);
  if (root) {
    ready();
    root.addEventListener('close', stop);
  } else {
    const look = () => {
      if (off) return;
      document.documentElement.toggleAttribute('data-steady', !ready());
      setTimeout(look, 100);
    };
    look();
  } // desk.css keeps presses from frames meanwhile
  return stop;
}

/** What both windows share: a head, what's in it, what to know, and Not now beside the one button that does something. go(say): answers what went wrong, or ''. */
function linkedWindow({ el, iconButton }, { name, said, body, button, go, restore, first }) {
  const told = el('p', { class: 'linked-said', role: 'status' }, said);
  const add = el(
    'button',
    {
      type: 'button',
      class: 'card-go',
      onclick: async () => {
        if (add.disabled) return;
        add.disabled = true;
        const no = await go();
        if (!dialog.isConnected) return;
        if (no) {
          told.textContent = no;
          add.disabled = false;
        } else dialog.close();
      },
    },
    button,
  );
  const dialog = el(
    'dialog',
    { class: 'connect linked', 'aria-labelledby': 'linked-name' },
    el(
      'div',
      { class: 'connect-body' },
      el(
        'header',
        {},
        el('h2', { id: 'linked-name' }, name),
        iconButton('close', 'Close', () => dialog.close()),
      ),
      told,
      body,
      el(
        'div',
        { class: 'sure-go' },
        el('button', { type: 'button', class: 'plain', onclick: () => dialog.close() }, 'Not now'),
        add,
      ),
    ),
  );
  dialog.addEventListener('keydown', (e) => e.stopPropagation());
  dialog.addEventListener('close', () => {
    fadeAway(dialog);
    if (restore?.isConnected) restore.focus({ preventScroll: true });
  });
  document.body.append(dialog);
  steady(dialog);
  showWindow(dialog, first);
  first.scrollTop = 0;
  return { dialog, add, told };
}
/** The window with a note out of a link. add({ title, body }): save it and put its card on the board. */
export function openLinkedNote(h, { title, body, cut }, { add, restore = null }) {
  if (document.querySelector('dialog.linked[open]')) return;
  const { el } = h,
    name = el('input', {
      type: 'text',
      id: 'linked-title',
      maxlength: MOST.title,
      placeholder: 'Untitled note',
      autocomplete: 'off',
    }),
    text = el('textarea', { id: 'linked-text', maxlength: MOST.note, rows: 9 });
  name.value = title;
  text.value = body;
  linkedWindow(h, {
    name: 'New note from a link',
    said: `The link wrote this. It isn’t saved until you add it.${cut ? ` It was too long, so only the first ${MOST.note.toLocaleString('en-US')} characters are here.` : ''}`,
    button: 'Add note',
    restore,
    first: text,
    body: [el('label', { for: 'linked-title' }, 'Title'), name, el('label', { for: 'linked-text' }, 'Text'), text],
    go: () => add({ title: line(name.value) || 'Untitled note', body: text.value }),
  });
  text.setSelectionRange(0, 0);
}
/** The window with a custom card's code out of a link. It's only shown here. known(code): { ok, known: the name of their card that has this very code, or null }. add({ name, code }): bring it in. */
export async function openLinkedCode(h, { name, code, hid }, { known, add, restore = null }) {
  if (document.querySelector('dialog.linked[open]')) return;
  const { el } = h,
    text = el('pre', { class: 'made-code', tabindex: '0', 'aria-label': 'The code in the link' }, code),
    lines = code.trimEnd().split('\n').length,
    called = el(
      'p',
      { class: 'linked-called' },
      `${name ? `The link calls it “${name}”.` : 'The link gives it no name.'} It’s ${lines === 1 ? 'one line' : `${lines.toLocaleString('en-US')} lines`} long.`,
    );
  const w = linkedWindow(h, {
    name: 'New card from a link',
    said: 'Looking whether you have this code…',
    button: 'Add card',
    restore,
    first: text,
    body: [called, text],
    go: () => add({ name, code }),
  });
  w.add.disabled = true;
  const r = await known(code);
  if (!w.dialog.isConnected) return;
  w.add.disabled = false;
  if (r.ok && r.known) {
    called.remove();
    w.told.textContent = `You have this code already: it’s your card “${r.known}”. Adding it puts that card on this board.`;
    return;
  }
  w.dialog.classList.add('unknown');
  w.told.textContent = `Hetu doesn’t know this code. It came from a link, and anyone can have written it. If you add it, it doesn’t run until you press “Let it run” on its card.${hid ? ' Characters that don’t show were taken out of it, so it may work differently.' : ''}`;
}
