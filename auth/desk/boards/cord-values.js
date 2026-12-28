// What some cords carry now, for the Claude Code that looks for a fault along them (the server's part is src/boards/cord-values.js). It's told only
// when that asks, only for the cords it named, and only while their board is the one that's open. Numbers are listened to for a second, to say if they move.
import { api } from '../shared/api.js';

const TEXT = 4000,
  TIMES = 6,
  APART = 200;
const rest = (ms) => new Promise((r) => setTimeout(r, ms));

/** desk: board() (the id of the open one), type(cord) (of what it carries, or nothing if it isn't there), number(cord), text(cord). */
export function makeCordValues(desk) {
  const told = new Set();
  async function look(cords) {
    const heard = cords.map(() => []);
    for (let n = 0; n < TIMES; n++) {
      if (n) await rest(APART);
      cords.forEach((c, i) => {
        if (desk.type(c) !== 'number') return;
        const v = desk.number(c);
        if (Number.isFinite(v)) heard[i].push(v);
      });
      if (!cords.some((c) => desk.type(c) === 'number')) break;
    }
    return cords.map((c, i) => {
      const type = desk.type(c);
      if (type === 'number')
        return {
          number: heard[i].at(-1) ?? null,
          ...(heard[i].length ? { moves: [Math.min(...heard[i]), Math.max(...heard[i])] } : {}),
        };
      const text = type === 'text' ? desk.text(c) : null;
      return typeof text === 'string' ? { text: text.slice(0, TEXT), length: text.length } : null;
    });
  }
  /** With every look for changes. asks: what an AI wants to know, if anything. */
  function heard(asks) {
    for (const a of asks || []) {
      if (told.has(a.id) || a.board !== desk.board()) continue;
      told.add(a.id);
      look(a.cords)
        .then((values) => {
          if (a.board === desk.board())
            return api('/desk/api/cord-values', {
              method: 'POST',
              headers: { 'content-type': 'application/json' },
              body: JSON.stringify({ id: a.id, values }),
            });
        })
        .catch((e) => console.error(e));
    }
  }
  return { heard };
}
