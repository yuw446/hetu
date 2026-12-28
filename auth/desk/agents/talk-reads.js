// Under the field of a chat: what the message shows of other boards and Claude Code can't read. Every name of a card or board in a message looks the
// same once it's sent, so what doesn't open is said here first. An address inside pasted words opens nothing until the owner lets it, since anyone may
// have written them. What's closed to AIs, or came from someone else, stays shut (src/agents/elsewhere.js).
import { linkedWords } from './talk-links.js';
import { listed } from './read-for.js';

/** The cards and boards of this Hetu that a message shows by name: ['card.ID', 'board.ID'], each once. */
export function shownIn(text, here) {
  if (!text.includes('[[card:') && !text.includes('://')) return [];
  const all = new Set();
  linkedWords(
    text,
    (to) => {
      if (to.card) all.add(`card.${to.card}`);
      else if (to.board) all.add(`board.${to.board}`);
      return null;
    },
    here,
  );
  return [...all];
}
const refOf = (x) => (x.card ? `card.${x.card}` : `board.${x.board}`);

/** Over the field of a board's chat: which connected AIs may read what's typed there (src/agents/chat-readers.js), for as long as one may. Its button
 *  leads to the switch, in the board's window under Users. desk: { face(conn), users(at, from) }. Answers { got(readers), by the chat's id, and row(card) }. */
export function makeTalkReaders({ el, fill, icon }, desk) {
  let by = {},
    rows = []; // of the chats that were opened: [{ card, at: a weak hold on its row }]
  function draw(row, conns = []) {
    const names = [...new Set(conns.map((c) => desk.face(c)?.name || 'An AI'))],
      key = JSON.stringify([conns, names]);
    if (key === row.dataset.of) return;
    row.dataset.of = key;
    row.hidden = !conns.length;
    const change = (e) => desk.users(conns[0], e.currentTarget),
      says = `${listed(names)} can read what you write here. `,
      button = el('button', { type: 'button', class: 'talk-word', onclick: change }, 'Change');
    fill(row, conns.length ? el('p', { class: 'talk-reach' }, icon('eye'), el('span', {}, says, button)) : null);
  }
  return {
    got(readers = {}) {
      by = readers;
      rows = rows.filter((r) => r.at.deref());
      for (const { card, at } of rows) draw(at.deref(), by[card]);
    },
    row(card) {
      const row = el('div', { class: 'talk-shut' });
      rows.push({ card, at: new WeakRef(row) });
      draw(row, by[card]);
      return row;
    },
  };
}

/** desk: as in talks.js. card: the chat's. links: those of its field (talk-links.js).
 *  Answers { row, look(): the message changed, holds(): whether something came up that the owner hasn't seen yet, so that it isn't sent past them }. */
export function makeTalkReads({ el, fill, icon }, desk, { card, links }) {
  const row = el('div', { class: 'talk-shut', role: 'status', hidden: true }),
    known = new Map(); // ref → '' or why it's shut: 'closed' or 'theirs'. Not there: it's on this board, or gone
  /** Its name, or '' when it's gone. */
  const nameOf = (ref) => {
    const id = ref.slice(ref.indexOf('.') + 1);
    return (ref.startsWith('card.') ? desk.card(id) : desk.board(id))?.name || '';
  };
  let asked = '',
    asking = null,
    drawn = '';
  const shown = () => shownIn(links.text(), location.origin);

  function draw() {
    const mine = new Set(links.named().map(refOf)),
      all = shown().filter((r) => known.has(r) && nameOf(r)),
      why = (w) => all.filter((r) => known.get(r) === w),
      loose = why('').filter((r) => !mine.has(r)),
      names = (refs) => listed(refs.map(nameOf)),
      line = (words, more) => el('p', { class: 'talk-reach' }, icon('lock'), el('span', {}, words, more)),
      are = (refs) => (refs.length > 1 ? 'are' : 'is'),
      it = (refs) => (refs.length > 1 ? 'them' : 'it');
    const key = JSON.stringify([loose, why('closed'), why('theirs')]);
    if (key === drawn) return;
    drawn = key;
    const closed = why('closed'),
      theirs = why('theirs');
    fill(row, [
      loose.length
        ? line(
            `Claude Code can’t read ${names(loose)} yet. `,
            el(
              'button',
              {
                type: 'button',
                class: 'talk-word',
                onclick: () => {
                  for (const r of loose) links.pickHere({ [r.slice(0, r.indexOf('.'))]: r.slice(r.indexOf('.') + 1) });
                },
              },
              'Let it read',
            ),
          )
        : null,
      closed.length
        ? line(`${names(closed)} ${are(closed)} closed to AIs, so Claude Code can’t read ${it(closed)}.`)
        : null,
      theirs.length
        ? line(`${names(theirs)} came from someone else, so Claude Code can’t read ${it(theirs)} from here.`)
        : null,
    ]);
    row.hidden = !row.childElementCount;
  }
  async function ask(refs) {
    const r = await desk
        .api(
          `/desk/api/talks/shut?card=${encodeURIComponent(card)}${refs.map((x) => `&of=${encodeURIComponent(x)}`).join('')}`,
        )
        .catch(() => null),
      j = r?.ok ? await r.json().catch(() => null) : null;
    if (asked !== refs.join()) return;
    if (!j) {
      asked = ''; // asked again with the next letter
      return;
    }
    known.clear();
    for (const x of j.elsewhere) known.set(x.of, x.why);
    draw();
  }
  function look() {
    const refs = shown();
    if (refs.join() !== asked) {
      asked = refs.join();
      asking = refs.length ? ask(refs) : null;
    }
    draw();
  }
  return {
    row,
    look,
    async holds() {
      const before = drawn;
      look();
      await asking;
      return !row.hidden && drawn !== before;
    },
  };
}
