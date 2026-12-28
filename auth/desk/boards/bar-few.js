// The rows at the foot of the side bar (Find a board, New board, New group, Waiting, System, the docs), folded into one row of icons, so the
// boards get their room. Whether they are goes with the account (tab-folds.js). An icon presses the row it stands for. The button for a
// narrow bar comes into the icons' row itself (bar-few.css). The shield of the agents they trust goes away, but never without a sign: the
// arrow has a dot and says who, and the list is in the Hetu menu. What has to be read stays a row: safe mode, unlocked cards, stopped
// runs, runs used up and the cards pinned there.
// A narrow bar has no room for a row of icons: there the rows are only away.
import { icon, setIcon } from '../shared/icons.js';
import { openMenu } from '../shared/menu.js';

const OUT = 120; // how long what goes takes to fade, in ms; what comes fades in by bar-few.css

/** desk: el, iconButton, ui, STILL and tabs, by the names they have there. folds: tab-folds.js. */
export function makeBarFew(desk, folds) {
  const { el, iconButton, ui } = desk;
  const row = (what) => ui.tabs.querySelector(`:scope > ${what}`);
  const find = iconButton('search', 'Find a board (⌘K or Ctrl K)', () => row('.tab-find').click()),
    add = iconButton('plus', 'New board', () => {
      const group = row('.tab-new-set');
      if (!group) return row('.tab-add:not(.tab-find)').click();
      const r = add.getBoundingClientRect();
      openMenu(
        r.left,
        r.top,
        [
          { label: 'New board', icon: 'plus', onSelect: () => row('.tab-add:not(.tab-find, .tab-new-set)').click() },
          { label: 'New group', icon: 'folder', onSelect: () => row('.tab-new-set').click() },
        ],
        { title: 'New', icon: (x) => x && icon(x), restore: add, up: true },
      );
    }),
    routines = iconButton('clock', 'Routines', () => ui.routineRow.open(routines), { 'aria-haspopup': 'dialog' }),
    system = iconButton('vitals', 'System', () => ui.system.click(), { class: 'icon few-system' }),
    docs = iconButton('book', '洛书 Docs', () => ui.docs.click()),
    icons = el(
      'div',
      { class: 'bar-few', role: 'group', 'aria-label': 'Boards and Hetu' },
      find,
      add,
      ui.fewWaits,
      routines,
      system,
      docs,
    ),
    turn = iconButton('unfold', '', () => fold(!folds.few()), { class: 'icon few-turn' });
  ui.fewDocs = docs; // where the docs' window gives the keyboard back to

  let going = 0;
  /** What the arrow says, and its dot while the shield is folded away. */
  function says() {
    const few = ui.bar.classList.contains('few'),
      trusts = few && !ui.trusted.hidden,
      text = few ? 'Show these as rows' : 'Fold these rows into icons',
      all = trusts ? `${text}. ${ui.trusted.getAttribute('aria-label')}` : text;
    turn.classList.toggle('trusts', trusts);
    turn.toggleAttribute('data-own-look', trusts); // like the shield's: no look can hide it (looks.js)
    turn.setAttribute('aria-label', all);
    turn.title = all;
  }
  new MutationObserver(says).observe(ui.trusted, { attributeFilter: ['hidden', 'aria-label'] }); // trust.js says who, at any time
  function show() {
    const few = folds.few();
    ui.bar.classList.toggle('few', few);
    turn.setAttribute('aria-expanded', String(!few));
    says();
  }
  function fold(few) {
    folds.setFew(few);
    clearTimeout(going);
    if (desk.STILL.matches) return show();
    ui.bar.classList.remove('few-in');
    ui.bar.classList.add('few-out');
    going = setTimeout(() => {
      ui.bar.classList.remove('few-out');
      ui.bar.classList.add('few-in');
      show();
      going = setTimeout(() => ui.bar.classList.remove('few-in'), 200);
    }, OUT);
  }
  const same = (to, from, ...names) => {
    for (const n of names) {
      const v = from.getAttribute(n);
      if (v === null) to.removeAttribute(n);
      else to.setAttribute(n, v);
    }
  };
  /** After the bar was drawn: the icons say what their rows say. */
  function draw() {
    if (!icons.isConnected) {
      ui.safe.before(icons);
      ui.bar.append(turn);
    }
    const plus = row('.tab-add:not(.tab-find, .tab-new-set)');
    find.hidden = !row('.tab-find');
    add.hidden = !plus;
    if (row('.tab-new-set')) add.setAttribute('aria-haspopup', 'menu');
    else add.removeAttribute('aria-haspopup');
    routines.hidden = !ui.routineRow || ui.routineRow.node.hidden;
    routines.classList.toggle('asks', !!ui.routineRow?.news());
    if (!routines.hidden) same(routines, ui.routineRow.node, 'aria-label', 'title');
    ui.fewWaits.hidden = !ui.waits.isConnected; // none on a board without a sign-in
    system.hidden = ui.system.hidden;
    if (!ui.system.hidden) {
      const name = ui.system.title,
        n = ui.system.querySelector('.waits')?.textContent;
      setIcon(system, ui.system.dataset.icon, n ? `${name}. Chains waiting for your yes: ${n}` : name);
      system.classList.toggle('asks', !!n);
      system.style.setProperty('--theme', ui.system.style.getPropertyValue('--theme'));
      same(system, ui.system, 'data-board', 'aria-current');
    }
    docs.hidden = ui.docs.hidden;
    same(docs, ui.docs, 'aria-current');
    same(docs, ui.docsRow, 'data-board');
    if (!going || !ui.bar.matches('.few-out')) show();
  }
  return { draw };
}
