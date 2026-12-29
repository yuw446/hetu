// The Routines window: work that Claude Code on the owner's own computer does again at the times set here (src/agents/routines.js). At the left all there are,
// beside it the one that's chosen: what it does, when, and how its runs went, with the changes an earlier one made or suggested (routine-set.js). Those that wait for an answer
// have it in the window of all that waits (all-waits.js, routine-waits.js).
import { openWindow } from '../settings/window.js';
import { api } from '../shared/api.js';
import { makeCheckPage } from './security-view.js';
import { waiting } from './all-waits.js';
import { drawSet, press, setOf, things } from './routine-set.js';

const OFTEN = {
  day: 'Every day',
  weekdays: 'On weekdays',
  mon: 'Every Monday',
  tue: 'Every Tuesday',
  wed: 'Every Wednesday',
  thu: 'Every Thursday',
  fri: 'Every Friday',
  sat: 'Every Saturday',
  sun: 'Every Sunday',
  month: 'On the 1st of the month',
};
/** Only when it's pressed. The security check has no such choice: it's there to look by itself. */
export const PRESSED = (r) => r.often === 'press';
const FIRST =
  'Put new boards in the group they fit, and give each an icon, a colour and a name that says what it’s for.';
const HERE = Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
const DAY = 86_400_000;

const clock = (at) => new Date(at).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
const dayOf = (at) => new Date(at).setHours(0, 0, 0, 0);
/** When, in short: Today, Tomorrow or Yesterday, a weekday in the days around, else the date. */
export function when(at, now = Date.now()) {
  const days = Math.round((dayOf(at) - dayOf(now)) / DAY),
    day =
      { '-1': 'Yesterday', 0: 'Today', 1: 'Tomorrow' }[days] ||
      new Date(at).toLocaleDateString(
        [],
        days > 0 && days < 7 ? { weekday: 'long' } : { month: 'short', day: 'numeric' },
      );
  return `${day}, ${clock(at)}`;
}
/** Why one that's due hasn't begun. where: its computer. */
export const HELD = {
  halted: () => 'You stopped everything, so it waits',
  other: () => 'Begins after the one that’s running',
  day: () => 'Six runs in a day is the most, so it waits',
  away: (where) => `Waits until ${where} is on`,
  limit: (where) => `Waits: today’s answers on ${where} are used up`,
  old: (where) => `Waits: the Hetu app on ${where} needs an update`,
  signin: (where) => `Waits: Claude Code on ${where} isn’t signed in`,
  missing: (where) => `Waits: Claude Code isn’t installed on ${where}`,
  off: (where) => `Waits: Claude Code is off for Hetu on ${where}`,
};
/** How a run went, in a line. */
export function wentHow(r) {
  if (r.state === 'on') return 'Running now';
  if (r.state === 'away') return 'Its computer went away';
  if (r.state === 'stopped') return 'Stopped';
  if (r.state === 'failed') return r.why || 'It didn’t finish';
  if (!r.list) return 'Nothing to change';
  if (r.list === 'waits') return `${things(r.n)} to look at`;
  if (r.list === 'left') return `${things(r.n)}, not applied`;
  if (r.list === 'undone') return `${things(r.did)} applied, then undone`;
  return r.did === r.n ? `${things(r.n)} applied` : `${r.did} of ${things(r.n)} applied`;
}

/** desk: el, fill, icon, iconButton, took(got): the tabs are what an answer says, computers(): the page of Settings with them. at: the one to begin with. Answers { fresh() }. */
export function openRoutines(desk, { at = '', often = 'mon', made = null, restore, closed }) {
  const { el, fill, icon, iconButton } = desk;
  let all = null, // what the server says: { routines, computers }
    // the one that's open: its id, 'new', or '' for the first
    seeing = null, // the list that's open: { id }, or null for the words and the time
    draft = null, // what was typed and not saved: { of, name, words, often, time, computer }
    drawn = '',
    busy = false;
  const given = at;
  const { dialog, list, page, hear, parts } = openWindow({
    ...{ el, iconButton, name: 'routines', title: 'Routines', restore, closed },
    unsaved: () => (dirty() ? 'What you changed in this routine isn’t saved.' : null),
  });
  const body = dialog.querySelector('.win-body');
  const one = () => all?.routines.find((r) => r.id === at) || null,
    waits = (r) => r.runs.find((x) => x.list === 'waits'),
    where = (r) => all.computers.find((c) => c.id === r.computer)?.name || 'its computer';
  const kept = (r) =>
    r
      ? { name: r.name, words: r.words, often: r.often, time: r.time, computer: r.computer }
      : {
          name: '',
          words: '',
          often,
          time: '08:00',
          computer: all.computers.find((c) => !c.old)?.id || all.computers[0]?.id || '',
        };
  const now = () => (draft?.of === at ? draft : { of: at, ...kept(one()) });
  const dirty = () => {
    if (!all || draft?.of !== at) return false;
    const was = kept(one());
    return Object.keys(was).some((k) => draft[k] !== was[k]);
  };

  const safety = makeCheckPage(desk, {
    ...{ page, parts, hear, OFTEN, when, back: () => back(), listed: () => drawList(), close: () => dialog.close() },
  });

  // ---------- the list ----------
  const line = (r) => {
    const w = waits(r);
    return r.on
      ? 'Running now'
      : w
        ? `${things(w.n)} to look at`
        : !r.live
          ? 'Off'
          : r.held
            ? 'Waits'
            : r.next
              ? when(r.next)
              : 'When you start it';
  };
  function drawList() {
    const item = (id, sign, name, says, dot) =>
      el(
        'button',
        { type: 'button', class: 'win-item', 'aria-current': id === at ? 'true' : null, onclick: () => go(id) },
        icon(sign),
        el('span', {}, el('b', {}, name), el('small', {}, says)),
        dot ? el('span', { class: 'routine-dot' }) : null,
      );
    fill(
      list,
      safety.there() ? item('check', 'shield', 'Security check', safety.line(), safety.asks()) : null,
      all.routines.map((r) => item(r.id, 'clock', r.name, line(r), waits(r))),
      el(
        'button',
        {
          type: 'button',
          class: 'win-item win-last',
          'aria-current': at === 'new' ? 'true' : null,
          onclick: () => go('new'),
        },
        icon('plus'),
        el('span', {}, 'New routine'),
      ),
    );
  }
  /** Open one. What was typed in another stays until it's opened again or the window is closed. */
  function go(id, { set = null } = {}) {
    if (id !== at) draft = null;
    at = all.routines.some((x) => x.id === id) || (id === 'check' && safety.there()) ? id : 'new';
    seeing = set;
    body.dataset.at = 'page';
    draw();
  }
  const back = () =>
    iconButton(
      'back',
      'All routines',
      () => {
        body.dataset.at = 'list';
        list.querySelector('[aria-current]')?.focus();
      },
      { class: 'icon routine-back' },
    );

  // ---------- one routine ----------
  /** Send a press, and take in what came of it. Answers it, or null when it didn't work, which is said. */
  async function send(what, say) {
    if (busy) return null;
    busy = true;
    page.setAttribute('aria-busy', 'true');
    for (const b of page.querySelectorAll('button')) b.disabled = true;
    const r = await press(what);
    busy = false;
    page.removeAttribute('aria-busy');
    for (const b of page.querySelectorAll('button')) b.disabled = false;
    if (!dialog.open) return r.ok ? r : null;
    if (r.ok) {
      all = { routines: r.routines, computers: r.computers };
      return r;
    }
    say(r.error || 'That didn’t work. Try again.', { bad: true });
    return null;
  }
  const field = (name, node, cls = '') => el('label', { class: `routine-field ${cls}` }, el('span', {}, name), node);
  function drawOne() {
    const r = one(),
      n = now(),
      keep = (k) => (e) => {
        draft = { ...now(), of: at, [k]: e.target.value };
        time.hidden = PRESSED(now());
        foot();
      };
    const pick = (k, options) =>
      el(
        'select',
        { onchange: keep(k) },
        options.map(([value, text]) => el('option', { value, selected: n[k] === value }, text)),
      );
    const words = el('textarea', {
      class: 'routine-words',
      rows: '3',
      maxlength: '2000',
      'aria-label': 'What it does',
      placeholder: FIRST,
      oninput: keep('words'),
    });
    words.value = n.words;
    const name = el('input', {
      type: 'text',
      maxlength: '60',
      placeholder: 'Tidy the tabs',
      autocomplete: 'off',
      oninput: keep('name'),
    });
    name.value = n.name;
    const time = el('input', { type: 'time', required: true, 'aria-label': 'Time', oninput: keep('time') });
    time.value = n.time;
    time.hidden = PRESSED(n);
    const places = all.computers;
    const past = r?.runs.filter((x) => x.state !== 'on') || [];
    const under = el('div', { class: 'win-foot' });
    fill(
      page,
      el(
        'div',
        { class: 'win-rows' },
        el('div', { class: 'routine-head' }, back(), el('h3', {}, r ? r.name : 'New routine')),
        r?.ended ? el('p', { class: 'win-note bad' }, r.ended) : null,
        places.length ? null : noComputer(),
        el('div', { class: 'routine-field' }, el('span', {}, 'What it does to your boards’ tabs'), words),
        el(
          'div',
          { class: `routine-fields set-form${places.length > 1 ? ' more' : ''}` },
          field('Name', name),
          el(
            'div',
            { class: 'routine-when' },
            field('When', pick('often', [['press', 'Only when I press Start'], ...Object.entries(OFTEN)])),
            time,
          ),
          places.length > 1
            ? field(
                'On',
                pick(
                  'computer',
                  places.map((c) => [c.id, c.name]),
                ),
              )
            : null,
        ),
        past.length
          ? el(
              'section',
              { class: 'routine-past' },
              el('h4', {}, 'Earlier'),
              el(
                'ul',
                {},
                past.map((x) => el('li', {}, el('time', {}, when(x.at)), history(x))),
              ),
            )
          : null,
      ),
      under,
    );
    function foot() {
      const usual = el('small', { class: 'routine-next' }, says(r)),
        { node, say } = parts.line(usual),
        { words: act } = parts,
        old = places.length && places.every((c) => c.old),
        ready = places.length && !old;
      const save = async (on) => {
        if (!now().words.trim()) {
          words.focus();
          return say('Write what it should do.', { bad: true });
        }
        const { of, ...x } = now(),
          got = await send({ do: 'save', ...(r ? { id: r.id } : {}), ...x, tz: HERE }, say);
        if (!got) return;
        draft = null;
        if (!r) made?.(got.id);
        at = got.id;
        // It's turned on only as it was saved here, not as another page may have changed it since.
        if (on && !(await send({ do: 'on', id: at, seen: one() }, (text) => (draw(), footSay(text))))) return;
        draw();
      };
      footSay = (text) => say(text, { bad: true });
      const w = r && waits(r);
      fill(
        under,
        node,
        r ? del(r, under, foot) : null,
        r?.on
          ? act('Stop', async () => (await send({ do: 'stop', id: r.id }, say)) && draw())
          : r?.live && !dirty() && !w
            ? act(PRESSED(r) ? 'Start' : 'Run now', async () => (await send({ do: 'run', id: r.id }, say)) && draw())
            : null,

        dirty() && r ? act('Save', () => save(false), { class: r.live ? 'card-go' : 'plain' }) : null,
        r?.live
          ? dirty()
            ? null
            : act('Turn off', async () => (await send({ do: 'off', id: r.id }, say)) && draw())
          : el('button', { type: 'button', class: 'card-go', disabled: !ready, onclick: () => save(true) }, 'Turn on'),
        w && !dirty() ? act(`See ${things(w.n)}`, () => toWaiting(w), { class: r.live ? 'card-go' : 'plain' }) : null,
      );
    }
    foot();
  }
  let footSay = () => {};
  const says = (r) =>
    r?.on
      ? 'Running now'
      : r?.live
        ? r.held && HELD[r.held]
          ? HELD[r.held](where(r))
          : r.next
            ? `Next: ${when(r.next)}`
            : 'Runs when you press Start'
        : all.computers.length
          ? 'Claude Code does it on your plan. You say yes to each change.'
          : '';
  const history = (x) =>
    x.kept
      ? el(
          'button',
          {
            type: 'button',
            class: 'plain',
            onclick: () => (x.list === 'waits' ? toWaiting(x) : go(at, { set: { id: x.id } })),
          },
          wentHow(x),
        )
      : el('span', {}, wentHow(x));
  const noComputer = () =>
    el(
      'p',
      { class: 'win-note' },
      'A routine runs on a computer of yours that has the Hetu app, with Claude Code switched on in it. ',
      el(
        'button',
        {
          type: 'button',
          class: 'docs-link',
          onclick: () => {
            dialog.close();
            desk.computers();
          },
        },
        'Open Computers',
      ),
    );
  /** Delete, which asks once more in the same place. */
  const del = (r, under, foot) =>
    iconButton('trash', 'Delete this routine', () => {
      const no = parts.words('Cancel', foot);
      fill(
        under,
        el('span', { class: 'win-ask' }, 'Delete it, with its history?'),
        no,
        parts.words(
          'Delete',
          async () => {
            if (!(await send({ do: 'delete', id: r.id }, (text) => (foot(), footSay(text))))) return;
            hear('Deleted');
            at = '';
            draft = null;
            go(all.routines[0]?.id || 'new');
          },
          { class: 'plain danger' },
        ),
      );
      no.focus();
    });

  /** A list that waits for an answer has it where all that waits is. */
  function toWaiting(x) {
    dialog.close();
    waiting.open('routines', x.id);
  }

  // ---------- a list that had its answer ----------
  async function drawChanges() {
    const mine = seeing;
    let set;
    try {
      set = await setOf(mine.id);
    } catch {
      set = false;
    }
    if (seeing !== mine || !dialog.open) return;
    if (!set) {
      seeing = null;
      drawOne();
      if (set === false) footSay('The changes didn’t arrive. Try again in a moment.');
      return;
    }
    const { node, say } = parts.line(el('small', {})),
      undo = parts.words('Undo', async () => {
        const got = await send({ do: 'undo', run: set.id }, say);
        if (!got) return;
        desk.took(got);
        seeing = null;
        draw();
        if (got.stay.length) footSay(`Undone, except what you changed since: ${got.stay.join(', ')}`);
        else hear('Undone');
      }),
      n = things(set.rows.length);
    fill(
      page,
      el(
        'div',
        { class: 'win-rows' },
        el(
          'div',
          { class: 'routine-head' },
          back(),
          el(
            'h3',
            {},
            set.shut === 'applied'
              ? `${set.did} of ${n} applied`
              : `${n}, ${set.shut === 'undone' ? 'undone' : 'not applied'}`,
          ),
          el('small', {}, when(set.at)),
        ),
        drawSet({ el, icon }, set).root,
      ),
      el(
        'div',
        { class: 'win-foot' },
        parts.words('Words and time', () => go(at), { class: 'plain routine-to' }),
        node,
        set.undo ? undo : null,
      ),
    );
  }

  function draw() {
    drawn = JSON.stringify(all);
    drawList();
    if (at === 'check') safety.draw();
    else if (seeing) drawChanges();
    else drawOne();
  }
  async function load() {
    try {
      const r = await api('/desk/api/routines');
      if (!r.ok) throw new Error(String(r.status));
      const [got, other] = [await r.json(), await safety.load()];
      if (!dialog.open || busy || (JSON.stringify(got) === drawn && !other)) return;
      const first = !all,
        typing =
          !first && (dirty() || !!seeing || document.activeElement.matches('.win-page :is(input, textarea, select)'));
      all = got;
      if (first) {
        go(at || all.routines.find(waits)?.id || (safety.asks() ? 'check' : all.routines[0]?.id || 'check'));
        if (all.routines.length + safety.there() > 1 && !given) body.dataset.at = 'list'; // on a phone, which shows one of the two
      } else if (typing && (one() || at === 'new') && at !== 'check')
        drawList(); // the page stays as it is under the hand
      else go(at);
    } catch {
      if (!all && dialog.open)
        fill(
          page,
          el(
            'div',
            { class: 'win-rows' },
            el(
              'p',
              { class: 'win-note' },
              'The routines didn’t arrive. ',
              el('button', { type: 'button', class: 'docs-link', onclick: load }, 'Try again'),
            ),
          ),
        );
    }
  }
  body.dataset.at = 'page';
  load();
  return { fresh: load };
}
