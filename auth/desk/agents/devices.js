// Their computers behind the one icon that stands for them among those of who's here (who.js): a list with what each is doing, and from there
// the work of one (work.js). The names are what they or the computer's own system called them, so they're only ever put in as text.
import { icon } from '../shared/icons.js';
import { behind, workView } from './work.js';

const REST = 200, // ms the mouse rests on the icon before the list opens, and how long it may be off both before it goes
  LEAVE = 300;

const busy = (c) => c.on && !!(c.cards.length || c.line?.length);
/** Those that count: connected, or away with something waiting for them. */
export const there = (computers) => computers.filter((c) => c.on || c.pending?.length);
/** What one is doing, in a line. nameOf(card): what a card is called. */
export function doesNow(c, nameOf) {
  const n = behind(c),
    waits = n ? `, ${n} waiting` : '';
  if (!c.on) return `Not connected${waits}`;
  if (!busy(c)) return `Connected${waits}`;
  const card = c.line?.length ? c.line[0].card : c.cards[0];
  return `Working on ${card ? nameOf(card) : 'a try from Settings'}${waits}`;
}
/** All of them as one icon, as who.js draws it, or null without any. here(c): whether it has to do with the board in view. */
export function asOne(computers, here, nameOf) {
  const all = there(computers);
  if (!all.length) return null;
  const one = all.length === 1,
    says = all.map((c) => (one ? doesNow(c, nameOf) : `${c.name}. ${doesNow(c, nameOf)}`));
  return {
    key: 'machines',
    kind: 'machine',
    face: 'laptop',
    count: all.length,
    name: one ? all[0].name : `Your ${all.length} devices`,
    state: all.some(busy) ? 'on' : all.some((c) => c.on) ? '' : 'off',
    away: !all.some(here),
    does: says.join('; '),
  };
}

/** What the icon opens. kit: what workView needs. picked(): one was chosen, so it's not only a look any more. */
export function devicesView(h, kit, picked) {
  const { el, fill, iconButton } = h,
    list = el('ul', { class: 'devices' }),
    root = el('div', { class: 'devices-in' }),
    rows = new Map();
  let all = [],
    chosen = '',
    work = null,
    shows = null; // the computer whose work is shown, '' for the list
  const choose = (id) => {
    const from = chosen;
    chosen = id;
    picked();
    draw();
    (id ? root.querySelector('.devices-head button') : rows.get(from)?.button)?.focus({ preventScroll: true });
  };
  function rowOf(c) {
    if (!rows.has(c.id)) {
      const name = el('b', {}),
        does = el('small', {}),
        button = el('button', { type: 'button', onclick: () => choose(c.id) }, name, does, el('i', {}), icon('back'));
      rows.set(c.id, { root: el('li', {}, button), button, name, does });
    }
    const r = rows.get(c.id),
      says = doesNow(c, kit.nameOf);
    if (r.name.textContent !== c.name) r.name.textContent = c.name;
    if (r.does.textContent !== says) r.does.textContent = says;
    r.button.className = `device ${busy(c) ? 'on' : c.on ? '' : 'off'}`;
    return r.root;
  }
  function draw() {
    // With only one there's nothing to choose from, so its work is what opens.
    const c = all.length === 1 ? all[0] : all.find((x) => x.id === chosen),
      is = c ? `${c.id} ${all.length > 1}` : '';
    if (!c) {
      chosen = '';
      const now = all.map(rowOf);
      if (now.length !== list.children.length || now.some((n, i) => list.children[i] !== n)) fill(list, now);
    }
    if (is !== shows) {
      shows = is;
      work = c ? workView(h, kit) : null;
      fill(
        root,
        c
          ? el(
              'div',
              { class: 'devices-one' },
              el(
                'div',
                { class: 'devices-head' },
                all.length > 1 ? iconButton('back', 'All devices', () => choose('')) : null,
                el('b', {}, c.name),
              ),
              work.root,
            )
          : list,
      );
    }
    work?.refresh(c);
  }
  return {
    root,
    refresh: (computers) => {
      all = there(computers);
      draw();
    },
    tick: () => work?.tick(),
  };
}

/** Opens it while the mouse rests on the icon, and lets it go once the mouse has left both. look: { free(): nothing else is open there, open(), looking(): it's open and nothing in it was pressed, close() }.
 *  Answers a function that takes the icon. */
export function onHover(card, look) {
  let timer = 0;
  const later = (what, ms) => {
      clearTimeout(timer);
      timer = setTimeout(what, ms);
    },
    mouse = (then) => (e) => e.pointerType === 'mouse' && then(e),
    leave = mouse(() => later(() => look.looking() && look.close(), LEAVE));
  card.addEventListener(
    'pointerenter',
    mouse(() => clearTimeout(timer)),
  );
  card.addEventListener('pointerleave', leave);
  return (button) => {
    button.addEventListener(
      'pointerenter',
      mouse((e) => {
        clearTimeout(timer);
        if (!e.buttons) later(() => button.isConnected && look.free() && look.open(), REST);
      }),
    );
    button.addEventListener('pointerleave', leave);
    button.addEventListener('click', () => clearTimeout(timer));
  };
}
