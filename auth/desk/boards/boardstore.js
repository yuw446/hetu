// How much the open board keeps on Hetu's server, in "Performance here" (boardload.js): the total beside the other figures, and the cards that keep the most.
// The server counts it (src/boards/storage.js) once each time the panel opens or another board does, since it hardly changes while someone looks.
import { api } from '../shared/api.js';
import { bytes } from '../shared/bytes.js';
import { rowsOf } from './stored.js';

/** desk: { board(), name(id), icon(id), colour(id) }. go(id): put the panel away and show that card. Answers { row, list, load() }: load() asks anew. */
export function makeBoardStore({ el, fill, icon, iconButton }, desk, go) {
  const big = el('b', {}, '…'),
    says = el('span', { class: 'load-most' }),
    tip = el(
      'span',
      { class: 'card-tip', id: 'load-tip-store', role: 'tooltip' },
      'What this board and its cards keep on Hetu’s server: what cards saved, older versions and their notes, chats, notes, pictures and files. A note, or a custom card’s code, that’s on several boards counts on each.',
    ),
    heading = el('h3', {}, 'Storage of each card'),
    rows = el('ul', { class: 'load-cards load-store' }),
    note = el('p', { class: 'load-rest', hidden: true });
  const row = el(
    'div',
    { class: 'load-row' },
    el(
      'div',
      {},
      el(
        'span',
        { class: 'load-name' },
        'Storage',
        el(
          'span',
          { class: 'card-info' },
          iconButton('info', 'About storage', undefined, { 'aria-expanded': 'false', 'aria-describedby': tip.id }),
          tip,
        ),
      ),
      says,
      big,
    ),
  );
  const list = el('div', { class: 'load-stores', hidden: true }, heading, rows, note);
  const line = (r, most) =>
    el(
      'li',
      { style: { '--accent': r.card ? desk.colour(r.card) : 'var(--dim)' } },
      r.card
        ? el(
            'button',
            { type: 'button', class: 'load-card', title: 'Go to this card', onclick: () => go(r.card) },
            icon(desk.icon(r.card)),
            el('span', {}, desk.name(r.card)),
          )
        : el('span', { class: 'load-card' }, icon(r.id === 'board' ? 'board' : 'disk'), el('span', {}, r.name)),
      el('span', { class: 'figure' }, bytes(r.bytes)),
      el('span', { class: 'spend-bar', 'aria-hidden': 'true', style: { '--at': String(r.bytes / most) } }),
      r.says ? el('small', {}, r.says) : null,
    );
  function show(of) {
    const all = rowsOf(of),
      top = all.find((r) => r.card),
      most = Math.max(...all.map((r) => r.bytes), 1);
    big.textContent = bytes(of.bytes);
    says.textContent = top ? `Most: ${desk.name(top.card)}` : '';
    fill(
      rows,
      all.map((r) => line(r, most)),
    );
    note.textContent = of.missing
      ? 'The notes couldn’t be asked just now, so they and their files aren’t counted.'
      : '';
    note.hidden = !of.missing;
    list.hidden = false;
  }
  let asked = 0;
  async function load() {
    const id = desk.board()?.id,
      mine = ++asked;
    big.textContent = '…';
    says.textContent = '';
    list.hidden = true;
    if (!id) return;
    const of = await api(`/desk/api/boards/${encodeURIComponent(id)}/storage`)
      .then((r) => (r.ok ? r.json() : null))
      .catch(() => null);
    if (mine !== asked) return; // another board is open by now
    if (of) return show(of);
    big.textContent = '–';
    says.textContent = 'This can’t be read just now';
  }
  return { row, list, load };
}
