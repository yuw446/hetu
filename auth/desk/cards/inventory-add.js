// The Add an item card of the inventory: a photo first, then tags, how many and which box. All of it can be left out but one of a photo, a name and a tag.
import { takeDrop } from '../shared/take-drop.js';
import { boxField, isPhoto, photoPicker, stepper, tagField } from './inventory-item.js';
import { LOOSE, MOST, tagsIn, titleOf } from './inventory-rules.js';
import { photoId } from './photo.js';

export function addCard(kit, p) {
  const { h, items, boxes, boxInto, change, sendPhoto } = kit,
    { el, fill, iconButton } = h;
  const fresh = () => ({ key: photoId(), tags: [], qty: 1 });
  let x = fresh(),
    files = [], // { file, url }
    box, // undefined: the one picked on the card that's plugged in
    picked = null, // that one, when it was last drawn
    last = null, // the tags of the one before
    busy = false,
    problem = '',
    left = null; // { id, files }: photos of an item that's added, which didn't get through
  const whereTo = () => {
    const id = box === undefined ? boxInto(p.id) : box;
    return id === LOOSE || !boxes().some((b) => b.id === id) ? null : id;
  };

  const photos = (some) => {
    const room = MOST.photos - files.length;
    problem = some.length > room ? `An item has at most ${MOST.photos} photos.` : '';
    files.push(...some.slice(0, room).map((file) => ({ file, url: URL.createObjectURL(file) })));
    draw();
  };
  const pick = photoPicker(h, photos);
  const pics = el('div', { class: 'inv-new' });
  const name = el('input', {
    'aria-label': 'Name',
    placeholder: 'Can stay empty',
    maxlength: String(MOST.name),
    autocomplete: 'off',
  });
  name.addEventListener('keydown', (e) => e.stopPropagation());
  name.addEventListener('input', () => draw());
  const tags = tagField(h, {
    now: () => x.tags,
    set: (t) => {
      x.tags = t;
      draw();
    },
    known: () => tagsIn(items()),
  });
  tags.typed.addEventListener('input', () => draw());
  const same = el(
    'button',
    {
      type: 'button',
      class: 'inv-same',
      hidden: true,
      onclick: () => {
        x.tags = last;
        draw();
        go.focus({ preventScroll: true });
      },
    },
    'Same tags as the last one',
  );
  const steps = stepper(h, {
    now: () => x.qty,
    least: 1,
    set: (n) => {
      x.qty = n;
      draw();
    },
  });
  const where = boxField(h, {
    boxes,
    now: whereTo,
    set: (id) => {
      box = id;
      draw();
    },
  });
  const go = el('button', { type: 'button', class: 'card-go', onclick: add }, 'Add');
  const said = el('span', { class: 'card-said', role: 'status' }),
    wrong = el('span'),
    again = el('button', { type: 'button', onclick: () => sendLeft() }, 'Try again'),
    without = el('button', { type: 'button', onclick: () => letGo() }, 'Leave out'),
    bad = el('p', { class: 'card-said bad', role: 'alert', hidden: true }, wrong, again, without),
    lost = kit.troubleLine();
  const field = (label, node, ...more) => el('div', { class: 'card-field' }, el('span', {}, label), node, more);
  const form = el(
    'div',
    { class: 'inv-form' },
    field('Tags', tags.root, same),
    el('div', { class: 'card-fields' }, field('Pieces', steps.root), field('Box', where.root)),
    field('Name', name),
  );
  const root = el(
    'div',
    { class: 'card-root' },
    el('div', { class: 'card-look text inv-item' }, pics, form),
    pick,
    bad,
    lost.root,
    el('div', { class: 'card-bar' }, go, said),
  );

  takeDrop(root, { fits: isPhoto, may: () => !busy && !left, take: photos });

  async function sendLeft() {
    busy = true;
    problem = '';
    draw();
    let why = '';
    for (const f of [...left.files]) {
      const no = await sendPhoto(left.id, f.file);
      if (no) {
        why = no; // the others may still get through
        continue;
      }
      left.files.splice(left.files.indexOf(f), 1);
      URL.revokeObjectURL(f.url);
    }
    const n = left.files.length;
    if (n) problem = `It’s added, but ${n === 1 ? 'a photo isn’t' : `${n} photos aren’t`}: ${why}`;
    else left = null;
    busy = false;
    draw();
  }
  /** Go on without the photos that don't get through. */
  function letGo() {
    for (const f of left.files) URL.revokeObjectURL(f.url);
    left = null;
    problem = '';
    draw();
  }
  async function add() {
    tags.add();
    if (busy || left || !(files.length || x.tags.length || name.value.trim())) return;
    busy = true;
    problem = '';
    said.textContent = '';
    draw();
    form.inert = true; // what's typed now would be taken for this item's, and cleared with it
    const what = { name: name.value.trim(), tags: x.tags },
      r = await change({ do: 'item-add', key: x.key, ...what, qty: x.qty, box: whereTo() });
    form.inert = false;
    if (!r.ok) {
      busy = false;
      problem = `Not added: ${r.error}`;
      return draw();
    }
    if (x.tags.length) last = x.tags;
    left = { id: r.id, files };
    x = fresh();
    files = [];
    name.value = '';
    await sendLeft();
    said.textContent = `Added ${what.name || what.tags.length ? titleOf(what) : 'it'}`;
  }

  let was = '';
  function draw() {
    const ready = kit.ready(),
      shown = busy && left ? left.files : files,
      key = JSON.stringify([shown.map((f) => f.url), busy]);
    if (key !== was) {
      was = key;
      fill(
        pics,
        shown.map((f, n) =>
          el(
            'figure',
            { 'aria-busy': String(busy) },
            el('img', { src: f.url, alt: `Photo ${n + 1}`, draggable: 'false' }),
            busy
              ? null
              : iconButton('close', `Leave photo ${n + 1} out`, () => {
                  URL.revokeObjectURL(f.url);
                  files.splice(n, 1);
                  draw();
                }),
          ),
        ),
        !busy && files.length < MOST.photos
          ? el(
              'button',
              { type: 'button', onclick: () => pick.click() },
              files.length ? 'More' : 'Take or choose a photo',
            )
          : null,
      );
    }
    const now = boxInto(p.id);
    if (now !== picked) box = undefined; // another box is picked: that one again
    picked = now;
    tags.draw();
    steps.draw();
    where.draw();
    same.hidden = !last || !!x.tags.length;
    go.disabled =
      !ready || busy || !!left || !(files.length || x.tags.length || tags.typed.value.trim() || name.value.trim());
    go.textContent = busy ? 'Adding…' : 'Add';
    bad.hidden = !problem;
    wrong.textContent = problem;
    again.hidden = without.hidden = !left;
    lost.draw();
  }
  return { root, draw };
}
