// "Update all": when new versions of several cards wait, or linked stacks whose original changed, a bar at the bottom of the board says so and opens the list (updates.js),
// which is a row in the window of all that waits (agents/all-waits.js). One alone is in there too.
// Every update is still a press of its own to the server, by the same way as the button on the card, so all that refuses one there refuses it here.
//
// One for the whole page, as linking.js is, since the look for changes, a card's strip and the bar each need it.
import { waiting } from '../agents/all-waits.js';
import { linking } from '../boards/linking.js';
import { get } from '../shared/parts.js';
import { cardsIn, counted, takeable, updatesOf } from './update-rules.js';

const LATER = 'hetu-updates-later', // the ones there were when the bar was closed, for this tab
  FEW = 2; // one alone is updated on its card
let desk = null, // what desk.js hands over
  offered = [];
const taken = new Set(); // those they took here, by key, until the server's list is without them

const all = () =>
  updatesOf({
    offered,
    stacks: linking.behind(),
    boards: desk.S.boards,
    marked: desk.marked,
    current: desk.S.current,
  });
const listed = () => all().filter((r) => !taken.has(r.key));
const putOff = () => {
  try {
    return JSON.parse(sessionStorage.getItem(LATER)) || [];
  } catch {
    return [];
  }
};
const close = () => void (desk.ui.updates.hidden = true);

export const updates = {
  start(its) {
    desk = its;
    linking.changed = () => updates.see();
    waiting.source('cards', {
      list() {
        const list = desk.S.boards.length ? listed() : [];
        return list.length
          ? [
              {
                id: 'all',
                icon: 'puzzle',
                title: `${counted(list)} to update`,
                line: list.flatMap((r) => (r.parts || [r]).map((p) => desk.titleOf(p.pane))).join(', '),
                list,
              },
            ]
          : [];
      },
      part: async (row, frame) =>
        (await get('custom/updates.js')).updatesPart({ ...desk, taken: (key) => taken.add(key) }, row, frame),
    });
  },
  /** What the server says waits. Answers it with what each card's strip shows of "Update all": { n, open }. */
  heard(now) {
    offered = now;
    const there = all().map((r) => r.key);
    for (const key of taken) if (!there.includes(key)) taken.delete(key);
    updates.see();
    const list = listed(),
      n = cardsIn(list);
    return takeable(list) < FEW ? now : now.map((x) => (x.whole ? { ...x, all: { n, open: updates.open } } : x));
  },
  /** The bar, on a board that has some of them. It comes back when there's another one. */
  see() {
    if (!desk?.S.boards.length) return;
    const list = listed(),
      n = cardsIn(list),
      off = putOff(),
      here = list.some((r) => !r.alone && r.board.id === desk.S.current);
    waiting.fresh();
    if (takeable(list) < FEW || !here || desk.S.offline || list.every((r) => off.includes(r.key))) return close();
    const bar = desk.ui.updates,
      says = `${n} ${list.every((r) => r.alone || r.stack) ? 'stacks' : 'cards'} have an update`;
    if (!bar.hidden && bar.dataset.says === says) return; // so a press isn't lost
    bar.dataset.says = says;
    desk.fill(
      bar,
      desk.el('span', { role: 'status' }, says),
      desk.el(
        'button',
        { type: 'button', class: 'picked-fold', 'aria-haspopup': 'dialog', onclick: () => updates.open() },
        'Update all…',
      ),
      desk.iconButton('close', 'Not now', () => {
        close();
        try {
          sessionStorage.setItem(LATER, JSON.stringify(listed().map((r) => r.key)));
        } catch {}
      }),
    );
    bar.hidden = false;
  },
  /** The list, in the window of all that waits (agents/all-waits.js). */
  open: () => waiting.open('cards'),
};
