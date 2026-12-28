// A card's history, opened by holding its Undo or Redo: its steps, the newest first, and a press goes to any of them in one go. The later ones stay, to do again.
// It's a view of the one list of steps (undo.js), and keeps nothing itself. The rules are in card-undo.js.
import { historyOf, saidIn, savedBack, sinceOf } from './card-undo.js';

/** all(id, again): the card's steps, the one that goes first before the others. The rest: undoing.js and card-steps.js. */
export function makeCardHistory(desk, { all, settle, takeStep, saidStep, showSteps }) {
  let run = null; // { steps, did }: what a custom card saved in several steps, which go back as one save, so it starts again once

  /** Put what a custom card had back (undoing.js). */
  async function rewrite(id, words) {
    const steps = run?.steps[0].words === words ? run.steps : [{ words }],
      m = await desk.made.come();
    let did = [];
    const r = await m.putBack(id, (now) => {
      let state = now,
        kept = 0;
      did = [];
      for (const s of steps) {
        const back = savedBack(s.words.words, state);
        if (!back) break;
        ({ state } = back);
        kept += back.kept;
        did.push(turned(s.words, back.words));
      }
      return did.length ? { state, words: did[0], kept } : null;
    });
    if (!r.words) return r;
    if (run) run.did = did;
    return { now: r.words, kept: r.kept };
  }
  const turned = (was, words) => ({ ...was, words, ...(was.shows ? { shows: [...was.shows].reverse() } : {}) });

  /** Take steps back, or do them again, up to this one. Stops where one can't go, which takeStep says. */
  async function goTo(id, last, again) {
    settle();
    const before = all(id, !again).length;
    while (all(id, again).includes(last)) {
      const now = all(id, again),
        had = all(id, !again).length,
        way = now.slice(0, now.indexOf(last) + 1),
        end = way.findIndex((s) => s.words?.kind !== 'saved' || s.parts.length),
        steps = end < 0 ? way : way.slice(0, end),
        mine = (run = steps.length > 1 ? { steps, did: [] } : null);
      try {
        await takeStep(again, [], true, id);
      } finally {
        run = null;
      }
      if (all(id, !again).length === had) break;
      if (mine) mine.did.slice(1).forEach((words, i) => desk.steps.took(steps[i + 1], { ...steps[i + 1], words }));
      const [next] = all(id, again);
      if (next && !now.includes(next)) break; // they did something else meanwhile
    }
    showSteps();
    const back = all(id, !again),
      n = back.length - before;
    if (n > 1 && !all(id, again).includes(last))
      saidStep(`${again ? 'Redone' : 'Undone'}: ${n} changes in “${desk.titleOf(desk.paneById(id))}”`, again, () =>
        goTo(id, back[n - 1], !again),
      );
  }

  function rows(id) {
    settle();
    return historyOf(all(id, false), all(id, true)).map(({ step, again, now, to }) => ({
      label: step ? saidIn(step, again) : 'Before these changes',
      icon: now ? 'check' : again ? 'redo' : 'undo',
      checked: now ? true : undefined,
      key: now ? 'Now' : step ? sinceOf(Date.now() - (step.when || step.at)) : null,
      onSelect: () => to && goTo(id, to, again),
    }));
  }
  function open(id, button) {
    const at = button.offsetWidth ? button : button.parentNode.querySelector('[data-act="folded"]'), // it may be folded behind "…"
      menu = desk.menuUnder(at, rows(id), `Undo history of ${desk.titleOf(desk.paneById(id))}`),
      now = menu.querySelector('[aria-checked="true"]');
    now.focus({ preventScroll: true });
    now.scrollIntoView({ block: 'nearest' });
  }
  return { rewrite, rows, open };
}
