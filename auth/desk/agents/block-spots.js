// The blocks of an answer, where they show on the card (answer-blocks.js): the one under the pointer gets a small handle, to drag a copy of it onto the board, and the one
// whose socket is pointed at on the card's side gets a line round it. The answer itself is drawn as ever: this lies over it.
import { icon } from '../shared/icons.js';
import { blocksIn } from './answer-blocks.js';

/** The blocks of the last answer of each card, read once. */
export function makeBlocksOf(answerOf) {
  const read = new Map(); // card → { text, blocks }
  return (id) => {
    const text = answerOf(id) || '';
    if (read.get(id)?.text !== text) read.set(id, { text, blocks: text ? blocksIn(text) : [] });
    return read.get(id).blocks;
  };
}

/**
 * work: the box round the answer's own, which scrolls. blocks(): those of the answer that shows, none while it's being written. draw(text, onPlace): the answer drawn as it is here,
 * to know which lines each piece on the page is. carry(e, block): take a copy along with the pointer. can(block): whether it may be put on the board.
 */
export function makeSpots({ el, work, out, blocks, text, draw, carry, menu, can }) {
  const ring = el('div', { class: 'block-ring', hidden: true, 'aria-hidden': 'true' }),
    grip = el(
      'button',
      {
        type: 'button',
        class: 'icon block-grip',
        hidden: true,
        // It's one of three ways, and the others are for the keyboard too: its socket's menu, and the card's own.
        tabindex: '-1',
        onpointerdown: (e) => {
          if (e.button || !e.isPrimary || !at) return;
          e.stopPropagation();
          carry(e, at, () => menu(at, grip), hide);
        },
        onpointerenter: () => at && round(at),
        onpointerleave: () => round(null),
      },
      icon('grip'), // code has a button with the copy icon beside it (notes/code-copy.js)
    );
  let at = null, // the block with the handle
    lines = { text: null, of: [] }; // for each piece of the answer on the page, its first line and the one after its last
  work.append(ring, grip);
  const pieces = () => out.querySelector(':scope > .ai-text')?.children || [];
  const linesOf = () => {
    if (lines.text === text()) return lines.of;
    const of = new Map(),
      made = draw(text(), (node, from, to) => of.set(node, { from, to }));
    lines = { text: text(), of: [...made.children].map((x) => of.get(x)) };
    return lines.of;
  };
  /** Where a block shows, in the box round the answer, as far as it's in sight. Null when it isn't. */
  function boxOf(b) {
    const its = linesOf(),
      on = [...pieces()].filter((_, i) => its[i] && its[i].from >= b.from && its[i].from < b.to);
    if (!on.length) return null;
    const all = work.getBoundingClientRect(),
      k = all.width / work.offsetWidth || 1,
      seen = out.getBoundingClientRect(),
      top = Math.max(seen.top, on[0].getBoundingClientRect().top),
      end = Math.min(seen.bottom, on.at(-1).getBoundingClientRect().bottom);
    if (end - top < 8) return null;
    const left = on[0].getBoundingClientRect().left,
      right = Math.max(...on.map((x) => x.getBoundingClientRect().right));
    return { x: (left - all.left) / k, y: (top - all.top) / k, w: (right - left) / k, h: (end - top) / k };
  }
  const place = (node, r) => {
    for (const [side, v] of [
      ['left', r.x],
      ['top', r.y],
      ['width', r.w],
      ['height', r.h],
    ])
      node.style[side] = `${v}px`;
  };
  function round(b) {
    const r = b && boxOf(b);
    ring.hidden = !r;
    if (r) place(ring, { x: r.x - 6, y: r.y - 3, w: r.w + 12, h: r.h + 6 });
  }
  function hide() {
    at = null;
    grip.hidden = true;
    round(null);
  }
  /** The block a piece of the answer belongs to: a table, list or code itself, and for a heading its section. */
  function blockAt(node) {
    const i = [...pieces()].indexOf(node),
      its = i >= 0 && linesOf()[i];
    if (!its) return null;
    const here = blocks().filter((b) => b.from === its.from);
    return here.find((b) => b.kind !== 'section') || here[0] || null;
  }
  function look(e) {
    if (grip.contains(e.target)) return;
    const node = e.target.closest?.('.ai-text > *'),
      b = node && out.contains(node) ? blockAt(node) : null;
    // Between two blocks the handle stays where it was, so the way to it isn't lost.
    if (!b || b === at || !can(b)) return e.type === 'click' && !b ? hide() : undefined;
    show(b);
  }
  /** Put the handle at this block, or away when it's out of sight. */
  function show(b) {
    const r = boxOf(b);
    if (!r) return hide();
    at = b;
    grip.title = `Drag to put a copy of “${b.name}” on the board`;
    grip.setAttribute('aria-label', grip.title);
    grip.hidden = false;
    // Over the block's corner, beside its heading, so it covers none of it. A section has its own heading's line, and the first block has nothing over it.
    // Code that comes first keeps its copy button free: the handle stands to the left of it.
    const above = b.kind !== 'section' && r.y >= 28,
      code = !above && b.kind === 'code';
    Object.assign(grip.style, {
      left: `${r.x + r.w - (code ? 64 : 28)}px`,
      top: `${above ? r.y - 29 : code ? r.y + 5 : r.y - 2}px`,
    });
    round(null);
  }
  work.addEventListener('pointermove', (e) => e.pointerType === 'mouse' && !e.buttons && look(e));
  work.addEventListener('pointerleave', (e) => e.pointerType === 'mouse' && hide());
  work.addEventListener('click', look); // a finger's tap
  // It goes along: a finger's tap comes while the answer still rolls out, and the handle would be gone at once.
  out.addEventListener('scroll', () => at && show(at), { passive: true });
  return {
    hide,
    /** Show where the block with this outlet is, or none. */
    point: (port) => round(port && blocks().find((b) => b.port === port)),
  };
}
