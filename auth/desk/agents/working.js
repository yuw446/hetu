// The ring round a card that an agent is working on, with its name and what it's doing (the server's part is src/agents/working.js, which puts
// most of them there by itself).
// When other agents wait for their turn on it, it says how many.
// It's the same line as round a card in a friend's hands, in the agents' colour (friends/holds.css), and lies outside the card, so nothing in it moves.
import { doingSays, lineSays } from './at-work.js';

const STILL = matchMedia('(prefers-reduced-motion: reduce)');
const FADES = 600; // ms, as .agent-ring in cards/card-bar.css

/** desk: { node(id): the pane that stands for a card on the board, or null; clear(id): Fran takes the mark off, answers the marks left or null;
 *  face(conn): that AI's { name, icon }, or null while it isn't known }. */
export function makeWorking({ el, iconButton, icon }, desk) {
  const rings = new Map(); // card id → { root, says }
  const leaving = new Map(); // the same, while they fade
  let marks = [];
  const drop = (id) => {
    const r = rings.get(id);
    rings.delete(id);
    r.root.classList.add('leaving');
    leaving.set(id, r);
    setTimeout(() => {
      if (leaving.get(id) !== r) return; // it's back
      leaving.delete(id);
      r.root.remove();
    }, FADES);
  };
  function ring(id) {
    const says = el('span', {}),
      waits = el('span', { class: 'agent-waits' }),
      face = el('span', { class: 'who-face agent small', 'aria-hidden': 'true' }, icon('spark'));
    const root = el(
      'div',
      { class: 'agent-ring', role: 'status' },
      el(
        'div',
        { class: 'agent-tag' },
        face,
        says,
        waits,
        iconButton('close', 'Clear this mark', async (e) => {
          e.stopPropagation();
          const left = await desk.clear(id);
          if (left) show(left);
        }),
      ),
    );
    // On a card's own bar a press picks the card up: not from here.
    for (const type of ['pointerdown', 'dblclick']) root.addEventListener(type, (e) => e.stopPropagation());
    return { root, says, waits, face, is: 'spark' };
  }
  /** Draw these marks: [{ card, doing, own, conn, waits }], or without them the same again, after the board was drawn anew. */
  function show(now = marks) {
    marks = now;
    const there = new Map(); // the pane → the mark it shows: a folder shows the first of its cards'
    for (const m of marks) {
      const node = desk.node(m.card);
      if (node && !there.has(node)) there.set(node, m);
    }
    const kept = new Set([...there.values()].map((m) => m.card));
    for (const id of [...rings.keys()]) if (!kept.has(id)) drop(id);
    for (const [node, m] of there) {
      if (!rings.has(m.card)) {
        rings.set(m.card, leaving.get(m.card) || ring(m.card));
        leaving.delete(m.card);
        rings.get(m.card).root.classList.remove('leaving');
      }
      const r = rings.get(m.card),
        its = desk.face(m.conn),
        text = doingSays(m, its?.name || 'Claude'),
        line = lineSays((m.waits || []).map((conn) => desk.face(conn)?.name || 'An AI'));
      if (r.says.textContent !== text) {
        if (r.says.textContent) r.says.animate([{ opacity: 0 }, {}], { duration: STILL.matches ? 0 : 300 });
        r.says.textContent = text;
      }
      const title = [text, line].filter(Boolean).join('. ');
      if (r.says.title !== title) r.says.title = title;
      const n = line ? `· ${m.waits.length} waiting` : '';
      if (r.waits.textContent !== n) r.waits.textContent = n;
      r.waits.hidden = !n;
      if (its && r.is !== its.icon) {
        r.is = its.icon;
        r.face.replaceChildren(icon(its.icon));
      }
      if (r.root.parentNode !== node) node.append(r.root);
    }
  }
  return { show };
}
