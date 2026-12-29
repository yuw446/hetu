// The way to the routines (routines.js), at the foot of the boards' bar over the System board, and the same in a phone's list of boards. The changes they suggest
// wait with everything else that does (all-waits.js), which counts them. Only for who has routines (S.routines: { rev, waits: [{ id, by, n }], news }), so never in Work, on the open
// board or in a copy on a computer.
import { get } from '../shared/parts.js';
import { api } from '../shared/api.js';
import { waiting } from './all-waits.js';

/** desk: el, icon, S, ui, openPart, pane(id), touch, retitle(pane) and what openRoutines takes, by the names they have there. */
export function makeRoutineRow(desk) {
  const { el, icon, S, ui, openPart } = desk;
  // The security check found something that wasn't looked at yet. It isn't a yes that waits, so it's no part of that list.
  const said = () => (S.routines?.news ? 'Routines. The security check found something new' : 'Routines');
  const dot = () => (S.routines?.news ? el('span', { class: 'routine-dot' }) : null);
  let win = null,
    begun = false;
  const open = (restore = null, at = '', more = {}) =>
    openPart('agents/routines.js', (m) => {
      win = m.openRoutines(
        { ...desk, took },
        {
          ...{ at, ...more },
          restore: restore || (node.checkVisibility() ? node : ui.menuButton),
          closed: () => {
            win = null;
          },
        },
      );
    });
  const node = el('button', {
    class: 'tab bar-docs bar-routines',
    type: 'button',
    hidden: true,
    title: 'Routines',
    'aria-haspopup': 'dialog',
    onclick: () => open(),
  });
  /** The security check begins with the first page that's open, which knows the time zone (src/agents/security-check.js). */
  function begin() {
    begun = true;
    void api('/desk/api/security-check', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ do: 'begin', tz: Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC' }),
    }).catch(() => {
      begun = false;
    });
  }
  /** The row as things are now. Called with every drawing of the bar. */
  function draw() {
    if (S.routines?.begin && !begun) begin();
    node.hidden = !S.routines;
    node.title = said();
    node.setAttribute('aria-label', said());
    desk.fill(node, icon('clock'), el('span', { class: 'tab-name' }, 'Routines'), dot());
  }
  /** The same for a phone's list of boards. went(): the list goes first. */
  const listed = (went) =>
    S.routines
      ? el(
          'button',
          {
            class: 'tab tab-foot routine-row',
            type: 'button',
            'aria-haspopup': 'dialog',
            title: said(),
            'aria-label': said(),
            onclick: () => {
              went();
              open(ui.menuButton);
            },
          },
          el('span', { class: 'tab-mark' }, icon('clock')),
          el('span', { class: 'tab-name' }, 'Routines'),
          dot(),
        )
      : null;
  /** What the server says of them now, with each look for what changed. */
  function heard(now) {
    if (!now || !S.routines || now.rev === S.routines.rev) return;
    const was = S.routines.news;
    S.routines = now;
    if (!was !== !now.news) desk.drawn();
    waiting.fresh();
    win?.fresh();
    card.fresh();
  }
  /** What an answer changed: the page has the tabs at once, and the boards' new names come with the next look. run: a list that was answered. */
  function took(got, run = '') {
    if (got.tabs) S.settings.tabs = got.tabs;
    else if ('tabs' in got) delete S.settings.tabs;
    if (S.routines) S.routines = { ...S.routines, waits: S.routines.waits.filter((x) => x.id !== run) };
    desk.drawn();
    desk.look();
  }
  waiting.source('routines', {
    list: () =>
      (S.routines?.waits ?? []).map((x) => ({
        id: x.id,
        icon: 'clock',
        title: 'Your boards’ tabs',
        line: `${x.n} ${x.n === 1 ? 'change' : 'changes'} · ${x.by}`,
      })),
    async part(row, frame) {
      const [{ routinePart }, { when }] = await Promise.all([
        get('agents/routine-waits.js'),
        get('agents/routines.js'),
      ]);
      return routinePart({ ...desk, took, when, words: (id) => open(null, id) }, row, frame);
    },
  });
  /** What's on a Routine card (routine-card.js). */
  const card = desk.part(async () =>
    (await get('agents/routine-card.js')).makeRoutineCard(desk, {
      pane: desk.pane,
      set(id, change) {
        const p = desk.pane(id);
        if (!p) return;
        Object.assign(p, change);
        desk.touch();
      },
      renamed(id) {
        const p = desk.pane(id);
        if (p) desk.retitle(p);
      },
      open: (at, more) => open(null, at, more),
    }),
  );
  return {
    card,
    node,
    draw,
    listed,
    news: () => !!S.routines?.news,
    open,
    heard,
    bring: () => get('agents/routines.js'),
  };
}
