// A block of an answer (answer-blocks.js) put on the board as a card of its own: a table as a Records card, the rest as a note. It's a copy: they can change it, and the next answer doesn't.
import { icon } from '../shared/icons.js';
import { screenToWorld } from '../boards/camera.js';
import { grows } from '../boards/growing.js';
import { MAX_COLUMNS, MAX_ROWS } from '../cards/rows.js';
import { MARKS, cellsOf } from './answer-blocks.js';

/** What a block becomes: its cells when it's a table that a Records card can hold, else null, for a note. */
export function rowsIn(block) {
  const t = block.kind === 'table' ? cellsOf(block.text) : null;
  return t && t.head.length <= MAX_COLUMNS && t.rows.length <= MAX_ROWS ? t : null;
}
/** A note's title and text for a block. Its heading is the title, so it isn't in the text again. */
export const noteOf = ({ kind, name, under, text }) => ({
  title: under || name,
  body: kind === 'section' ? text.split('\n').slice(1).join('\n').trim() : text,
});

/** can(): whether cards can be added on this page, canNote(): and notes. */
export function makeTakeOut(desk, { el, paneById }) {
  const { ui, board, addPane, pinNote, openPart, held, flash, drag, can, canNote } = desk;
  const RECORDS = { w: 480, h: 384 },
    NOTE = { w: 360, h: 288 };
  const fits = (block) => can() && !!(rowsIn(block) || canNote());
  /** at: where on the board, or null for where new cards go. */
  async function take(id, block, at = null) {
    if (held() || !fits(block) || !(await grows())) return;
    const p = paneById(id),
      rows = rowsIn(block),
      size = rows ? RECORDS : NOTE;
    if (!p) return;
    if (rows) {
      const c = addPane('records', { title: block.under || block.name }, { at, ...size });
      if (c) (await desk.records.come()).start(c.id, rows);
      return;
    }
    const r = await openPart('notes/notes.js', (m) => m.makeNote(noteOf(block)));
    if (r?.id) pinNote(r.id, at);
    else if (r) flash(r.error);
  }
  /** Carry a copy to where it's let go. A press without a drag is what tap does. */
  function carry(e, id, block, tap, done) {
    let chip = null;
    drag(
      e,
      (dx, dy) => {
        if (!chip) {
          if (Math.hypot(dx, dy) < 5) return;
          chip = el('div', { class: 'block-chip' }, icon(MARKS[block.kind]), el('span', {}, block.under || block.name));
          document.body.append(chip);
          done();
        }
        const x = e.clientX + dx,
          y = e.clientY + dy;
        chip.style.translate = `${x}px ${y}px`;
        chip.classList.toggle('off', !spotAt(x, y, id));
      },
      (dx, dy, cancelled) => {
        chip?.remove();
        if (cancelled) return;
        if (!chip) return tap();
        const at = spotAt(e.clientX + dx, e.clientY + dy, id);
        if (at) take(id, block, at);
      },
    );
  }
  /** The place on the board under the pointer, or null off the board and over the card it came from. */
  function spotAt(x, y, id) {
    const on = document.elementFromPoint(x, y);
    if (!on || !ui.stage.contains(on) || on.closest('.pane')?.dataset.id === id) return null;
    const r = ui.stage.getBoundingClientRect();
    return screenToWorld(x - r.left, y - r.top, board().layout.camera);
  }
  /** For a menu: what one block can become. */
  const items = (id, block) => [
    {
      fix: true,
      label: rowsIn(block) ? 'Copy into a new Records card' : 'Copy into a new note',
      icon: 'copy',
      onSelect: () => take(id, block),
    },
  ];
  return { fits, take, carry, items };
}
