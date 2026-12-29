// The Routine card (app 'routine'): one routine's steps, how it went last, and the button that starts it. A board with a few of them, pinned to the bar, is a launch pad.
// Which routine it is, is on the board (routine-rules.js); the rest is what the server says to its owner (src/agents/routines.js). It has no sockets: only a press starts it, never
// a cord, a timer or an AI. The first Start turns the routine on, which takes the passkey. What it suggests waits with everything else that does (all-waits.js).
import { api } from '../shared/api.js';
import { late } from '../shared/late.js';
import { waiting } from './all-waits.js';
import { CHECK, isRoutine, stepsOf } from './routine-rules.js';
import { press, things } from './routine-set.js';
import { HELD, PRESSED, wentHow, when } from './routines.js';

const AWAY = 'Hetu can’t be reached just now. Try again in a moment.';
/** The one that's ready-made, for a Hetu without any. */
const FIRST = {
  name: 'Tidy the tabs',
  words: [
    'Put new boards in the group they fit.',
    'Give each a name that says what it’s for.',
    'Give each an icon and a colour that go with its group.',
  ].join('\n'),
};
const LOOKS = [
  'Look through your cards’ code, connected apps, keys and computers, by fixed rules and without an AI.',
  'List what’s worth a look. It changes nothing by itself.',
];
const HERE = Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';

async function check(body) {
  try {
    const r = await api(
      '/desk/api/security-check',
      body && { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) },
    );
    return { ok: r.ok, ...(await r.json().catch(() => ({}))) };
  } catch {
    return { ok: false, error: AWAY };
  }
}

/** pane(id): the card as it is now. set(id, change): change it on its board. renamed(id): it has another name. open(at, { often, made }): the Routines window, at one or 'new'. */
export function makeRoutineCard({ el, fill, icon, iconButton }, { pane, set, renamed, open }) {
  let all = null, // what the server says: { routines, computers, check }
    trouble = '',
    coming = null,
    again = false;
  const views = new Set();
  const draw = () => {
    for (const v of views) {
      if (v.root.isConnected) v.seen = true;
      else if (v.seen) {
        views.delete(v); // closed, or drawn anew
        continue;
      }
      v.draw();
    }
  };
  const take = (got) => {
    all = { ...all, ...got };
    trouble = '';
    draw();
    for (const v of views) renamed(v.id);
  };
  /** Read it all once for every card. One more look when something changed meanwhile. */
  function load() {
    again = !!coming;
    return (coming ||= (async () => {
      try {
        const [r, c] = await Promise.all([api('/desk/api/routines'), check()]);
        if (!r.ok || !c.ok) throw new Error();
        take({ ...(await r.json()), check: c.check });
      } catch {
        trouble = AWAY;
        draw();
      }
      coming = null;
      if (again) await load();
    })());
  }
  /** The computer a new one gets, as in the window. */
  const first = () => (all.computers.find((c) => !c.old) || all.computers[0])?.id || '';
  const one = (id) => all?.routines.find((r) => r.id === id);

  /** What a routine's card says and does now: { name, steps, said, main: { label, go }, more, stop }. */
  function now(id) {
    if (id === CHECK) {
      const c = all.check;
      if (!c) return null;
      const n = c.found?.length || 0;
      return {
        name: 'Security check',
        steps: LOOKS,
        said: c.on
          ? 'Looking now'
          : c.at
            ? `${n ? `${n} to look at` : 'Nothing found'} · ${when(c.at)}`
            : 'Not run yet',
        busy: !!c.on,
        main: c.on ? null : { label: 'Start', go: () => check({ do: 'now' }) },
        see: !c.on && n ? { label: `See ${n}`, go: () => open(CHECK) } : null,
      };
    }
    const r = one(id);
    if (!r) return null;
    const waits = r.runs.find((x) => x.list === 'waits'),
      last = r.runs[0], // still 'on' for a moment after Stop
      where = all.computers.find((c) => c.id === r.computer)?.name || 'its computer';
    return {
      name: r.name,
      steps: stepsOf(r.words),
      bad: r.ended || '',
      busy: !!r.on,
      said: r.on
        ? 'Running now'
        : r.held && HELD[r.held]
          ? HELD[r.held](where)
          : waits
            ? '' // the button says it
            : last && r.live
              ? `${wentHow(last.state === 'on' ? { state: 'stopped' } : last)} · ${when(last.at)}`
              : place(r),
      see: waits && !r.on ? { label: `See ${things(waits.n)}`, go: () => waiting.open('routines', waits.id) } : null,
      main:
        r.on || r.held
          ? { label: r.on ? 'Stop' : 'Don’t wait', plain: true, go: () => press({ do: 'stop', id }) }
          : waits
            ? null
            : { label: 'Start', go: () => start(r) },
    };
  }
  /** Where it runs, said before the Start that asks for the passkey: that's a yes to this computer too. */
  function place(r) {
    if (!all.computers.length) return 'Needs Claude Code on a computer of yours';
    if (!r.computer) return 'Runs on any of your computers';
    const its = all.computers.find((c) => c.id === r.computer);
    return its ? `Runs on ${its.name}` : 'Its computer isn’t connected';
  }
  /** The first Start turns it on as it was shown here. From then on a press is enough. */
  async function start(r) {
    if (!r.live) {
      const got = await press({ do: 'on', id: r.id, seen: r });
      if (!got.ok) return got;
      take({ routines: got.routines, computers: got.computers });
    }
    return press({ do: 'run', id: r.id });
  }

  function view(p) {
    const id = p.id,
      at = () => pane(id)?.routine;
    let busy = false,
      wrong = '',
      choosing = false,
      drawn = '',
      shown = '', // which buttons the bar has
      since = 0; // and from when
    /** They change by themselves when a run ends, so a press meant for Stop could land on Start: they rest for a moment first. */
    const rested = (what) => (e) => late(what, since)(e);
    const look = el('div', { class: 'card-look text routine-card', tabindex: '0' }),
      bad = el('p', { class: 'card-said bad', role: 'alert', hidden: true }),
      main = el('button', { type: 'button', onclick: rested(() => go(now(at())?.main)) }),
      see = el('button', { type: 'button', class: 'card-go', onclick: rested(() => now(at())?.see?.go()) }),
      edit = iconButton('pencil', 'Steps and time', () => open(at())),
      said = el('span', { class: 'card-said', role: 'status' }),
      bar = el('div', { class: 'card-bar' }, main, see, edit, said),
      root = el('div', { class: 'card-root' }, look, bad, bar);
    /** One press, which answers at once. */
    async function go(what, then = () => {}) {
      if (!what || busy) return;
      busy = true;
      wrong = '';
      draw();
      const got = await what.go();
      busy = false;
      if (got.ok) {
        take(got.routines ? { routines: got.routines, computers: got.computers } : { check: got.check });
        then(got);
      } else wrong = got.error || 'That didn’t work. Try again.';
      draw();
    }
    const choose = (routine) => {
      choosing = false;
      set(id, { routine });
      draw();
      renamed(id);
    };
    function picks() {
      const row = (sign, name, small, onclick) =>
        el(
          'button',
          { type: 'button', disabled: busy, onclick },
          icon(sign),
          el('span', {}, name),
          small ? el('small', {}, small) : null,
        );
      return el(
        'div',
        { class: 'card-pick', role: 'group', 'aria-label': 'Which routine this card starts' },
        all.routines.map((r) => row('clock', r.name, PRESSED(r) ? '' : 'On a schedule', () => choose(r.id))),
        all.routines.length
          ? null
          : row('clock', FIRST.name, '', () =>
              go(
                {
                  go: () => press({ do: 'save', ...FIRST, often: 'press', time: '08:00', tz: HERE, computer: first() }),
                },
                (got) => choose(got.id),
              ),
            ),
        all.check ? row('shield', 'Security check', '', () => choose(CHECK)) : null,
        row('plus', 'New routine', '', () => open('new', { often: 'press', made: choose })),
      );
    }
    function drawNow() {
      const it = all && isRoutine(at()) ? now(at()) : null,
        pick = all && (choosing || !it),
        key = JSON.stringify([!!all, trouble, pick, busy, pick ? [all.routines, !!all.check] : it?.steps]);
      if (key !== drawn) {
        drawn = key;
        fill(
          look,
          !all
            ? el('p', { class: 'card-empty', 'aria-busy': String(!trouble) }, trouble || 'Getting the routine…')
            : pick
              ? [
                  isRoutine(at()) && !choosing
                    ? el('p', { class: 'card-empty' }, 'That routine was deleted. Choose another.')
                    : null,
                  picks(),
                ]
              : it.steps.length > 1
                ? el(
                    'ol',
                    { class: 'routine-steps' },
                    it.steps.map((s) => el('li', {}, s)),
                  )
                : el('p', {}, it.steps[0]),
        );
      }
      bar.hidden = !it || pick;
      const has = bar.hidden ? '' : `${it.main?.label}/${it.see?.label}`;
      if (has !== shown) {
        shown = has;
        since = performance.now();
      }
      bad.textContent = wrong || it?.bad || '';
      bad.hidden = !bad.textContent;
      if (!it) return;
      main.hidden = !it.main;
      main.textContent = it.main?.label || '';
      main.className = it.main?.plain || it.see ? 'plain' : 'card-go';
      see.hidden = !it.see;
      see.textContent = it.see?.label || '';
      for (const b of [main, see]) b.disabled = busy;
      if (busy) main.setAttribute('aria-busy', 'true');
      else main.removeAttribute('aria-busy');
      said.textContent = said.title = it.said;
    }
    views.add({ id, root, draw: drawNow, seen: false });
    drawNow();
    if (!all) void load();
    return root;
  }
  return {
    view,
    fresh: () => void (views.size && load()),
    titleOf: (p) => (all && isRoutine(p.routine) && now(p.routine)?.name) || '',
  };
}
