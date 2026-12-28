// The Boxes card of the inventory (inventory.js): every box, with what's in it, and the one they picked to change. Their things from Invento come in here (inventory-bring.js).
import { bringPart } from './inventory-bring.js';
import { LOOSE, boxTitle } from './inventory-rules.js';
import { photoId } from './photo.js';

/** The Boxes card. kit: what inventory.js hands to its cards. */
export function boxesCard(kit, p) {
  const { h, thumb, troubleLine, items, boxes, boxOf, change, set, remove, pick, picked } = kit,
    { el, fill, iconButton } = h;
  let was = '',
    gone = null; // the box just removed
  const list = el('div', { class: 'card-pick inv-boxes', role: 'group', 'aria-label': 'Boxes' }),
    said = el('span', { class: 'card-said', role: 'status' }),
    bad = troubleLine();
  const field = (name, label, hint) => {
    const box = el('input', { 'aria-label': label, placeholder: hint, maxlength: '200', autocomplete: 'off' });
    box.addEventListener('keydown', (e) => {
      e.stopPropagation();
      if (e.key === 'Enter' && !e.isComposing) box.blur();
    });
    box.addEventListener('change', () => set('box', Number(edit.dataset.box), { [name]: box.value }, true));
    return box;
  };
  const name = field('name', 'Name of the box', 'Name'),
    place = field('place', 'Where it is', 'Where it is');
  const out = iconButton('trash', 'Remove the box. What’s in it stays, in no box', async () => {
    const b = boxOf(picked(p.id)),
      r = b && (await remove('box', b.id));
    if (!r) return;
    gone = r.ok ? b : null;
    said.textContent = r.ok ? `Removed ${boxTitle(b)}` : r.error;
    if (r.ok) pick(p.id, null);
  });
  const edit = el('div', { class: 'inv-edit', hidden: true }, name, place, out);
  const back = iconButton(
    'undo',
    'Put the box back',
    async () => {
      const b = gone,
        r = b && (await change({ do: 'box-back', id: b.id }));
      if (!r) return;
      said.textContent = r.ok ? '' : r.error;
      if (!r.ok) return; // it can be tried again
      gone = null;
      pick(p.id, b.id);
    },
    { hidden: true },
  );
  const more = iconButton('plus', 'New box', async () => {
    more.disabled = true;
    const r = await change({ do: 'box-add', key: photoId() });
    said.textContent = r.ok ? '' : r.error;
    gone = null;
    more.disabled = false;
    if (r.ok) {
      pick(p.id, r.id);
      name.focus();
    }
  });
  const none = el('p', { class: 'card-empty' }),
    bring = bringPart(kit, () => {
      gone = null;
      said.textContent = '';
      draw();
    });
  const root = el(
    'div',
    { class: 'card-root' },
    el('div', { class: 'card-look text inv-look' }, list, none, bring.first, edit, bring.root),
    bad.root,
    el('div', { class: 'card-bar' }, more, back, bring.open, said, bring.bar),
  );
  const row = (id, name, about, n, inside) =>
    el(
      'button',
      {
        type: 'button',
        'data-box': String(id),
        'aria-pressed': 'false',
        onclick: () => {
          gone = null;
          said.textContent = '';
          pick(p.id, id);
        },
      },
      el('span', {}, name, about ? el('small', {}, about) : null),
      inside.length
        ? el(
            'span',
            { class: 'inv-inside' },
            inside.map((x) => thumb(x)),
          )
        : null,
      el('small', {}, n.toLocaleString('en-US')),
    );
  function drawRows() {
    const some = items(),
      by = new Map();
    for (const x of some) by.set(x.box, [...(by.get(x.box) || []), x]);
    const rows = boxes().map((b) => [b, by.get(b.id) || []]),
      loose = by.get(null) || [];
    const key = JSON.stringify([
      some.length,
      loose.length,
      rows.map(([b, x]) => [b, x.length, x.slice(0, 3).map((y) => y.photos[0])]),
    ]);
    if (key === was) return;
    was = key;
    const at = list.contains(document.activeElement) && document.activeElement.dataset.box;
    fill(
      list,
      row(null, 'Everything', '', some.length, []),
      rows.map(([b, x]) =>
        row(
          b.id,
          boxTitle(b),
          [b.name && b.code, b.place].filter(Boolean).join(' · '),
          x.length,
          x.filter((y) => y.photos[0]).slice(0, 3),
        ),
      ),
      loose.length && rows.length ? row(LOOSE, 'In no box', '', loose.length, []) : null,
    );
    if (at) list.querySelector(`[data-box="${at}"]`)?.focus({ preventScroll: true });
  }
  function draw() {
    bad.draw();
    bring.draw();
    const over = bring.shown(); // its page lies over the boxes
    none.hidden = kit.ready() || over;
    none.textContent = kit.failed() ? '' : 'Getting your boxes…';
    list.hidden = !kit.ready() || over;
    more.hidden = said.hidden = over;
    more.disabled = !kit.ready();
    back.hidden = !gone || over;
    if (!kit.ready()) return;
    drawRows();
    const id = picked(p.id) ?? null,
      b = boxOf(id),
      on = b || (id === LOOSE && list.querySelector(`[data-box="${LOOSE}"]`)) ? id : null;
    for (const x of list.children) x.setAttribute('aria-pressed', String(x.dataset.box === String(on)));
    edit.hidden = !b || over;
    if (!b) return;
    const other = edit.dataset.box !== String(b.id);
    edit.dataset.box = String(b.id);
    for (const [f, k] of [
      [name, 'name'],
      [place, 'place'],
    ])
      if (other || document.activeElement !== f) f.value = b[k];
  }
  return { root, draw };
}
