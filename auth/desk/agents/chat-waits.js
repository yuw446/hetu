// What Claude Code suggests in the Work chats, as it stands in the window of all that waits (all-waits.js): changes to a board or to a note, a plan for a board, and
// work for several cards. What each says, and every answer to it, is that of its own file, as in the chat it came from.
import { toastList } from '../shared/toast.js';
import { cardChip } from './card-chip.js';
import { changes, toldDone } from './board-waits.js';
import { render } from '../notes/markdown.js';

const cardsIn = (n) => `${n} ${n === 1 ? 'card' : 'cards'}`;

/**
 * h: { el, fill, iconButton, icon }. talks: its offers, { boards, edits, plans, shares, told, startSoon } (talks.js).
 * desk: { place(chat): { board: its board's name, chat: the chat's in words }, card(id), board(id): a board's name, here(id): whether that card is on the open board }.
 * Answers { list(), part(row, frame) }, for waiting.source().
 */
export function chatWaits(h, { boards, edits, plans, shares, told, startSoon }, desk) {
  const { el, fill, icon } = h,
    tell = (text, bad = false) =>
      text &&
      toastList(h, {
        rows: [{ icon: 'chat', colour: 'inherit', text: bad ? 'Nothing was changed' : text, bad: bad ? text : '' }],
      });
  /** What a plan is drawn with: its words, with the cards in it by their names, and the board's too for one that isn't on the board in the title. */
  const wordsOn = (board) => ({
    board: desk.board,
    words: (text) =>
      el(
        'div',
        { class: 'notes-view' },
        render(text, {
          onWiki(key) {
            const c = desk.card(key.replace(/^card:/, ''));
            return c
              ? cardChip({ el, icon }, { ...c, on: c.on === board ? '' : c.on }, `Go to ${c.name}`, () => c.go())
              : el('span', {}, 'a card that’s gone');
          },
        }),
      ),
  });
  const planned = (x, at) => (x.to && desk.board(x.to)) || at.board; // the board a plan is for
  const suggested = (x) => `Claude Code suggested ${changes((x.lines || x.parts).length)} to`;
  /** Each kind: icon, name and what of a row, title, draws(x), no and yes: [what its button says, what the answer is called], can(x): whether it can be said yes to, answer(x, what, told), done(x, at): the notice after a yes, undo(x, told). */
  const KINDS = {
    board: {
      all: boards.waits,
      icon: 'board',
      what: (x) => (x.stamp || x.after ? changes(x.lines.length) : x.slow ? 'Changes' : 'Can’t be done any more'),
      title: (x, at) => (x.stamp || x.after ? `${suggested(x)} “${at.board}”` : `Suggested changes to “${at.board}”`),
      draws: (x) => boards.says(x, told, tell, (l) => desk.here(l.card)),
      no: ['Leave it', 'cancel'],
      yes: () => ['Apply', 'apply'],
      can: (x) => x.stamp,
      answer: boards.answer,
      done: (x, at) => `${changes(x.lines.length)} made on “${at.board}”`,
      undo: boards.undo,
    },
    note: {
      all: edits.waits,
      icon: 'note',
      name: (x) => x.name,
      what: (x) => (x.stamp ? changes(x.parts.length) : 'Can’t be done any more'),
      title: (x) => `${suggested(x)} the note “${x.name}”`,
      draws: edits.says,
      no: ['Leave it', 'cancel'],
      yes: () => ['Apply', 'apply'],
      can: (x) => x.stamp,
      answer: edits.answer,
      done: (x) => `${changes(x.parts.length)} made in “${x.name}”`,
      undo: edits.undo,
    },
    plan: {
      all: plans.waits,
      icon: 'checklist',
      name: planned,
      what: () => 'A plan',
      title: (x, at) => `Claude Code’s plan for “${planned(x, at)}”`,
      draws: (x) => plans.says(x, wordsOn(planned(x, desk.place(x.card)))),
      no: ['Leave it', 'leave'],
      yes: (x) => [plans.yesOf(x), 'go'],
      can: () => true,
      answer: (x, what) => told('agent', { do: what, id: x.id }),
      goes: (x) => plans.of(x.card)?.went, // the chat it goes on in
    },
    share: {
      all: shares.waits,
      icon: 'branch',
      what: (x) => `Work for ${cardsIn(x.parts.length)}`,
      title: shares.titleOf,
      draws: shares.says,
      no: ['Leave it', 'drop'],
      yes: () => ['Start', 'start'],
      can: (x) => x.stamp,
      answer: shares.answer,
      done: (x) => `Work began in ${cardsIn(x.parts.length)}`,
    },
  };
  const list = () =>
    Object.entries(KINDS).flatMap(([kind, k]) =>
      k.all().map((x) => {
        const at = desk.place(x.card);
        return {
          id: `${kind} ${x.id}`,
          icon: k.icon,
          title: k.name?.(x, at) || at.board,
          line: `${k.what(x)} · ${at.chat}`,
          kind,
          x,
        };
      }),
    );
  function part(row, frame) {
    const k = KINDS[row.kind];
    let x = null,
      key = '';
    const show = (chat) => {
        frame.close();
        desk.card(chat)?.go();
        startSoon(chat);
      },
      // A card's name leads to it, and "See the code" to its editor: both are under this window.
      leave = (e) => e.target.closest('.talk-card, .talk-code .talk-word') && frame.close(),
      node = el('div', { class: `waits-chat ${row.kind === 'plan' ? 'talk-plan' : 'talk-board'}`, onclick: leave }),
      way = el('button', { type: 'button', class: 'plain', onclick: () => show(x.card) }, 'Show the chat');
    function fresh(now) {
      x = now.x;
      const is = JSON.stringify(x);
      if (is === key) return false;
      key = is;
      fill(node, k.draws(x));
      return true;
    }
    fresh(row);
    const [yes, does] = k.yes(row.x);
    return {
      node,
      fresh,
      head: () => ({ title: k.title(x, desk.place(x.card)), when: '' }),
      foot: () => ({
        left: way,
        no: { label: k.no[0], go: () => k.answer(x, k.no[1], told) },
        yes: k.can(x) && {
          label: yes,
          go: async () => {
            const its = x,
              no = await k.answer(its, does, told);
            if (no) return no;
            const at = desk.place(its.card),
              says = k.done?.(its, at);
            if (k.undo)
              toldDone(h, { icon: k.icon, says, name: k.name?.(its, at) || at.board, undo: () => k.undo(its, told) });
            else if (says) tell(says);
            const next = k.goes?.(its);
            if (next) show(next);
            return '';
          },
        },
      }),
    };
  }
  return { list, part };
}
