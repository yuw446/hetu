// Everything that waits for their yes, in one place: a row at the foot of the boards' bar with how many there are, and the window it opens (all-waits-window.js).
//
// It holds only the list. Each source keeps its own rules: it says what waits, draws one of them, and answers a press by its own call to the server, with the same
// checks as on the card or the board. So nothing here can say yes to anything, and an answer given elsewhere takes it off here.
//
// One for the whole page, as updating.js is in custom, since the bar, the cards' updates and the connected AIs each need it.
import { icon } from '../shared/icons.js';

/** The sources, in the order they're listed, each with its heading. A new one has a line here, and calls waiting.source(). */
const GROUPS = {
  boards: 'Changes',
  chats: 'Changes',
  cards: 'Changes',
  routines: 'Changes',
  asks: 'Questions',
  uses: 'Questions',
};
const NAME = 'Waiting for you';

const sources = {};
let desk = null, // what desk.js hands over
  signs = [], // what shows how many there are
  open = null; // the window, while it's there

/** What waits: [{ key, source, group, id, icon, title, line }]. */
const rows = () =>
  Object.entries(GROUPS).flatMap(([source, group]) =>
    (sources[source]?.list() ?? []).map((r) => ({ ...r, source, group, key: `${source} ${r.id}` })),
  );

export const waiting = {
  /** desk: { ui, el, fill, iconButton, openPart }. Puts its row, its icon and what a phone shows of it in ui: waits, fewWaits, listWaits and nowWaits. */
  start(its) {
    desk = its;
    const { el, iconButton, ui } = desk,
      row = (name) =>
        el(
          'button',
          { class: `tab ${name}`, type: 'button', 'aria-haspopup': 'dialog', onclick: () => waiting.open() },
          name === 'tab-foot' ? el('span', { class: 'tab-mark' }, icon('checklist')) : icon('checklist'),
          el('span', { class: 'tab-name' }, 'Waiting'),
        );
    ui.waits = row('bar-docs bar-waits');
    ui.listWaits = row('tab-foot');
    ui.fewWaits = iconButton('checklist', NAME, () => waiting.open(), { 'aria-haspopup': 'dialog' });
    ui.nowWaits = el('span', { class: 'now-waits', title: NAME, hidden: true });
    signs = [ui.waits, ui.listWaits, ui.fewWaits];
    waiting.fresh();
  },
  /**
   * list(): what waits there, [{ id, icon, title, line }], with no more of it than those words. part(row, frame): draws one, or a promise of that:
   * { node, head(): { title, when }, foot(): { left, says, no, also, yes }, fresh(row): it's this now; answers whether what they read is another }.
   * no, yes and also, another yes: { label, title, off, go() }, where go answers what went wrong in words, or ''. frame: { changed(): read head and foot again, close(), kept: a Map for as long as the window is open }.
   */
  source(name, { list, part }) {
    sources[name] = { list, part };
    waiting.fresh();
  },
  /** Something came, went or changed. */
  fresh() {
    if (!desk) return;
    const n = rows().length,
      says = n ? `${NAME}: ${n}` : NAME;
    for (const b of signs) {
      const number = b.querySelector('.waits');
      if (b.title === says && !!number === !!n) continue;
      b.title = says;
      b.setAttribute('aria-label', says);
      b.classList.toggle('asks', !!n);
      if (b === desk.ui.fewWaits) continue; // a dot there
      if (!n) number?.remove();
      else if (number) number.textContent = String(n);
      else b.append(desk.el('span', { class: 'waits' }, String(n)));
    }
    desk.ui.nowWaits.hidden = !n;
    open?.fresh();
  },
  /** Open the list, at one of them or the first of a source. */
  async open(source = '', id = '') {
    const busy = () => open || document.querySelector('dialog[open]');
    if (busy()) return;
    const from = document.activeElement;
    await desk.openPart('agents/all-waits-window.js', ({ openWaiting }) => {
      if (busy()) return;
      open = openWaiting(desk, {
        name: NAME,
        rows,
        part: (row, frame) => sources[row.source].part(row, frame),
        at: rows().find((r) => r.source === source && (!id || r.id === id))?.key,
        restore: from === document.body ? null : from,
        closed: () => {
          open = null;
        },
      });
    });
  },
};
