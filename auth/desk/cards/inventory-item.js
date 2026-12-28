// The One item card of the inventory: the item picked in a list, changed in place. There's no Save button. Pieces down to 0 remove the item, after asking.
import { MOST, boxTitle, cleanTags, photoAt, priceOf, tagsIn, titleOf } from './inventory-rules.js';
import { takeDrop } from '../shared/take-drop.js';

/** Tags as chips, with a field to add more, which offers those in use. now(): the tags. set(tags): they're these now. */
export function tagField({ el, fill, iconButton }, { now, set, known }) {
  const list = el('datalist', { id: `inv-tags-${Math.random().toString(36).slice(2)}` });
  const typed = el('input', {
    'aria-label': 'Add a tag',
    placeholder: 'Add a tag',
    list: list.id,
    maxlength: String(MOST.tag),
    autocomplete: 'off',
    enterkeyhint: 'done',
  });
  const chips = el('div', { class: 'inv-tags' }, typed, list);
  function add() {
    const more = typed.value.split(',').filter((t) => t.trim());
    typed.value = '';
    if (more.length) set(cleanTags([...now(), ...more]));
  }
  typed.addEventListener('keydown', (e) => {
    e.stopPropagation();
    if (e.isComposing) return;
    if (e.key === 'Enter' || e.key === ',') {
      e.preventDefault();
      add();
    } else if (e.key === 'Backspace' && !typed.value && now().length) set(now().slice(0, -1));
  });
  typed.addEventListener('change', add);
  let was = '';
  function draw() {
    const tags = now(),
      offers = known().filter((t) => !tags.includes(t)),
      key = JSON.stringify([tags, offers]);
    if (key === was) return;
    was = key;
    const focused = document.activeElement === typed;
    fill(
      list,
      offers.slice(0, 100).map((t) => el('option', { value: t })),
    );
    chips.replaceChildren(
      ...tags.map((t) =>
        el(
          'span',
          { class: 'inv-tag' },
          el('span', {}, t),
          iconButton('close', `Take the tag ${t} off`, () => set(now().filter((x) => x !== t))),
        ),
      ),
      typed,
      list,
    );
    if (focused) typed.focus({ preventScroll: true });
  }
  return { root: chips, typed, add, draw };
}
/** How many pieces: less, the number, more. */
export function stepper({ el, iconButton }, { now, set, least }) {
  const n = el('input', { 'aria-label': 'Pieces', inputmode: 'numeric', autocomplete: 'off', maxlength: '6' }),
    fit = (v) => Math.max(least, Math.min(MOST.qty, v));
  const less = iconButton('minus', 'One fewer', () => set(fit(now() - 1))),
    more = iconButton('plus', 'One more', () => set(fit(now() + 1)));
  n.addEventListener('focus', () => n.select());
  n.addEventListener('keydown', (e) => {
    e.stopPropagation();
    if (e.key !== 'Enter') return;
    e.preventDefault(); // or it would press the button that gets the focus next: Keep it, when there are none left
    n.blur();
  });
  n.addEventListener('change', () => {
    const v = Number(n.value.replaceAll(',', '').trim() || NaN);
    if (Number.isInteger(v) && v >= 0) set(fit(v));
    n.value = String(now());
  });
  return {
    root: el('span', { class: 'inv-steps' }, less, n, more),
    draw: () => {
      if (document.activeElement !== n) n.value = String(now());
      less.disabled = now() <= least;
    },
  };
}
/** The boxes to choose from. */
export function boxField({ el, fill }, { boxes, now, set }) {
  const root = el('select', { 'aria-label': 'Box', onchange: () => set(root.value ? Number(root.value) : null) });
  let was = '';
  return {
    root,
    draw: () => {
      const key = JSON.stringify(boxes());
      if (key !== was) {
        was = key;
        fill(
          root,
          el('option', { value: '' }, 'In no box'),
          boxes().map((b) =>
            el('option', { value: String(b.id) }, [boxTitle(b), b.name && b.code].filter(Boolean).join(' · ')),
          ),
        );
      }
      root.value = String(now() ?? '');
    },
  };
}
/** Whether a file let go on a card can be a photo there. */
export const isPhoto = (type) => type.startsWith('image/');
/** Choose photos: a hidden file field, which on a phone offers the camera too. */
export const photoPicker = ({ el }, take) => {
  const pick = el('input', {
    type: 'file',
    accept: 'image/*',
    multiple: true,
    hidden: true,
    onchange: () => {
      const files = [...pick.files];
      pick.value = '';
      if (files.length) take(files);
    },
  });
  return pick;
};

export function itemCard(kit, p) {
  const { h, items, boxes, into, change, sendPhoto } = kit,
    { el, fill, iconButton } = h;
  let of = null, // the item it shows
    at = 0, // which of its photos
    asks = false, // whether it goes, now that there are none left
    gone = null, // the one just removed
    problem = '',
    was = '';
  const coming = new Map(), // an item's id → { n, no }: how many photos are on their way to it, and what went wrong with one
    adding = () => coming.get(of)?.n || 0;
  const x = () => items().find((i) => i.id === of);
  const put = (fields, now) => of !== null && kit.set('item', of, fields, now);

  const pick = photoPicker(h, add);
  const pic = el('div', { class: 'inv-pic' }),
    strip = el('div', { class: 'card-thumbs inv-strip' });
  async function add(files) {
    const item = of,
      room = MOST.photos - x().photos.length - adding(),
      some = files.slice(0, Math.max(0, room));
    problem = some.length < files.length ? `An item has at most ${MOST.photos} photos.` : '';
    if (some.length) coming.set(item, { n: adding() + some.length, no: '' });
    draw();
    for (const f of some) {
      const no = await sendPhoto(item, f),
        c = coming.get(item);
      c.n--;
      if (no) c.no = `The photo isn’t added: ${no}`;
      if (!c.n && !c.no) coming.delete(item);
      draw();
    }
  }
  async function photo(what) {
    const r = await change({ do: what, photo: x().photos[at] });
    problem = r.ok ? '' : r.error;
    at = 0;
    draw();
  }

  const text = (field, tag, attrs) => {
    const box = el(tag, { autocomplete: 'off', ...attrs });
    box.addEventListener('keydown', (e) => {
      e.stopPropagation();
      if (tag === 'input' && e.key === 'Enter' && !e.isComposing) box.blur();
    });
    box.addEventListener('input', () => put({ [field]: box.value }));
    return box;
  };
  const name = text('name', 'input', { 'aria-label': 'Name', maxlength: String(MOST.name) }),
    notes = text('notes', 'textarea', { 'aria-label': 'Notes', rows: '3', maxlength: String(MOST.notes) }),
    paid = el('input', { 'aria-label': 'Paid for each', inputmode: 'decimal', autocomplete: 'off', maxlength: '16' });
  paid.addEventListener('keydown', (e) => {
    e.stopPropagation();
    if (e.key === 'Enter') paid.blur();
  });
  paid.addEventListener('change', () => {
    const n = priceOf(paid.value);
    problem = n === undefined ? 'A price is a number, like 12.50.' : '';
    if (n !== undefined) put({ paid: n }, true);
    draw();
  });
  const tags = tagField(h, {
    now: () => x()?.tags || [],
    set: (t) => put({ tags: t }, true),
    known: () => tagsIn(items()),
  });
  const steps = stepper(h, {
    now: () => (asks ? 0 : x()?.qty || 0),
    least: 0,
    set: (n) => {
      asks = n === 0;
      if (n) put({ qty: n });
      draw();
      if (asks) sure.querySelector('button').focus();
    },
  });
  const box = boxField(h, { boxes, now: () => x()?.box ?? null, set: (id) => put({ box: id }, true) });
  const sure = el(
    'div',
    { class: 'card-offer', role: 'group', 'aria-label': 'None left', hidden: true },
    el('p', {}, 'None left. Remove it from the inventory?'),
    el(
      'div',
      { class: 'card-row' },
      el(
        'button',
        {
          type: 'button',
          onclick: () => {
            asks = false;
            draw();
          },
        },
        'Keep it',
      ),
      el('button', { type: 'button', onclick: remove }, 'Remove'),
    ),
  );
  async function remove() {
    const was = x(),
      r = await kit.remove('item', was.id);
    problem = r.ok ? '' : r.error;
    asks = false;
    gone = r.ok ? was : null;
    kit.draw();
  }
  const field = (label, node) => el('label', { class: 'card-field' }, el('span', {}, label), node);
  const form = el(
    'div',
    { class: 'inv-form' },
    field('Name', name),
    el('div', { class: 'card-field' }, el('span', {}, 'Tags'), tags.root),
    el('div', { class: 'card-field' }, el('span', {}, 'Pieces'), steps.root),
    sure,
    field('Box', box.root),
    field('Paid for each', paid),
    field('Notes', notes),
  );
  const off = el('p'),
    back = el(
      'button',
      {
        type: 'button',
        hidden: true,
        onclick: async () => {
          const r = await change({ do: 'item-back', id: gone.id });
          problem = r.ok ? '' : r.error;
          if (r.ok) gone = null;
          draw();
        },
      },
      'Put it back',
    ),
    none = el('div', { class: 'card-off' }, off, back);
  const first = iconButton('star', 'Make this the first photo', () => photo('photo-first')),
    out = iconButton('trash', 'Delete this photo', () => photo('photo-remove')),
    more = iconButton('image', 'Add a photo', () => pick.click()),
    said = el('span', { class: 'card-said', role: 'status' });
  const wrong = el('p', { class: 'card-said bad', role: 'alert', hidden: true }),
    bad = kit.troubleLine();
  const look = el('div', { class: 'card-look text inv-item' }, pic, strip, form);
  const root = el(
    'div',
    { class: 'card-root' },
    look,
    none,
    pick,
    wrong,
    bad.root,
    el('div', { class: 'card-bar' }, more, first, out, said),
  );

  takeDrop(root, { fits: isPhoto, may: () => !!x(), take: add });

  function drawPhotos(i) {
    at = Math.min(at, Math.max(0, i.photos.length - 1));
    const key = JSON.stringify([of, i.photos, at, adding()]);
    if (key === was) return;
    was = key;
    const f = i.photos[at];
    fill(
      pic,
      f
        ? el('img', { src: photoAt(f), alt: `${titleOf(i)}, photo ${at + 1}`, draggable: 'false' })
        : el(
            'button',
            { type: 'button', disabled: !!adding(), onclick: () => pick.click() },
            adding() ? 'Adding…' : 'Add a photo',
          ),
    );
    strip.hidden = i.photos.length + adding() < 2;
    fill(
      strip,
      i.photos.map((id, n) =>
        el(
          'div',
          { class: 'card-thumb' },
          el(
            'button',
            {
              type: 'button',
              'aria-pressed': String(n === at),
              'aria-label': `Photo ${n + 1}`,
              onclick: () => {
                at = n;
                draw();
              },
            },
            el('img', { src: photoAt(id, true), alt: '', draggable: 'false' }),
          ),
        ),
      ),
      Array.from({ length: i.photos.length ? adding() : 0 }, () =>
        el('div', { class: 'card-thumb', 'aria-busy': 'true' }),
      ),
    );
  }
  function draw() {
    const id = into(p.id, 'item');
    if ((id ?? null) !== of) {
      tags.add();
      of = id ?? null;
      at = 0;
      asks = false;
      problem = '';
      if (gone && of !== gone.id) gone = null;
      for (const f of [name, notes, paid]) f.dataset.of = '';
      look.scrollTop = 0;
    }
    const i = x();
    if (i) gone = null;
    look.hidden = !i;
    none.hidden = !!i;
    back.hidden = !gone;
    off.textContent = gone
      ? `Removed ${titleOf(gone)}.`
      : id === undefined
        ? 'Plug a My items card in, and pick an item there.'
        : !kit.ready()
          ? kit.failed()
            ? ''
            : 'Getting your items…'
          : 'Pick an item in the list.';
    wrong.textContent = problem || coming.get(of)?.no || '';
    wrong.hidden = !wrong.textContent;
    bad.draw();
    more.disabled = !i || i.photos.length + adding() >= MOST.photos;
    first.hidden = !i || at === 0;
    out.hidden = !i?.photos.length;
    said.textContent = !i ? '' : adding() ? 'Adding the photo…' : kit.waits(of) ? 'Saving…' : '';
    if (!i) return;
    drawPhotos(i);
    for (const [f, v] of [
      [name, i.name],
      [notes, i.notes],
      [paid, i.paid === null ? '' : String(i.paid)],
    ])
      if (f.dataset.of !== String(of) || (document.activeElement !== f && !(f === paid && problem))) {
        if (f.value !== v) f.value = v;
        f.dataset.of = String(of);
      }
    name.placeholder = i.tags.join(', ') || 'What it is';
    tags.draw();
    steps.draw();
    box.draw();
    sure.hidden = !asks;
  }
  return { root, draw };
}
