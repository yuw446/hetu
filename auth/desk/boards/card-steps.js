// Undo and Redo on a card: its two buttons, their lines in its menu, and ⌘Z with the keys in a custom card. The rules are in card-undo.js.
//
// What a custom card saves by their press is a step like any other (undoing.js keeps it), and goes back as one more save, with the older ones behind it.
import { ownId } from './nest.js';
import { onlyOf, savedOf, settingOf, shownAs } from './card-undo.js';
import { makeCardHistory } from './card-history.js';
import { onHold } from '../cards/hold.js';
import { OPEN } from '../shared/api.js';

const SOON = 200; // ms: a slider that's pulled saves with every move, and is looked at this often

export function makeCardSteps(desk, { wrote, takeStep, boardsHere, showSteps, saidStep }) {
  const { S, iconButton, flash, paneById } = desk;
  const waiting = new Map(); // pane id → { was, now, held }: saved by their press, and not a step yet
  let timer = 0;
  /** The step a card's Undo takes. While a card fills the window, what's on the board waits (touch in syncing.js), so there it's only what's in the card. */
  const mine = (id) => (s) => onlyOf(s, ownId(id)) && !(S.focused && s.parts.length),
    top = (id, again) => desk.steps?.top(boardsHere(), again, mine(id)) || null,
    all = (id, again) => desk.steps?.list(boardsHere(), again, mine(id)) || [];
  const take = (id, again) => {
    settle();
    return takeStep(again, [], true, id);
  };

  /** A custom card saved something by their press. held: they're still pressing. */
  function saved(id, was, now, held) {
    if (OPEN || S.home) return; // nothing of it is kept there
    const w = waiting.get(id);
    waiting.set(id, { was: w ? w.was : was, now, held });
    timer ||= setTimeout(settle, SOON);
  }
  /** Make steps of what waits. */
  function settle() {
    clearTimeout(timer);
    timer = 0;
    const all = [...waiting];
    waiting.clear();
    for (const [id, { was, now, held }] of all) {
      const words = savedOf(was, now),
        name = words && settingOf(words),
        label =
          name &&
          [...(desk.made.controls(id) || []), ...(desk.made.fields(id) || [])].find((c) => c.name === `at-${name}`)
            ?.label;
      wrote(id, 'saved', was, now, label ? `changed “${label}” in` : 'changed', {
        typing: true,
        held,
        keep: (a, b) => {
          const w = savedOf(a, b);
          return w && { words: w, ...shownAs(a, b, w) };
        },
      });
    }
  }
  /** They deleted what it saved (its older saves, or all of it). */
  function forget(id) {
    waiting.delete(id);
    desk.steps?.unsaved(ownId(id));
    showSteps();
  }
  /** What really happened in a custom card's page (keyboard in settings/safe.js): a press or a key, which starts a step of its own, or ⌘Z that its code left alone. */
  function did(id, what) {
    if (what === 'press' || what === 'key') desk.steps?.pressed();
    if (what === 'undo' || what === 'redo') {
      settle();
      const again = what === 'redo';
      if (top(id, again)) take(id, again);
      else flash(`Nothing to ${what} in this card.`);
    }
  }
  const past = makeCardHistory(desk, { all, settle, takeStep, saidStep, showSteps });

  /** Undo and Redo on a card's bar. Both are there as soon as one of them is, so neither moves under the pointer. */
  const buttons = (p) => {
    const both = ['undo', 'redo'].map((act, i) => {
      const b = iconButton(act, act, () => take(p.id, !!i), { 'data-act': act, 'aria-keyshortcuts': 'ArrowDown' }),
        go = () => past.open(p.id, b);
      b.addEventListener('keydown', (e) => {
        if (e.key !== 'ArrowDown') return;
        e.preventDefault();
        e.stopPropagation();
        go();
      });
      return onHold(b, () => ({ label: i ? '' : 'Undo history', go })); // one line for both in the list behind "…"
    });
    say(p.id, both);
    return both;
  };
  function say(id, both) {
    const steps = [top(id, false), top(id, true)];
    both.forEach((b, i) => {
      const name = i ? 'Redo' : 'Undo',
        s = steps[i],
        says = s ? `${name} in this card: ${s.says}` : `Nothing to ${name.toLowerCase()} in this card`;
      const gone = !steps[0] && !steps[1];
      // Only what's different: a bar is measured again at every change in it, and this looks at every card's.
      if (b.hidden !== gone) b.hidden = gone;
      if (b.disabled !== !s) b.disabled = !s;
      if (b.getAttribute('aria-label') === says) return;
      b.title = `${says}. Hold for the history`;
      b.setAttribute('aria-label', says);
    });
  }
  function show() {
    for (const [id, node] of desk.paneEls) {
      const both = ['undo', 'redo'].map((x) => node.querySelector(`:scope > .pane-bar > .tools > [data-act="${x}"]`));
      if (both.every(Boolean)) say(id, both);
    }
  }
  /** The same in its menu, for the phone and for a card too small for buttons. */
  const items = (p) => [
    ...[false, true].map((again) => {
      const s = top(p.id, again);
      return s && paneById(p.id)
        ? {
            fix: true,
            label: `${again ? 'Redo' : 'Undo'}: ${s.says}`,
            icon: again ? 'redo' : 'undo',
            onSelect: () => take(p.id, again),
          }
        : null;
    }),
    paneById(p.id) && (top(p.id, false) || top(p.id, true))
      ? { fix: true, label: 'Undo history', icon: 'history', items: () => past.rows(p.id) }
      : null,
  ];
  return { top, saved, settle, forget, did, rewrite: past.rewrite, buttons, show, items };
}
