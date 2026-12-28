// An AI's changes to one board as they stand in the window of all that waits (all-waits.js). What waits, and every answer to it, is board-gate.js's.
import { toastList } from '../shared/toast.js';

export const changes = (n) => `${n} ${n === 1 ? 'change' : 'changes'}`;
const LASTS = 20_000; // ms the notice with Undo stays, as the bar on the board says it

/** A row for each: x, one of the gate's offers. who(x): the AI's name. */
export const boardRows = (offers, who) =>
  offers.map((x) => ({
    id: x.id,
    icon: 'board',
    title: x.name,
    line: `${x.stamp || x.slow ? changes(x.lines.length || x.n) : 'Can’t be done any more'} · ${who(x)}`,
    x,
  }));

/** The notice after Apply, with Undo. */
function tell(h, x, n, answer) {
  let box = null;
  const show = (text, bad, act) => {
    box = toastList(h, { over: box, lasts: LASTS, rows: [{ icon: 'board', colour: 'inherit', text, bad, act }] });
  };
  const undo = async (e) => {
    const b = e.currentTarget;
    b.disabled = true;
    b.setAttribute('aria-busy', 'true');
    const no = await answer({ do: 'undo', id: x.id });
    show(no ? 'Nothing was undone' : `“${x.name}” is as it was before`, no, null);
  };
  show(`${changes(n)} made on “${x.name}”`, '', {
    label: 'Undo',
    icon: 'undo',
    about: `Undo what changed on “${x.name}”`,
    go: undo,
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
    const is = `${x.stamp} ${x.n} ${!!x.slow}`;
    if (is === key) return false;
    key = is;
    fill(list, x.lines.map(line));
    return true;
  }
  fresh(row);
  return {
    node,
    fresh,
    head: () => ({
      title:
        x.stamp || x.slow
          ? `${who(x)} suggested ${changes(x.lines.length || x.n)} to “${x.name}”`
          : `What ${who(x)} suggested for “${x.name}” can’t be done any more`,
      when: ago(x.at),
    }),
    foot: () => ({
      left: way,
      says: x.slow ? 'Hetu is too busy to check them just now' : '',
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
          if (!no) tell(h, its, its.lines.length, answer);
          return no;
        },
      },
    }),
  };
}
