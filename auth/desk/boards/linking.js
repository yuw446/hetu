// Linked copies of a stack, on the page: the mark beside a stack's name, with its menu, and making a copy. The rules are in linked-rules.js, and the
// server carries changes over (src/boards/linked.js). The page only says what there is, and asks.
//
// One for the whole page, since a stack's bar, its menu and the look for changes each need it. passing.js starts it with what it needs of the desk.
import { api, OPEN } from '../shared/api.js';
import { icon } from '../shared/icons.js';
import { openMenu } from '../shared/menu.js';
import { inTheWay } from './linked-rules.js';
import { ownId } from './nest.js';
import { short } from './undo.js';

const FAILED = 'That didn’t work. Try again in a moment.',
  MANY = 6, // of its own, before the rest go in a list of their own
  FIELDS = {
    colour: 'colour',
    edge: 'border',
    edgeColour: 'border’s colour',
    name: 'name',
    title: 'name',
    value: 'value',
    made: 'code',
    front: 'front',
    view: 'front',
    faces: 'sockets',
    names: 'sockets’ names',
    sockets: 'sockets',
    controls: 'side controls',
    low: 'least',
    high: 'most',
    dial: 'label and look',
  };
let desk = null,
  all = [], // as list() of src/boards/linked.js gives it
  rev = '',
  look = null; // looks for changes at once: what was asked here may have changed this board
const works = () => !OPEN && desk && !desk.S.home,
  copyAt = (id) => all.find((x) => x.stack === ownId(id)),
  copiesOf = (id) => all.filter((x) => x.of === ownId(id)),
  boardNamed = (id) => desk.S.boards.find((b) => b.id === id)?.name || 'another board',
  paneOn = (board, id) => desk.S.boards.find((b) => b.id === board)?.layout.panes.find((p) => p.id === id);
const words = (name) =>
  name
    .replace(/^at-/, '')
    .replace(/([a-z])([A-Z])/g, '$1 $2')
    .replace(/[_-]+/g, ' ')
    .toLowerCase()
    .replace(/^./, (c) => c.toUpperCase());
/** What a value is called: by its control on the card, while that's on the page, or else by the name it's saved under. */
function called(own) {
  if (own.what === 'field') return words(FIELDS[own.name] || own.name);
  const [shapes, shape, ...more] = own.name.split('/'),
    name = shapes === 'hetu:shapes' ? more.join('/') : own.name,
    control = (look?.made()?.controls(own.card) || []).find((c) => c.name.replace(/^at-/, '') === name);
  if (!name) return 'What it saved';
  return `${control?.label || words(name)}${name === own.name ? '' : `, ${words(shape).toLowerCase()}`}`;
}

/** What Update brings, in words. */
function coming(x) {
  const some = (n, one, more) => (n ? `${n} ${n === 1 ? one : more}` : '');
  return (
    [
      some(x.cards, 'new card', 'new cards'),
      some(x.gone, 'card gone', 'cards gone'),
      some(x.cords, 'new cord', 'new cords'),
      some(x.pulled, 'cord gone', 'cords gone'),
      some(x.changes, 'change', 'changes'),
    ]
      .filter(Boolean)
      .join(', ') || 'nothing new'
  );
}

async function ask(path, body) {
  const r = await api(`/desk/api/linked-stacks${path}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  })
    .then(async (r) => ({ ...(await r.json().catch(() => ({}))), ok: r.ok }))
    .catch(() => ({}));
  if (r.linked) take(r.linked);
  return r;
}
/** Do something with a copy, once what's here is saved. */
async function act(path, body, says) {
  if (desk.held(body.stack)) return;
  await desk.flush().catch(() => {});
  await look?.made()?.kept(desk.board().layout.panes.map((p) => p.id));
  const r = await ask(path, body);
  desk.flash(r.ok ? says : r.error || FAILED);
  if (r.ok) look?.now();
}
async function goTo(board, id) {
  if (desk.S.current !== board) await desk.switchBoard(board);
  requestAnimationFrame(() => desk.paneById(id) && desk.flyTo([id]));
}
function take(list) {
  all = list;
  for (const [id, node] of desk.paneEls) if (node.classList.contains('folder')) linking.mark(node, id);
  linking.changed();
}

/** The menu of the mark on a stack. */
function menuOf(id) {
  const c = copyAt(id),
    copies = copiesOf(id),
    items = [];
  if (c) {
    const from = !c.gone && paneOn(c.from, c.of),
      name = from?.title ? `“${short(from.title)}”` : 'a stack',
      back = (o) => {
        const p = paneOn(c.board, o.card),
          card = o.card === c.stack ? 'Stack' : p?.name || p?.title || 'Card';
        return {
          label: `${short(card)}: ${called(o)}`,
          says: o.what === 'value' ? `${o.now} → ${o.there}` : '',
          icon: 'back',
          onSelect: () => act('/clear', { stack: c.stack, card: o.card, what: o.what, name: o.name }, 'It’s the original’s again.'),
        }; // prettier-ignore
      };
    items.push(
      { hint: true, label: c.gone ? 'The stack it followed is gone' : `Follows ${name} on ${boardNamed(c.from)}` },
      c.gone ? null : { label: 'Go to the original', icon: 'linked', onSelect: () => goTo(c.from, c.of) },
      c.behind
        ? {
            label: 'Update from the original',
            icon: 'loop',
            onSelect: () => act('/update', { stack: c.stack, sum: c.comes.sum }, 'Updated from the original.'),
          }
        : null,
      c.behind ? { hint: true, label: `${c.ai ? 'By an AI: ' : 'What comes: '}${coming(c.comes)}` } : null,
      c.without
        ? {
            hint: true,
            label: `${c.without} card${c.without === 1 ? '' : 's'} of the original can’t come along`,
          }
        : null,
      'sep',
      ...(c.own.length
        ? [{ hint: true, label: 'Its own here. Press one to use the original’s' }, ...c.own.slice(0, MANY).map(back)]
        : []),
      c.own.length > MANY
        ? { label: `${c.own.length - MANY} more`, icon: 'more', items: () => c.own.slice(MANY).map(back) }
        : null,
      'sep',
      c.own.length
        ? {
            label: 'Give these to the original',
            icon: 'up',
            onSelect: () => act('/hand-up', { stack: c.stack }, 'The original has these now, and so do all its copies.'),
          } // prettier-ignore
        : null,
      {
        label: 'Stop following',
        icon: 'unlinked',
        onSelect: () => act('/stop', { stack: c.stack }, 'It’s a stack of its own now.'),
      },
    );
  }
  if (copies.length)
    items.push(
      'sep',
      { hint: true, label: `Used in ${copies.length} other place${copies.length === 1 ? '' : 's'}` },
      ...copies.map((x) => ({
        label: boardNamed(x.board),
        says: x.behind ? 'waits for an update' : x.own.length ? `${x.own.length} of its own` : '',
        icon: 'linkedone',
        onSelect: () => goTo(x.board, x.stack),
      })),
    );
  return items;
}

export const linking = {
  copy: () => {}, // takes a stack to be pasted (copying.js)
  start(it) {
    desk = it;
  },
  changed: () => {}, // hears when the list is another (updating.js in custom)
  /** The copies that wait for Update: [{ stack, board, sum, says, ai }]. */
  behind: () =>
    all
      .filter((x) => x.behind)
      .map((x) => ({ stack: x.stack, board: x.board, sum: x.comes.sum, says: coming(x.comes), ai: !!x.ai })),
  /** Press Update on one, as behind() told it: { ok, error }. */
  async update({ stack, sum }) {
    await desk.flush().catch(() => {});
    await look?.made()?.kept(desk.board().layout.panes.map((p) => p.id));
    return ask('/update', { stack, sum });
  },
  /** What the server says with the changes. it: { now(): look for changes, made(): the custom cards, or undefined }. */
  heard(now = '', it) {
    look = it;
    if (now === rev || !works()) return;
    rev = now;
    if (!now) return take([]);
    api('/desk/api/linked-stacks')
      .then((r) => (r.ok ? r.json() : null))
      .then((r) => r && take(r.linked))
      .catch(() => {
        rev = '';
      });
  },
  /** Show on a stack's bar that it follows another, or is followed. */
  mark(node, id, size = () => 1) {
    const c = copyAt(id),
      n = copiesOf(id).length,
      had = node.querySelector(':scope > .pane-bar > .link-mark');
    if (!c && !n) return had?.remove();
    const says = c
      ? c.behind
        ? 'Follows another stack, which changed since'
        : c.gone
          ? 'The stack it followed is gone'
          : 'Follows another stack'
      : `Used in ${n} other place${n === 1 ? '' : 's'}`;
    const b = had || desk.el('button', { class: 'link-mark', type: 'button', 'aria-haspopup': 'menu' });
    b.replaceChildren(c ? icon('linkedone') : icon('linked'));
    b.title = says;
    b.setAttribute('aria-label', says);
    b.classList.toggle('behind', !!c?.behind);
    if (had) return;
    b.addEventListener('click', async () => {
      const at = b.getBoundingClientRect(),
        open = () => openMenu(at.left, at.bottom + 4, menuOf(id), { title: says, icon, size: size(), restore: b });
      const r = await api('/desk/api/linked-stacks')
        .then((r) => (r.ok ? r.json() : null))
        .catch(() => null); // a value may have changed since
      if (r) all = r.linked;
      if (b.isConnected) open();
    });
    node.querySelector(':scope > .pane-bar > .title').after(b);
  },
  /** In a stack's menu. */
  item(p) {
    if (!works() || p.board) return null;
    return {
      label: 'Copy as linked',
      icon: 'linked',
      disabled: desk.S.offline,
      onSelect: () => {
        const n = inTheWay(desk.board().layout, p.id).length;
        if (n)
          return desk.flash(
            `This stack has ${n === 1 ? 'a card' : `${n} cards`} with a text, a list or a file of ${n === 1 ? 'its' : 'their'} own, which a linked copy can’t follow yet. Take ${n === 1 ? 'it' : 'them'} out of the stack first, or duplicate the stack.`,
          );
        linking.copy(p.id);
      },
    };
  },
};
