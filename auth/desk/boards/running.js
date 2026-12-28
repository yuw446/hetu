// The order cards run in, shown on them, and stopping what runs. The rules are in order.js.
//
// The desk hands over what it needs, by the names it has there. What's made later there, or changes, is read and set as desk.name.
import { alongWith, chainsOf, numbersOf } from './order.js';
import { setOff, STEPS } from '../cords/patch.js';
import { isFolder, insideOf } from './folder.js';
import { makeDueTags } from './due-tag.js';
import { aiKind, asRun } from '../agents/board-ai.js';

export function makeRunning(desk) {
  const { fill, el, board, ui, flash, paneById, titleFor, ai, ais, wrong, looksForWrong } = desk;
  // ---------- the order cards run in (order.js), and stopping what runs ----------
  /** Work the order out again when a cord, a card or who answers one has changed. */
  function putInOrder(l) {
    const key = JSON.stringify([
      l.cables.map((c) => [c.from, c.out, c.to, c.in]),
      l.panes.map((p) => [p.id, p.app, p.who, p.model, p.by, p.wait, STEPS.has(p.app) ? titleFor(p.id) : '']),
      board().ai,
    ]);
    if (key === desk.order.key) return;
    const chains = chainsOf({ ...l, panes: l.panes.map((p) => asRun(p, board().ai)) });
    desk.order = { key, chains, says: numbersOf(chains, titleFor) };
  }
  function showNumber(node, p, on) {
    const is = isFolder(p) ? null : desk.order.says.get(p.id);
    let n = node.querySelector(':scope > .step-no');
    if (!is) return n?.remove();
    if (!n) node.append((n = el('span', { class: 'step-no', role: 'img' })));
    if (n.textContent !== is.text) n.textContent = is.text;
    if (n.title !== is.says) {
      n.title = is.says;
      n.setAttribute('aria-label', is.says);
    }
    if (n.classList.contains('on') !== on) n.classList.toggle('on', on);
  }
  /** The pill that stops all, and the bar that lists it (listRuns). */
  function showHalt(n, it) {
    listRuns(it);
    const b = ui.halt,
      says = `Stop all: ${n} ${n === 1 ? 'card' : 'cards'} running or waiting`;
    if (b.hidden !== !n) b.hidden = !n;
    if (n && b.title !== says) {
      b.title = says;
      b.setAttribute('aria-label', says);
      b.lastChild.textContent = String(n);
    }
  }
  /** Hand what runs to the bar that lists it (../agents/jobs.js). it: { layout, due: why the others wait (due.js), works, stays (busy.js) }. */
  function listRuns(it) {
    if (!ais.here) return;
    ais.runs({
      board: board().id,
      ...it,
      chains: desk.order.chains,
      said: ai.here ? ai.doing() : new Map(),
      nameOf: titleFor,
      by: (p) => (ai.here && aiKind(p) && ai.whose([p])[0]) || '',
      stop: stopRuns,
    });
  }
  /** Stop all that runs or waits on the board. of: only the chains that go through this card, or through this stack. */
  /** The cards in which something can run: of a stack, those in it. */
  const runsIn = (l, ids) => [
    ...new Set(ids.flatMap((id) => (isFolder(paneById(id)) ? insideOf(l, id).map((x) => x.id) : [id]))),
  ];
  /** of: only what these cards are part of, or null for all. */
  async function stopRuns(of = null) {
    const l = board().layout,
      ids = of && runsIn(l, of),
      where = ids ? alongWith(desk.order.chains, ids) : null;
    ui.halt.disabled = true;
    const r = await ai.stopAll(ids);
    ui.halt.disabled = false;
    if (!r.ok) return flash(r.error || 'It didn’t stop. Try again.');
    // What would only start it all again is named, not switched off: it may be on for more than this.
    const on = l.panes.filter(
      (x) =>
        x.on &&
        ['timer', 'arrival', 'hook', 'usage', 'spot', 'listen', 'ais'].includes(x.app) &&
        (!where || desk.order.chains.some((c) => c.by.includes(x.id) && c.cards.some((y) => where.has(y.id)))) &&
        setOff(l, x.id).length,
    );
    flash(
      `${r.stopped ? `Stopped ${r.stopped} ${r.stopped === 1 ? 'card' : 'cards'}` : 'Stopped'}.${on.length ? ` ${on.length === 1 ? `${titleFor(on[0].id)} is` : `${on.length} starters are`} still on and can start ${on.length === 1 ? 'it' : 'them'} again.` : ''}`,
    );
  }
  /** "Stop the whole chain", in a card's menu while its chain is under way. */
  const haltItem = (p) => {
    const ids = isFolder(p) ? insideOf(board().layout, p.id).map((x) => x.id) : [p.id],
      all = isFolder(p) ? new Set(ids) : alongWith(desk.order.chains, ids);
    return ai.here && [...desk.runs].some((id) => all.has(id))
      ? {
          label: isFolder(p) ? 'Stop what’s running in it' : 'Stop the whole chain',
          icon: 'stop',
          onSelect: () => stopRuns([p.id]),
        }
      : null;
  };
  function showGlow(node, is) {
    const had = node.querySelector(':scope > .glow:not(.leaving)');
    if ((had?.dataset.is || '') === is) return;
    if (had) {
      had.classList.add('leaving');
      setTimeout(() => had.remove(), 700);
    }
    if (is) node.append(el('i', { class: `glow ${is}`, 'data-is': is, 'aria-hidden': 'true' }));
  }
  const showDue = makeDueTags({
    el,
    fill,
    looksForWrong,
    titleFor,
    look: (card, tag) => wrong.look(card, tag),
    goTo: (id) => desk.showCard(id),
  });

  return { putInOrder, showNumber, showHalt, runsIn, stopRuns, haltItem, showGlow, showDue };
}
