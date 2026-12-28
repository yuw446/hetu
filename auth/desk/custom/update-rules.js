// What "Update all" has on its list (updating.js, updates.js): new versions of cards that wait, and linked stacks whose original changed. No page in here, only the rules.

export const SOON = 8000; // ms in which tests usually ran, so a version that passes comes and goes without a word

/** What its tests say of a change that waits: { fails, title, lines }, { quiet } while they'll have run in a moment, { untested } or null when there's nothing to say of them. */
export function testsSay(t, age) {
  if (!t) return null;
  if (t.is === 'failed') {
    const n = t.failed.length;
    return {
      fails: true,
      title: `Claude’s new version fails ${n} of ${t.of} ${t.of === 1 ? 'test' : 'tests'}`,
      lines: t.failed.slice(0, 2).map((f) => f.say),
      more: n > 2 ? n - 2 : 0,
    };
  }
  if (t.is === 'passed') return t.only ? { quiet: true } : null;
  if (t.only && age < SOON) return { quiet: true };
  return t.is === 'running' ? null : { untested: true };
}

/** Why one isn't ticked beforehand, in words, or ''. x: a change that waits, as /desk/api/changes tells it, with tests. */
function mindSaid(x) {
  if (x.care === undefined) return 'Hetu couldn’t check where this change comes from.';
  if (x.care) return x.care;
  if (x.read?.length) return 'It read other cards before it was written.';
  if (x.from?.length) return 'It read from another board.';
  const t = testsSay(x.tests, Infinity);
  if (t?.fails) return `It fails ${x.tests.failed.length} of ${x.tests.of} ${x.tests.of === 1 ? 'test' : 'tests'}.`;
  if (t?.untested) return 'Its tests haven’t run on it.';
  return '';
}

/** Whether it's a part of a change whose other part is still being made, looked at, or missing. */
const halfOf = (goes) => !!goes && (!!goes.look || goes.with.some((w) => !['ready', 'used'].includes(w.is)));
/** The rows of cards that one press uses together, as one row each. */
function asOne(rows) {
  const sets = new Map();
  for (const r of rows) {
    const id = r.x.goes?.all?.id;
    if (id) sets.set(id, [...(sets.get(id) || []), r]);
  }
  return rows.flatMap((r) => {
    const { id, stamp, more } = r.x.goes?.all || {},
      parts = id && sets.get(id);
    if (!parts) return [r];
    if (parts[0] !== r) return [];
    const alone =
      parts.find((p) => p.alone)?.alone ||
      (more
        ? 'The board changes with them, so look at all of it first.'
        : stamp
          ? ''
          : 'Something in it needs a press of its own first.');
    return [
      {
        ...r,
        key: `${id} ${parts.map((p) => p.x.offer).join(' ')}`,
        parts,
        says: parts.flatMap((p) => p.says),
        mind: parts.map((p) => p.mind).find(Boolean) || '',
        alone,
        ticked: !alone && parts.every((p) => p.ticked),
      },
    ];
  });
}

/**
 * The list. offered: the changes that wait. stacks: linked stacks that are behind, [{ stack, board, sum, says, ai }]. boards: theirs, as they are. marked(id): whether a card is sensitive. current: the open board.
 * Cards whose new versions are used as one (goes-with.js) are one row: parts has the row that each would be. One that goes with a card that isn't ready isn't ticked.
 * Answers [{ key, x or stack, pane, board, says: lines, mind: what to look at first, or '', ticked: whether it's a plain one, which "All" takes too, alone: why it can't be taken here, or '' }], those on the open board first, and there those with a tick.
 */
export function updatesOf({ offered, stacks, boards, marked, current }) {
  const cards = offered.flatMap((x) => {
    if (testsSay(x.tests, Infinity)?.quiet) return []; // it goes in by itself
    const at = boards.flatMap((board) =>
        board.layout.panes.filter((p) => p.made === x.id).map((pane) => ({ pane, board })),
      ),
      here = at.find(({ board }) => board.id === current) || at[0];
    if (!here) return []; // its cards were closed
    const mind = mindSaid(x),
      alone = at.some(({ pane }) => marked(pane.id))
        ? 'It’s sensitive, so it’s updated on the card.'
        : x.open
          ? 'Its code is open in the editor.'
          : x.joins
            ? 'It joins Hetu’s changes with yours, so it’s looked at on the card.'
            : x.whole
              ? ''
              : 'Look at this change in the editor.';
    return [
      {
        key: `${x.id} ${x.offer}`,
        x,
        ...here,
        more: at.length - 1,
        says: x.says,
        mind,
        alone,
        ticked: !alone && !mind && !x.mind && !halfOf(x.goes),
      },
    ];
  });
  const links = stacks.flatMap((stack) => {
    const board = boards.find((b) => b.id === stack.board),
      pane = board?.layout.panes.find((p) => p.id === stack.stack);
    return pane
      ? [
          {
            key: `${stack.stack} ${stack.sum}`,
            stack,
            pane,
            board,
            more: 0,
            says: [`${stack.ai ? 'By an AI: ' : 'From its original: '}${stack.says}.`],
            mind: '',
            alone: '',
            ticked: true,
          },
        ]
      : [];
  });
  return [...asOne(cards), ...links].sort(
    (a, b) => (b.board.id === current) - (a.board.id === current) || b.ticked - a.ticked,
  );
}
/** Those "All" ticks: the plain ones. What has a reason to look first is ticked by itself, so one press never answers for all of those. */
export const plainOf = (list) => list.filter((r) => r.ticked);
/** How many of them a press can take. */
export const takeable = (list) => list.filter((r) => !r.alone).length;
/** How many cards one is for. */
export const sizeOf = (r) => r.parts?.length || 1;
export const some = (n, one) => `${n} ${n === 1 ? one : `${one}s`}`;
/** "3 cards and 1 stack" */
export const counted = (rows) => {
  const stacks = rows.filter((r) => r.stack).length,
    cards = rows.reduce((n, r) => n + (r.stack ? 0 : sizeOf(r)), 0);
  return [cards && some(cards, 'card'), stacks && some(stacks, 'stack')].filter(Boolean).join(' and ');
};
/**
 * What they ticked or unticked themselves. kept: a Map to keep it in. Unticked stays so. A tick stands for what the row said then: when it has another reason to look first,
 * such as a test that failed since, it's as it is beforehand again.
 */
export function makeTicks(kept) {
  const says = (r) =>
    JSON.stringify([
      r.says,
      ...(r.parts || [r]).map((p) => [p.mind, p.x?.mind, p.x?.care, p.x?.goes?.with, p.x?.goes?.look]),
    ]);
  return {
    tick: (r, is) => void kept.set(r.key, is && says(r)),
    on: (r) => !r.alone && kept.get(r.key) !== false && (r.ticked || kept.get(r.key) === says(r)),
  };
}
/** How many cards all that a press can take are for. */
export const cardsIn = (list) => list.reduce((n, r) => n + (r.alone ? 0 : sizeOf(r)), 0);
