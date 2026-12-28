// The top of the boards' bar: the boards that run in the background, under Running, and the ones they pinned, under Pinned. Each stands there besides its
// own place among the others, and a section with nothing in it isn't there. The rules are in shelf-rules.js; the account keeps the pins (src/boards/pins-kept.js).
//
// Down the side the shelf stays while the other boards scroll. On a phone it's the beginning of the list. Along the top there's only room for the pinned
// ones, by name after a pin: what runs has a button of its own at the bar's end (countBehind in behind.js).
// A row's board is in data-top and not in data-board, which is a board's own tab: that's the one that's renamed, chosen and carried (tabs.js, carry.js).
import { icon } from '../shared/icons.js';
import { api, OPEN } from '../shared/api.js';
import { SYSTEM } from '../cards/system-rules.js';
import { MOST_PINS, makePins } from './shelf-rules.js';
import { lettersOf } from './letters.js';

/**
 * desk: S, el, iconButton, its(id), ui, flash, cacheSave, STILL and tabs, by the names they have there; running(): the ids of the boards that run, and
 * endBehind(ids), which stops some. mark(board): its icon. place(): 'side', 'top' or 'phone'. styleBoard(): the 洛书 board, which has a row of its own.
 */
export function makeShelf(desk, { mark, place, styleBoard }) {
  const { S, el, iconButton, its, flash, cacheSave } = desk;
  let pins = null,
    saving = false,
    shown = new Set(); // the rows that were there, so that only a new one fades in
  const kept = () => (pins ??= makePins(S.settings.pins || []));
  const mine = () => !OPEN && !S.home; // pins are a setting of the account
  const pinned = () => (mine() ? kept().list().filter(its) : []);
  function again() {
    S.settings.pins = kept().list();
    cacheSave();
    if (desk.ui.bar.querySelector('.tab-input')) return;
    const at = document.activeElement?.closest('.shelf-row')?.dataset.top; // drawn anew, the row they're at keeps the keyboard
    desk.tabs.draw();
    if (at) desk.ui.tabs.querySelector(`.shelf-pins [data-top="${at}"] > .tab`)?.focus({ preventScroll: true });
  }
  /** Pin a board, move it or take it out: { board, on, before } (pinnedTo). */
  function put(change) {
    kept().put(change, performance.now());
    again();
    save();
  }
  async function save() {
    if (saving) return;
    saving = true;
    try {
      for (let next; (next = kept().next());) {
        const r = await api('/desk/api/settings', {
          method: 'PUT',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ pin: next }),
        }).catch(() => null);
        if (!r || r.status >= 500) return; // it shows here, and is saved with the next look for changes that gets through
        const now = r.ok ? (await r.json()).settings.pins || [] : null;
        kept().saved(now, performance.now());
        if (!now) flash((await r.json().catch(() => null))?.error || 'The pin didn’t save.');
        again();
      }
    } finally {
      saving = false;
    }
  }
  /** What the server says is pinned, with each look for changes. asked: when the look began. */
  function heard(ids = [], asked = 0) {
    if (!mine()) return;
    if (kept().next()) save();
    else if (kept().hear(ids, asked)) again();
  }
  /** Pin it, or take it out: in a board's menu. */
  function item(b) {
    if (!mine() || b.id === SYSTEM || b.id === styleBoard()?.id) return null;
    const on = pinned().includes(b.id);
    return {
      label: on ? 'Unpin' : 'Pin to the top',
      icon: 'pin',
      disabled: S.offline,
      onSelect: () => {
        if (!on && pinned().length >= MOST_PINS)
          return flash(`${MOST_PINS} boards are pinned, which is all there’s room for. Unpin one first.`);
        put({ board: b.id, on: !on });
      },
    };
  }

  /** One row. press(id, e) and signs(id) are the tabs' own. stop: with the button that ends it. */
  function row(b, { press, signs }, stop) {
    const now = b.id === S.current;
    return el(
      'div',
      { class: `shelf-row${now ? ' now' : ''}`, 'data-top': b.id },
      el(
        'button',
        {
          class: 'tab',
          type: 'button',
          title: b.name,
          'aria-current': now ? 'true' : null, // "page" is its own tab
          onclick: (e) => press(b.id, e),
        },
        mark(b),
        b.layout.icon ? null : el('span', { class: 'tab-letters', 'aria-hidden': 'true' }, lettersOf(b.name)),
        el('span', { class: 'tab-name' }, b.name),
        signs(b.id),
      ),
      stop && !now
        ? iconButton(
            'stop',
            `Stop ${b.name}`,
            () => {
              desk.endBehind([b.id]);
              desk.ui.tabs.querySelector(`[data-board="${b.id}"]`)?.focus({ preventScroll: true });
            },
            { class: 'icon shelf-stop' },
          )
        : null,
    );
  }
  const section = (name, sign, kind, label, rows) =>
    rows.length
      ? el(
          'div',
          { class: `shelf-set ${kind}`, role: 'group', 'aria-label': label },
          el('div', { class: 'shelf-head', title: label }, icon(sign), el('span', { class: 'tab-name' }, name)),
          el('div', { class: 'shelf-rows' }, rows),
        )
      : null;
  /** What stands before the boards, or null. how: press and signs. */
  function node(how) {
    const top = place() === 'top',
      going = top ? [] : desk.running().map(its).filter(Boolean),
      pins = pinned().map(its),
      ids = new Set([...going.map((b) => `r ${b.id}`), ...pins.map((b) => `p ${b.id}`)]),
      had = shown;
    shown = ids;
    if (!ids.size) return null;
    const rows = (list, key, stop) =>
      list.map((b) => {
        const x = row(b, how, stop);
        if (had.size && !had.has(`${key} ${b.id}`) && !desk.STILL.matches)
          x.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 200, easing: 'ease-out' });
        return x;
      });
    return el(
      'div',
      { class: 'tab-shelf' },
      section('Running', 'keeps', 'shelf-runs', 'Running in the background', rows(going, 'r', true)),
      section('Pinned', 'pin', 'shelf-pins', 'Pinned', rows(pins, 'p', false)),
    );
  }
  return { node, item, heard, put, pinned };
}
