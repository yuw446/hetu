// Whose hands are on a card, on the board that's shown to friends and on the page those have (src/friends/meet.js, which gets this file put in: so it can't import anything).
// A line round the card in that person's pointer colour, with their name. An AI's is the same in the agents' colour, as on the desk (agents/working.js). It lies outside the card, so nothing in it moves.
const COLOURS = 8, // in pointers.css
  GOES = 250; // ms, as in holds.css

const lookOf = (by) => (typeof by === 'number' ? String((by - 1) % COLOURS) : by);
/** The cards in somebody's hands, each once, people before AIs: a Map of the card → [{ look, name }]. */
export function byCard(list) {
  const all = new Map();
  for (const x of [...list].sort((a, b) => (a.by === 'ai') - (b.by === 'ai')))
    all.set(x.card, [...(all.get(x.card) || []), { look: lookOf(x.by), name: x.name || 'AI' }]);
  return all;
}

/** paneOf(card): what stands for it now, or null. */
export function makeHolds({ paneOf }) {
  const rings = new Map(); // card → { node, key, goes }
  let now = new Map();
  function draw(node, folk) {
    const tags = document.createElement('div');
    tags.className = 'holds-tags';
    for (const x of folk) {
      const tag = document.createElement('span');
      tag.dataset.look = x.look;
      tag.textContent = x.name;
      tags.append(tag);
    }
    node.dataset.look = folk[0].look;
    node.replaceChildren(tags);
  }
  function again() {
    for (const [card, r] of rings) {
      if (now.has(card) || r.goes) continue;
      r.node.classList.remove('here');
      r.goes = setTimeout(() => {
        r.node.remove();
        rings.delete(card);
      }, GOES);
    }
    for (const [card, folk] of now) {
      const pane = paneOf(card);
      if (!pane) continue;
      let r = rings.get(card);
      if (!r) {
        r = { node: document.createElement('div'), key: '', goes: 0 };
        r.node.className = 'holds';
        rings.set(card, r);
      }
      clearTimeout(r.goes);
      r.goes = 0;
      const key = JSON.stringify(folk);
      if (r.key !== key) draw(r.node, folk);
      r.key = key;
      if (r.node.parentNode !== pane) {
        pane.append(r.node);
        void r.node.offsetWidth; // so that it fades in
      }
      r.node.classList.add('here');
    }
  }
  return {
    /** list: [{ card, by, name }], all there are. */
    show(list) {
      now = byCard(list);
      again();
    },
    /** The board was drawn anew. */
    again,
    clear() {
      now = new Map();
      for (const r of rings.values()) {
        clearTimeout(r.goes);
        r.node.remove();
      }
      rings.clear();
    },
  };
}
