// An AI's changes to one board as they stand in the window of all that waits (all-waits.js). What waits, and every answer to it, is board-gate.js's.
import { toastList } from '../shared/toast.js';
import { listed } from './read-for.js';

export const changes = (n) => `${n} ${n === 1 ? 'change' : 'changes'}`;
/** What they use first, on its card, before the rest can be applied (change-sets.js on the server): a new site, rows, or code that's open. Or ''. */
export const firstOf = ({ its }) =>
  its?.length
    ? its.every((c) => c.open)
      ? `Close the code of ${listed(its.map((c) => `“${c.name}”`))} in the editor first`
      : `Use the new code of ${listed(its.map((c) => `“${c.name}”`))} on the card first`
    : '';
/** Whether it can still be done, now or after that. */
export const stands = (x) => !!(x.stamp || x.slow || x.its);
/** One that's new code only is in the list of updates, as one row there. */
const isUpdate = (x) => x.set && x.stamp && x.lines.every((l) => l.do === 'code');
const LASTS = 20_000; // ms the notice with Undo stays, as the bar on the board says it

/** A row for each: x, one of the gate's offers. who(x): the AI's name. */
export const boardRows = (offers, who) =>
  offers
    .filter((x) => !isUpdate(x))
    .map((x) => ({
      id: x.id,
      icon: 'board',
      title: x.name,
      line: `${stands(x) ? changes(x.lines.length || x.n) : 'Can’t be done any more'} · ${who(x)}`,
      x,
    }));

/** The notice after Apply, with Undo. says: what was done. undo(): answers what went wrong, or ''. */
export function toldDone(h, { icon, says, name, undo }) {
  let box = null;
  const show = (text, bad, act) => {
    box = toastList(h, { over: box, lasts: LASTS, rows: [{ icon, colour: 'inherit', text, bad, act }] });
  };
  show(says, '', {
    label: 'Undo',
    icon: 'undo',
    about: `Undo what changed on “${name}”`,
    async go(e) {
      const b = e.currentTarget;
      b.disabled = true;
      b.setAttribute('aria-busy', 'true');
      const no = await undo();
      show(no ? 'Nothing was undone' : `“${name}” is as it was before`, no, null);
    },
  });
}

/** h: { el, fill, iconButton }. line(x): a change as a row. answer(body): ask the server; answers what went wrong, or ''. ago(at). go(board): show it. */
export function boardPart(h, { line, who, ago, answer, go }, row, frame) {
  const { el, fill } = h;
  let x = null,
    key = '';
  const list = el('ol', {}),
    // A card's name leads to it, and the words "See the code" to its editor: both are under this window.
    leave = (e) => e.target.closest('.talk-card, .talk-word') && frame.close(),
    node = el('div', { class: 'talk-board', onclick: leave }, list),
    way = el(
      'button',
      {
        type: 'button',
        class: 'plain',
        onclick: () => {
          frame.close();
          go(x.board);
        },
      },
      'Show the board',
    );
  function fresh(now) {
    x = now.x;
    const is = `${x.stamp} ${firstOf(x)} ${x.n} ${!!x.slow}`;
    if (is === key) return false;
    key = is;
    fill(
      list,
      x.lines.map((l) => line(l, true)),
    );
    return true;
  }
  fresh(row);
  return {
    node,
    fresh,
    head: () => ({
      title: stands(x)
        ? `${who(x)} suggested ${changes(x.lines.length || x.n)} to “${x.name}”`
        : `What ${who(x)} suggested for “${x.name}” can’t be done any more`,
      when: ago(x.at),
    }),
    foot: () => ({
      left: way,
      says: x.slow ? 'Hetu is too busy to check them just now' : firstOf(x),
      no: {
        label: 'Leave it',
        title: 'The board stays as it is, and this goes off the list',
        go: () => answer({ do: 'cancel', id: x.id }),
      },
      yes: x.stamp && {
        label: 'Apply',
        go: async () => {
          const its = x,
            no = await answer({ do: 'apply', id: its.id, stamp: its.stamp, n: its.n });
          if (!no)
            toldDone(h, {
              icon: 'board',
              says: `${changes(its.lines.length)} made on “${its.name}”`,
              name: its.name,
              undo: () => answer({ do: 'undo', id: its.id }),
            });
          return no;
        },
      },
    }),
  };
}
