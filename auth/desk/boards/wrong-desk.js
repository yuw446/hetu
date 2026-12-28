// The desk's side of what's wrong on the open board (wrong.js): what it's given, when it comes, and what the menus have of it.
import { failedNow } from '../agents/why.js';
import { STEPS } from '../cords/patch.js';
import { OPEN } from '../shared/api.js';
import { get } from '../shared/parts.js';
import { ownId } from './nest.js';

/** desk: what desk.js hands over. ai: the part that asks AIs, here once it came. go(card): bring a card into view. */
export function makeWrongDesk(desk, ai, go) {
  const { S, ui, helpers, parts, board, boardWith, paneById, titleFor, iconOf, accentOf, apiKeys } = desk;
  /** The cards on this board whose version in use fails tests that stay with it (custom/card-tests.js). */
  const failing = () =>
    Object.entries(S.tests || {}).flatMap(([made, t]) =>
      t.now
        ? (board()?.layout.panes || []).filter((p) => p.made === made).map((p) => ({ id: p.id, made, ...t.now }))
        : [],
    );
  /** What's wrong on the board, in one place, and how far a card's run gets (wrong.js). It comes once there's something to say. */
  const wrong = parts.part(
    async () =>
      (await get('boards/wrong.js')).makeWrong(helpers, {
        button: () => ui.fixes,
        panel: () => ui.wrong,
        states: () => (ai.here ? ai.states() : []),
        made: () => (desk.made.here ? desk.made : null),
        tests: failing,
        openTests: (id) => desk.openCardTests(id),
        has: paneById,
        open: () => S.current,
        logs: () => !!S.owner && !OPEN && !S.home && !S.offline,
        settled: () => S.settled || 0,
        check: (id) => ai.check(ownId(id), boardWith(id)?.id || S.current),
        board: (id) => boardWith(id)?.id || '',
        title: titleFor,
        icon: (id) => (paneById(id) ? iconOf(paneById(id)) : 'info'),
        colour: (id) => (paneById(id) ? accentOf(paneById(id)) : ''),
        go,
        keys: S.keys ? () => apiKeys() : null,
        changed: () => {
          const l = board()?.layout;
          if (l) desk.glow(l);
        },
      }),
    ['toggle', 'look', 'close'],
  );
  /** Not on the open board or in the app without internet: the server says nothing of these there. */
  const looksForWrong = () => !!S.ai && !OPEN && !S.home;
  function showWrong() {
    if (!looksForWrong() || !board()) return;
    if (wrong.here) return wrong.show();
    if (
      (desk.made.here && (desk.made.problems().length || desk.made.changes().length)) ||
      (ai.here && ai.states().some((c) => c.waitsFor || failedNow(c))) ||
      failing().length
    )
      wrong.come().then(
        () => wrong.show(),
        () => {},
      );
  }
  /** What's wrong with a card, or whether it can run, from its menu. */
  const wrongItem = (p, from = () => document.activeElement) =>
    looksForWrong() && STEPS.has(p.app) && !S.offline
      ? {
          label: ai.here?.states().some((c) => c.id === p.id && (c.waitsFor || failedNow(c)))
            ? 'What’s wrong'
            : 'Check if it can run',
          icon: 'info',
          onSelect: () => wrong.look(p.id, from()),
        }
      : null;
  /** The open board's list, from its menu. */
  wrongItem.all = (from) =>
    looksForWrong()
      ? { label: 'Card problems…', icon: 'info', disabled: S.offline, onSelect: () => wrong.toggle(true, from) }
      : null;
  return { wrong, looksForWrong, showWrong, wrongItem };
}
