// Which cards agents are changing now, and who's next in line for each: the server's list (src/agents/working.js), as rows under the connected AIs
// (ais.js). The ring round a card (working.js) says the same on the card. It only shows what's there: the cross that ends a turn is on the ring.
import { icon } from '../shared/icons.js';

/** The marks as pieces of work: one row for a card, with its copies, and in the order they began. */
export function piecesOf(marks) {
  const all = new Map();
  for (const m of marks) if (!all.has(m.made || m.card)) all.set(m.made || m.card, m);
  return [...all.values()];
}
/** Who's in line, in words: "Next: Claude, then Codex". Past two, the rest are counted. faces: what they're called, the next one first. */
export function lineSays(names) {
  if (!names.length) return '';
  const rest = names.length - 2;
  return `Next: ${names[0]}${names.length > 1 ? `, then ${names[1]}` : ''}${rest > 0 ? ` and ${rest} more` : ''}`;
}
/** What an agent does there. Its own words are always in quotes and under its name; Hetu's own without. */
export const doingSays = (m, name) => (m.own ? `${name} ${m.doing}` : `${name}: “${m.doing}”`);

/** desk: { marks(): the server's list, nameOf(card): on any board, face(conn): that AI's { name, icon }, or null, boardOf(card), go(board, card) }. close(): the list goes. */
export function makeAtWork({ el }, desk, close) {
  const ul = el('ul', { class: 'ai-rows' }),
    root = el(
      'section',
      { class: 'at-work', hidden: true },
      el('h3', { class: 'ai-apart' }, 'Cards being changed'),
      ul,
    ),
    rows = new Map();
  function rowOf(card) {
    const face = el('span', { class: 'who-face agent small', 'aria-hidden': 'true' }),
      name = el('button', {
        class: 'name',
        type: 'button',
        title: 'Go to this card',
        onclick: () => {
          const board = desk.boardOf(card);
          if (!board) return;
          close();
          desk.go(board, card);
        },
      }),
      does = el('small', {}),
      next = el('small', {});
    return { root: el('li', {}, face, name, does, next), face, name, does, next, is: '' };
  }
  const say = (node, words) => {
    if (node.textContent !== words) node.textContent = words;
  };
  function refresh() {
    const all = piecesOf(desk.marks());
    root.hidden = !all.length;
    for (const [card, r] of rows)
      if (!all.some((m) => m.card === card)) {
        r.root.remove();
        rows.delete(card);
      }
    for (const m of all) {
      if (!rows.has(m.card)) {
        rows.set(m.card, rowOf(m.card));
        ul.append(rows.get(m.card).root);
      }
      const r = rows.get(m.card),
        its = desk.face(m.conn) || { name: 'Claude', icon: 'spark' };
      if (r.is !== its.icon) r.face.replaceChildren(icon((r.is = its.icon)));
      say(r.name, desk.nameOf(m.card));
      say(r.does, doingSays(m, its.name));
      say(r.next, lineSays((m.waits || []).map((conn) => desk.face(conn)?.name || 'An AI')));
      r.next.hidden = !r.next.textContent;
    }
  }
  return { root, refresh };
}
