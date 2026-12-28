// What a message names of other boards, as it's found and called: for elsewhere.js, which opens it, and for what the owner reads before a press that takes
// the right to read it along (plans.js, shares.js).
import { calledOf } from '../custom/made.js';
import { chatOf } from './board-chat.js';
import { line } from './xray.js';

/** talks, made: as in agent.js. x: { what: 'card' or 'board', id }. */
export function makeNamed({ talks, made }) {
  const find = (e, { what, id }) => talks.at(e, what === 'board' ? chatOf(id) : id),
    theirs = (e, at) => made.foreign(e, at),
    closed = (e, at) => at.closed || (!at.board && talks.shut(e)(at.p)),
    called = (e, { p }) => line(p.name || p.title || (p.made && made.get(e, p.made)?.name) || calledOf(p.app), 80),
    boardName = (e, id) => line(talks.at(e, chatOf(id))?.b.name || 'a board that’s gone', 80);
  /** Those that can be read now and aren't on the board but. */
  const open = (e, all, but) =>
    all.filter((x) => {
      const at = find(e, x);
      return at && at.b.id !== but && !theirs(e, at) && !closed(e, at);
    });
  /** The same in words: { name, on: a card's board }. */
  const say = (e, all, but) =>
    open(e, all, but).map((x) => {
      const on = boardName(e, find(e, x).b.id);
      return x.what === 'board' ? { name: on } : { name: called(e, find(e, x)), on };
    });
  return { find, theirs, closed, called, boardName, open, say };
}
