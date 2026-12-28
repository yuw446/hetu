import { EVENTS } from '../cords/patch.js';
import { makeHost } from '../basics/host.js';
import { onWaiting } from './waiting.js';
// The cards that set off a chain: a button, a timer, and an Event trigger.

const EVERY = [
  [5, 'Every 5 minutes'],
  [15, 'Every 15 minutes'],
  [30, 'Every 30 minutes'],
  [60, 'Every hour'],
  [180, 'Every 3 hours'],
  [720, 'Every 12 hours'],
];
const BUSY = { queue: 'Queue it', skip: 'Skip', replace: 'Replace it', beside: 'Side by side' };

export function makeStarters(ai) {
  const {
    when,
    h,
    pane,
    eventOf,
    set,
    flush,
    el,
    fill,
    iconButton,
    cards,
    refresh,
    add,
    start,
    answerEl,
    tell,
    power,
    button,
  } = ai;
  const roots = new Map(), // a Button's id → where it's drawn
    host = makeHost(h, {
      pane,
      save(id, change) {
        set(id, change);
        flush();
      },
      async fire(id) {
        const root = roots.get(id);
        tell(root, '');
        const problem = await start(id);
        tell(root, problem, !!problem);
        return problem;
      },
      waits: onWaiting,
    });
  /** What a card that starts chains does when its last one is still going, tucked behind a button (more), and how many wait (count). { root, more, count, refresh } */
  function busyRow(p) {
    const pick = el(
      'select',
      {
        onchange: () => {
          set(p.id, { busy: pick.value === 'queue' ? undefined : pick.value });
          flush();
        },
      },
      Object.entries(BUSY).map(([k, t]) => el('option', { value: k }, t)),
    );
    const count = el('span', { class: 'card-count', role: 'status' });
    const root = el('div', { class: 'card-more', hidden: true }, el('label', {}, 'If it’s still running ', pick));
    const more = iconButton(
      'tune',
      'More settings',
      () => {
        root.hidden = !root.hidden;
        more.setAttribute('aria-expanded', String(!root.hidden));
      },
      { 'aria-expanded': 'false' },
    );
    return {
      root,
      more,
      count,
      refresh: () => {
        pick.value = pane(p.id)?.busy || 'queue';
        count.textContent = ai.line[p.id] ? `${ai.line[p.id]} waiting${ai.held[p.id] ? ' for your yes' : ''}` : '';
      },
    };
  }
  /** Its code is open (basics/button.html). Why nothing started is written under it here, as the desk does for a custom card. */
  function buttonView(p) {
    const root = host.view(p, button);
    roots.set(p.id, root);
    return add({
      id: p.id,
      root,
      refresh: () => host.tick(p.id),
      gone() {
        if (roots.get(p.id) !== root) return; // drawn anew meanwhile
        roots.delete(p.id);
        host.keep(new Set(roots.keys()));
      },
    });
  }
  /** A card that starts chains by itself while it's on: a timer, or an arrival card. */
  function starterView(p) {
    const now = () => pane(p.id) || p;
    const tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
    const on = iconButton('power', 'Turn on', () => {
      set(p.id, { on: now().on ? undefined : true });
      view.refresh();
      flush().then(refresh);
    });
    const said = el('span', { class: 'card-said', role: 'status' }),
      out = el('div', { class: 'ai-out' });
    const busy = busyRow(p);
    let row;
    if (p.app === 'timer') {
      const often = el(
        'select',
        {
          'aria-label': 'How often',
          onchange: () => {
            set(
              p.id,
              often.value === 'daily'
                ? { daily: at.value || '08:00', tz }
                : { every: Number(often.value), daily: undefined, tz: undefined },
            );
            view.refresh();
          },
        },
        EVERY.map(([v, t]) => el('option', { value: String(v) }, t)),
        el('option', { value: 'daily' }, 'Every day at'),
      );
      const at = el('input', {
        type: 'time',
        value: '08:00',
        'aria-label': 'Time of day',
        onchange: () => {
          if (at.value) set(p.id, { daily: at.value, tz });
        },
      });
      row = {
        root: [often, at],
        refresh: () => {
          const x = now();
          often.value = x.daily ? 'daily' : String(EVERY.some(([v]) => v === x.every) ? x.every : 60);
          at.hidden = !x.daily;
          if (x.daily && document.activeElement !== at) at.value = x.daily;
        },
      };
    } else {
      const kind = el('select', {
        'aria-label': 'What to wait for',
        onchange: () => {
          set(p.id, { watch: kind.value });
          view.refresh();
          flush();
        },
      });
      let of = null; // the app whose events the list shows
      row = {
        root: [kind],
        refresh: () => {
          const e = eventOf(p.id);
          kind.hidden = !e;
          on.disabled = !e && !now().on;
          if (e && of !== e.app) {
            of = e.app;
            fill(
              kind,
              Object.entries(EVENTS[e.app]).map(([k, t]) => el('option', { value: k }, t)),
            );
          }
          if (e) kind.value = e.type;
        },
      };
    }
    const view = {
      id: p.id,
      root: el(
        'div',
        { class: 'card-root' },
        el(
          'div',
          { class: 'card-look text wide' },
          el('div', { class: 'ai-bar' }, row.root),
          p.app === 'arrival' ? out : null,
        ),
        busy.root,
        el('div', { class: 'card-bar' }, on, busy.more, said, busy.count),
      ),
    };
    view.refresh = () => {
      const x = now(),
        c = cards.get(p.id);
      row.refresh();
      busy.refresh();
      power(on, x.on);
      h.turns(p.id, { on: !!x.on, cant: on.disabled, flip: () => on.click() });
      view.root.closest('.pane')?.classList.toggle('working', !!x.on);
      const bad = !!(x.on && c?.problem),
        text = bad ? c.problem : x.on ? 'On' : 'Off';
      tell(
        view.root,
        text,
        bad,
        bad || !x.on
          ? text
          : p.app === 'arrival'
            ? 'It looks every few minutes, also when this page is closed'
            : 'It goes off even when this page is closed',
      );
      const none =
        p.app === 'arrival' && !eventOf(p.id)
          ? 'Plug an app into the top: Invento, the garden, to-do or Notes. Or Feedback.'
          : 'What comes shows here.';
      if (view.shown === (c?.answer || none)) return;
      view.shown = c?.answer || none;
      fill(
        out,
        c?.answer
          ? [el('p', { class: 'card-empty' }, `Last came ${when(c.answeredAt)}`), answerEl(c.answer)]
          : el('p', { class: 'card-empty' }, none),
      );
    };
    return add(view);
  }

  return { busyRow, buttonView, starterView };
}
