// The blocks of a Semantic card's answer on the page: their handles on the card (block-spots.js), what goes out by each one's outlet, and a copy of one put on the board (take-out.js).
import { render } from '../notes/markdown.js';
import { makeBlocksOf, makeSpots } from './block-spots.js';
import { missingIn, missingSaid, outOf, pluggedBlocks } from './going-out.js';
import { MAX_OUTPUTS, isOutput, outputsOf } from '../cords/block-ports.js';
import { numberIn, valueOf } from './given-outputs.js';
import { outputOf, withOutput } from './output-change.js';
import { makeTakeOut } from './take-out.js';
import { openMenu } from '../shared/menu.js';

/** desk: { board, … } as take-out.js wants it. */
export function makeAiBlocks({ el, cards, pane, desk }) {
  const blocksOf = makeBlocksOf((id) => (pane(id)?.app === 'ai' ? cards.get(id)?.answer : '')),
    out = makeTakeOut(desk, { el, paneById: pane }),
    spots = new Map(), // card → its handles
    numbers = new Map(), // card and outlet → the number it gives, and the answer that was read from
    had = new Map(); // card → the outlets of its blocks, as last drawn
  const s = (n) => (n === 1 ? '' : 's');
  /** Put an output in place of the block or output with the outlet was, '' for a new one; without output that one is taken away. */
  function change(id, was, output) {
    if (desk.held(id)) return { ok: false, error: 'This can’t be changed just now.' };
    const { layout } = desk.board(),
      r = withOutput(layout, id, was, output);
    if (r.error) return { ok: false, error: r.error };
    Object.assign(layout, { panes: r.panes, cables: r.cables });
    desk.touch();
    desk.drawSides();
    if (r.lost)
      desk.flash(
        output
          ? `${r.lost} cord${s(r.lost)} came out, as ${r.lost === 1 ? 'its card doesn’t' : 'their cards don’t'} take this kind`
          : `Its ${r.lost === 1 ? 'cord' : `${r.lost} cords`} came out too`,
      );
    return { ok: true };
  }
  /** The window that makes an output of a block, changes one, or without either makes a new one. */
  function edit(id, block = null, restore = null) {
    if (desk.held(id)) return;
    const was = block?.port || '',
      fresh = !isOutput(block);
    desk.openPart('agents/output-editor.js', (m) =>
      m.openOutput({
        ...{ el, iconButton: desk.iconButton, restore, fresh },
        title: !block ? 'Add an output' : fresh ? 'Always give this output' : 'Change this output',
        had: block && outputOf(block),
        save: (output) => {
          const r = change(id, was, output);
          if (r.ok) show(id);
          return r;
        },
      }),
    );
  }
  /** Its sockets come out, so a new one is seen. */
  function show(id) {
    const p = pane(id);
    if (!p || p.sockets) return;
    p.sockets = true;
    desk.touch();
    desk.drawSides();
  }
  const outputItems = (id, block) =>
    isOutput(block)
      ? [
          { fix: true, label: 'Change this output…', icon: 'pencil', onSelect: () => edit(id, block) },
          { fix: true, label: 'Stop always giving it', icon: 'close', onSelect: () => change(id, block.port, null) },
        ]
      : outputsOf(pane(id)).length < MAX_OUTPUTS
        ? [{ fix: true, label: 'Always give this output…', icon: 'pin', onSelect: () => edit(id, block) }]
        : [];
  const items = (id, block) =>
    !block ? [] : [...outputItems(id, block), ...(block.text && out.fits(block) ? out.items(id, block) : [])];
  /** One of its outputs, or a block of this answer, or one that's plugged in and that this answer lacks. */
  const named = (id, port) =>
    outputsOf(pane(id)).find((b) => b.port === port) ||
    blocksOf(id).find((b) => b.port === port) ||
    pane(id)?.blocks?.find((b) => b.port === port);
  return {
    outOf,
    blocksOf,
    /** The number an output gives, or null: it has none yet, or this answer hasn't. */
    numberOf(id, port) {
      const text = cards.get(id)?.answer || '',
        its = pane(id)?.blocks?.find((b) => b.port === port),
        had = numbers.get(`${id} ${port}`);
      if (had?.text === text && had.its === its) return had.n; // it's read many times a second
      const n = numberIn(outOf(text, port, pane(id)));
      numbers.set(`${id} ${port}`, { text, its, n });
      return n;
    },
    /** Whether the server has said what this card's answer is, and it has one. */
    answered: (id) => !!cards.get(id)?.answer,
    /** For the menu of a block's socket. */
    items: (id, port) => items(id, named(id, port)),
    /** Make a new output, or null when it has as many as it can. */
    adding: (id) => (outputsOf(pane(id)).length < MAX_OUTPUTS ? (restore) => edit(id, null, restore) : null),
    /** Whether this answer has that output as it should be. */
    fits: (id, output) => !valueOf(cards.get(id)?.answer || '', output).why,
    point: (id, port) => spots.get(id)?.point(port),
    /** After its answer may have changed: the sockets on its side are drawn anew when it has other blocks. */
    fresh(id) {
      const lacks = missingIn(outputsOf(pane(id)), cards.get(id)?.answer || ''),
        now = [...blocksOf(id), 0, ...lacks].map((b) => b.port || '-').join(' ');
      if ((had.get(id) || '') === now) return;
      had.set(id, now);
      desk.drawSides();
    },
    /** What a card says when a block that's plugged in isn't in its answer. */
    missing(id) {
      const p = pane(id),
        c = cards.get(id);
      if (!p?.blocks || !c?.answer) return '';
      const its = [...outputsOf(p), ...pluggedBlocks(desk.board().layout, p)];
      return missingSaid(missingIn(its, c.answer), c.answer);
    },
    /** Give a card's answer its handles. idle(): the answer that shows is the last one, whole. */
    watch(id, work, box, idle) {
      const mine = makeSpots({
        el,
        work,
        out: box,
        text: () => cards.get(id)?.answer || '',
        blocks: () => (idle() ? blocksOf(id) : []),
        draw: (text, onPlace) => render(text, { onPlace, onWiki: (t) => el('span', {}, t) }),
        can: (block) => items(id, block).length > 0,
        carry: (e, block, tap, done) => out.carry(e, id, block, tap, done),
        menu: (block, button) => {
          const r = button.getBoundingClientRect();
          openMenu(r.left, r.bottom + 4, items(id, block), { icon: desk.icon, title: block.name, restore: button });
        },
      });
      spots.set(id, mine);
      return mine;
    },
  };
}
