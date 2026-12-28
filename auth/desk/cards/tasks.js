// Tasks cards: the to-do app's tasks on a board, to add, tick off and change. The tasks stay in the to-do app, which also sends the reminders: a
// card is one more device of it (tasks-store.js), by way of Hetu's graph (src/cards/tasks.js). A board keeps only which view a card shows.
import { colourCss } from './dress.js';
import {
  backOf,
  byOrder,
  countOf,
  groupsOf,
  listIn,
  listsOf,
  quickAdd,
  under,
  viewOf,
  withTicked,
} from './tasks-rules.js';
import { makeStore } from './tasks-store.js';
import { complete, reopen } from './todo-model.js';
import { dateText, firstOn, longDate, parseRepeat, repeatText, timeText, todayIn } from './todo-when.js';
import { startIn } from '../shared/typing.js';

/** With null for what isn't there, so that it's still told apart once it's kept as text. */
const nulls = (o, ...not) =>
  Object.fromEntries(
    Object.entries(o)
      .filter(([k]) => !not.includes(k))
      .map(([k, v]) => [k, v ?? null]),
  );
const EVERY = 20_000,
  STEPS = 30; // ms between looks; how many changes a card can take back
const HOLD = 4000,
  FADE = 240; // ms a ticked task stays to be unticked, and ms it takes to go (tasks-go in desk.css)
const REMIND = [
  ['', 'No reminder'],
  ['0', 'At the time'],
  ['10', '10 minutes before'],
  ['30', '30 minutes before'],
  ['60', '1 hour before'],
  ['1440', '1 day before'],
];
const RINGS = { 1: 'var(--bad)', 2: colourCss('orange'), 3: colourCss('blue') };

/** h: the desk's helpers. email: whose tasks they are. pane(id): that pane, if it's on the open board. panes(): all of them. set(id, view): the card shows that view. */
export function makeTasks(h, { email, pane, panes, set, wrote, unwrote }) {
  const { el, fill, icon, iconButton, setIcon, stay } = h,
    views = new Map(),
    key = `hetu-desk:tasks:${email}`; // views: pane id → its card
  let timer = 0,
    soon = 0;
  const store = makeStore({
    async ask(docs, since) {
      try {
        const r = await fetch(docs ? '/desk/api/tasks' : `/desk/api/tasks?since=${since}`, {
          ...(docs
            ? { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ docs }) }
            : {}),
          signal: AbortSignal.timeout(30_000),
        });
        return { ...(await r.json().catch(() => ({}))), status: r.status };
      } catch {
        return { status: 0 };
      }
    },
    keep: {
      load: () => {
        try {
          return JSON.parse(localStorage.getItem(key));
        } catch {
          return null;
        }
      },
      save: (waiting) => {
        try {
          if (Object.keys(waiting).length) localStorage.setItem(key, JSON.stringify(waiting));
          else localStorage.removeItem(key);
        } catch {}
      },
    },
    changed: () => {
      for (const v of views.values()) v.draw();
    },
  });
  const wanted = () => panes().some((p) => p.app === 'tasks'),
    today = () => todayIn(store.state().tz);
  const look = () => store.sync().finally(plan);
  function plan() {
    clearTimeout(timer);
    if (wanted() && !document.hidden) timer = setTimeout(look, EVERY);
  }
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden && wanted()) look();
    else {
      clearTimeout(timer);
      if (store.waiting()) store.sync();
    }
  });
  addEventListener('online', () => {
    if (wanted()) look();
  });
  function keep(ids) {
    for (const id of views.keys()) if (!ids.has(id)) views.delete(id);
    if (!wanted()) clearTimeout(timer);
  }

  function view(p) {
    let open = '',
      showDone = false,
      steps = [],
      drawn = '',
      at = ''; // at: the view its button was last brought into sight for
    const now = () => viewOf((pane(p.id) || p).shows || 'today', listsOf(store.all())),
      one = (id) => (id ? store.get(id) : null);

    // ---------- just ticked off ----------
    // A ticked task is saved at once, but keeps its place for a moment, crossed out, so that a slip is easy to take back. Each tick starts the wait
    // again for all of them, and so does taking one back: a list that moves up between two presses would put another task under the finger. Nor is
    // the list drawn again while something is pressed, or that press would reach nothing.
    const ticked = new Map();
    let going = false,
      wait = 0,
      pressed = false; // task id → { was, is, step: what takes it back }
    const shown = () => withTicked(store.all(), ticked);
    const after = (ms, then) => {
      clearTimeout(wait);
      wait = setTimeout(() => (pressed ? after(100, then) : then()), ms);
    };
    function hold() {
      going = false;
      if (ticked.size)
        after(HOLD, () => {
          going = true;
          draw();
          after(FADE, letGo);
        });
      else clearTimeout(wait);
    }
    function press() {
      pressed = true;
      const up = () => {
        for (const k of ['pointerup', 'pointercancel']) removeEventListener(k, up, true);
        setTimeout(() => {
          pressed = false;
        }, 50);
      };
      for (const k of ['pointerup', 'pointercancel']) addEventListener(k, up, true);
    }
    function letGo() {
      clearTimeout(wait);
      going = false;
      ticked.clear();
      draw();
    }

    // ---------- changes ----------
    /** Make changes, say what they were, and remember how to take them back. */
    function change(said, changes, says = 'changed a task in') {
      const done = store.put(changes),
        n = crypto.randomUUID(),
        back = done.map((d) => backOf(d.before, d.after));
      steps.push({ n, back });
      steps = steps.slice(-STEPS);
      wrote(
        p.id,
        'tasks',
        back.map(({ id, was }) => ({ id, is: nulls(was) })),
        done.map(({ before, after }, i) => ({
          id: after.id,
          is: before
            ? nulls(Object.fromEntries(Object.keys(back[i].was).map((k) => [k, after[k]])))
            : nulls({ deleted: null, ...after }, 'updated'),
        })),
        says,
        { whole: true, about: { n } },
      );
      tell(said);
      send();
    }
    /** What was sent goes out a moment later, so that a few quick changes make one request. */
    const send = () => {
      clearTimeout(soon);
      soon = setTimeout(look, 400);
    };
    const tell = (text) => {
      said.textContent = text;
      back.disabled = !steps.length;
    };
    function undo(step = steps.at(-1)) {
      steps = steps.filter((s) => s !== step);
      if (step) {
        for (const { id } of step.back) ticked.delete(id);
        hold();
        store.put(step.back.map(({ id, was }) => ({ id, ...was })));
        unwrote(step.n);
        send();
      }
      tell(step ? 'Undone' : '');
    }
    function tick(t) {
      const slip = ticked.get(t.id);
      if (slip) return undo(slip.step);
      if (t.done) return change('Open again', [reopen(t, Date.now())], 'opened a task again in');
      const next = complete(t, { now: Date.now(), today: today(), by: 'Fran' });
      const { was } = backOf(t, next);
      ticked.set(t.id, { was, is: Object.fromEntries(Object.keys(was).map((k) => [k, next[k]])) });
      change(next.done ? 'Done' : `Next: ${dateText(next.due.date, today())}`, [next], 'ticked off a task in');
      ticked.get(t.id).step = steps.at(-1);
      hold();
    }
    function add(text, parent = null) {
      const made = quickAdd(text, { docs: store.all(), view: now(), today: today(), parent });
      if (!made) return false;
      change('Added', [made.made, made.task].filter(Boolean), 'added a task to');
      return true;
    }

    // ---------- the views, the line to add with, and the list ----------
    const nav = el('nav', { class: 'card-pick tasks-views', 'aria-label': 'Lists' });
    const line = el('input', {
      class: 'tasks-add',
      'aria-label': 'Add a task',
      placeholder: 'Add a task',
      autocomplete: 'off',
      enterkeyhint: 'done',
      maxlength: 500,
      oninput: () => hint(),
    });
    line.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && !e.isComposing && add(line.value)) {
        line.value = '';
        hint();
      }
    });
    const read = el('p', { class: 'tasks-read', 'aria-live': 'polite', hidden: true });
    /** What the line will make, as it's typed. */
    function hint() {
      const q = line.value.trim() && quickAdd(line.value, { docs: store.all(), view: now(), today: today() }),
        t = q?.task;
      const name =
          t &&
          (q.made
            ? `${q.made.archived === false ? 'Back from the archive' : 'New list'}: ${q.made.name}`
            : t.list && t.list !== listIn(now())
              ? store.get(t.list)?.name
              : ''),
        parts = !t
          ? []
          : [...when(t), t.priority < 4 && `P${t.priority}`, ...t.tags.map((x) => `@${x}`), name].filter(Boolean);
      read.textContent = parts.join(' · ');
      read.hidden = !parts.length;
    }
    const when = (t) =>
      [
        t.due && dateText(t.due.date, today()) + (t.due.time ? ` ${timeText(t.due.time)}` : ''),
        t.repeat && repeatText(t.repeat),
      ].filter(Boolean);
    const title = el('h2'),
      list = el('ul', { class: 'tasks-list' }),
      none = el('p', { class: 'card-empty' });
    const scroll = el('div', { class: 'card-look text tasks-look' }, title, list, none),
      main = el('section', { class: 'tasks-main' }, line, read, scroll);

    /** stays: done tasks are listed here too, so one just ticked off doesn't go. */
    function row(t, nested, stays) {
      const off = t.done || ticked.has(t.id),
        kids = under(shown(), t),
        v = now(),
        apart = ['today', 'upcoming'].includes(v),
        facts = [];
      if (t.due && !t.done) {
        const text =
          v === 'upcoming' || (v === 'today' && t.due.date === today())
            ? t.due.time && timeText(t.due.time)
            : when({ due: t.due })[0];
        if (text) facts.push(el('span', { class: t.due.date < today() ? 'late' : null }, text));
      }
      if (t.repeat && !t.done) facts.push(el('span', {}, repeatText(t.repeat)));
      if (kids.length)
        facts.push(el('span', {}, `${kids.filter((k) => k.done || ticked.has(k.id)).length} of ${kids.length}`));
      if (t.notes) facts.push(el('span', {}, 'Notes'));
      for (const x of t.tags) facts.push(el('span', {}, `@${x}`));
      if (apart && !nested) facts.push(el('span', { class: 'tasks-of' }, store.get(t.list)?.name || 'Inbox'));
      const ring = el(
        'button',
        {
          type: 'button',
          class: 'tasks-ring',
          style: RINGS[t.priority] ? { '--ring': RINGS[t.priority] } : null,
          'data-key': `ring ${t.id}`,
          'aria-pressed': String(off),
          'aria-label': `${off ? 'Not done' : 'Done'}: ${t.title}`,
          onclick: () => {
            const x = one(t.id);
            if (x) tick(x);
          },
        },
        el('span', { class: 'card-tick' }),
      );
      const what = el(
        'button',
        {
          type: 'button',
          class: 'tasks-what',
          'data-key': `open ${t.id}`,
          'aria-expanded': String(open === t.id),
          onclick: () => show(open === t.id ? '' : t.id),
        },
        el('span', {}, t.title || 'No title'),
        facts.length ? el('small', {}, facts) : null,
      );
      const inside = nested || apart ? [] : kids.filter((k) => showDone || !k.done).sort(byOrder);
      return el(
        'li',
        { class: off ? `tasks-done${going && !stays && ticked.has(t.id) ? ' tasks-going' : ''}` : null },
        el('div', { class: 'tasks-row' }, ring, what),
        inside.length
          ? el(
              'ul',
              {},
              inside.map((k) => row(k, true, showDone)),
            )
          : null,
      );
    }
    /** Fill a place again and leave the focus where it was. */
    function refill(place, ...kids) {
      const at = place.contains(document.activeElement) && document.activeElement.dataset.key;
      fill(place, ...kids);
      if (at)
        [...place.querySelectorAll('[data-key]')].find((n) => n.dataset.key === at)?.focus({ preventScroll: true });
    }

    // ---------- the open task ----------
    const side = el('aside', { class: 'tasks-side', 'aria-label': 'Task', hidden: true });
    let form = null; // the fields of the task it was made for, kept while it's open so that a sync takes no letter away
    function show(id) {
      const was = open;
      open = id;
      draw();
      if (id) side.querySelector('.tasks-shut').focus({ preventScroll: true });
      else
        [...list.querySelectorAll('[data-key]')]
          .find((n) => n.dataset.key === `open ${was}`)
          ?.focus({ preventScroll: true });
    }
    function makeForm(id) {
      const save = (more, text = 'Saved') => {
        const t = one(id);
        if (t) change(text, [{ ...more, id }]);
      };
      const input = (label, attrs, done) => {
          const n = el(attrs.tag || 'input', { ...attrs, tag: null, 'aria-label': label, onchange: () => done(n) });
          return n;
        },
        named = (label, n) => el('label', { class: 'card-field' }, el('span', {}, label), n);
      /** Half typed: some browsers tell of each key, with no value or the year 2 on the way to 2027. */
      const half = (n) => n.validity.badInput || (/^0/.test(n.value) && n.type === 'date');
      const from = el('p', { class: 'tasks-from' }),
        name = input('Task', { class: 'tasks-name', maxlength: 500 }, () =>
          name.value.trim() ? save({ title: name.value }) : update(),
        );
      const notes = input('Notes', { tag: 'textarea', placeholder: 'Notes', maxlength: 20000 }, () =>
        save({ notes: notes.value }),
      );
      const date = input('Date', { type: 'date', onblur: () => form?.id === id && one(id) && update() }, () => {
        const t = one(id);
        if (t && !half(date))
          save(
            date.value
              ? { due: { date: date.value, time: t.due?.time || null } }
              : { due: null, repeat: null, remind: null },
          );
      });
      const time = input('Time', { type: 'time', onblur: () => form?.id === id && one(id) && update() }, () => {
        const t = one(id);
        if (t && !half(time))
          save({
            due: { date: t.due?.date || today(), time: time.value || null },
            remind: time.value ? (t.remind ?? 0) : null,
          });
      });
      const repeat = input('Repeat', { placeholder: 'every wed', autocomplete: 'off' }, () => {
        const t = one(id),
          rule = parseRepeat(repeat.value);
        if (!t) return;
        if (repeat.value.trim() && !rule) {
          tell('That repeat can’t be read. Try “every 2 weeks”.');
          repeat.setAttribute('aria-invalid', 'true');
          return;
        }
        repeat.removeAttribute('aria-invalid');
        save({ repeat: rule, ...(rule && !t.due ? { due: { date: firstOn(rule, today()), time: null } } : {}) });
      });
      const remind = input('Reminder', { tag: 'select' }, () =>
        save({ remind: remind.value === '' ? null : Number(remind.value) }),
      );
      const lists = input('List', { tag: 'select' }, () => {
          const t = one(id);
          if (t)
            change('Saved', [
              { id, list: lists.value, section: '' },
              ...under(store.all(), t).map((k) => ({ id: k.id, list: lists.value, section: '' })),
            ]);
        }),
        section = input('Section', { tag: 'select' }, () => save({ section: section.value })),
        tags = input('Tags', { placeholder: 'errand, shop', autocomplete: 'off' }, () =>
          save({ tags: tags.value.split(',') }),
        );
      const levels = el(
        'div',
        { class: 'tasks-levels', role: 'group', 'aria-label': 'Priority' },
        [1, 2, 3, 4].map((n) =>
          el(
            'button',
            {
              type: 'button',
              style: { '--ring': RINGS[n] || 'var(--dim)' },
              'aria-label': n < 4 ? `Priority ${n}` : 'No priority',
              onclick: () => save({ priority: n }),
            },
            n < 4 ? `P${n}` : 'None',
          ),
        ),
      );
      const kids = el('ul', { class: 'tasks-list' }),
        more = el('input', {
          'aria-label': 'Add a subtask',
          placeholder: 'Add a subtask',
          autocomplete: 'off',
          enterkeyhint: 'done',
          maxlength: 500,
        });
      more.addEventListener('keydown', (e) => {
        const t = one(id);
        if (e.key === 'Enter' && !e.isComposing && t && add(more.value, t)) more.value = '';
      });
      const listField = named('List', lists),
        sectionField = named('Section', section),
        remindField = named('Reminder', remind),
        sub = el('div', { class: 'tasks-sub' }, kids, more);
      const bin = iconButton('trash', 'Delete the task', () => {
        const t = one(id);
        if (!t) return;
        open = '';
        change(
          `Deleted: ${t.title}`,
          [t, ...under(store.all(), t)].map((x) => ({ id: x.id, deleted: true })),
          'deleted a task from',
        );
        startIn(line);
      });
      const shut = iconButton('close', 'Close', () => show(''), { class: 'icon tasks-shut' });
      fill(
        side,
        el('header', {}, from, bin, shut),
        name,
        notes,
        el(
          'div',
          { class: 'tasks-two' },
          named('Date', date),
          named('Time', time),
          named('Repeat', repeat),
          remindField,
          listField,
          sectionField,
          named('Tags', tags),
        ),
        levels,
        sub,
      );
      let kidsDrawn = '';
      const put = (n, value) => {
          if (document.activeElement !== n && n.value !== value) n.value = value;
        },
        choices = (n, all, value) => {
          const k = JSON.stringify(all);
          if (n.dataset.all !== k) {
            n.dataset.all = k;
            fill(
              n,
              all.map(([v, text]) => el('option', { value: v }, text)),
            );
          }
          n.value = value;
        };
      /** The fields as the task is now, but the one being typed in. */
      function update() {
        const t = one(id),
          parent = one(t.parent),
          all = under(shown(), t).sort((a, b) => a.done - b.done || byOrder(a, b)),
          key = JSON.stringify([all, today(), [...ticked.keys()], going]);
        from.textContent = parent ? `Part of ${parent.title}` : '';
        put(name, t.title);
        put(notes, t.notes);
        put(date, t.due?.date || '');
        put(time, t.due?.time || '');
        put(tags, t.tags.join(', '));
        if (!repeat.hasAttribute('aria-invalid')) put(repeat, t.repeat ? repeatText(t.repeat) : '');
        const custom = t.remind !== null && !REMIND.some(([v]) => v === String(t.remind));
        remindField.hidden = !t.due?.time;
        choices(
          remind,
          custom ? [...REMIND, [String(t.remind), `${t.remind} minutes before`]] : REMIND,
          String(t.remind ?? ''),
        );
        const lost = t.list &&
          !listsOf(store.all()).some((l) => l.id === t.list) && [[t.list, store.get(t.list)?.name || 'A deleted list']];
        choices(lists, [['', 'Inbox'], ...listsOf(store.all()).map((l) => [l.id, l.name]), ...(lost || [])], t.list);
        listField.hidden = !!parent;
        sub.hidden = !!parent;
        const parts = store.get(t.list)?.sections || [];
        choices(
          section,
          [['', 'None'], ...parts.map((x) => [x.id, x.name])],
          parts.some((x) => x.id === t.section) ? t.section : '',
        );
        sectionField.hidden = !!parent || !parts.length;
        for (const [i, b] of [...levels.children].entries())
          b.setAttribute('aria-pressed', String(t.priority === i + 1));
        if (key !== kidsDrawn) {
          kidsDrawn = key;
          refill(
            kids,
            all.map((k) => row(k, true, true)),
          );
        }
      }
      return { id, update };
    }

    // ---------- the bar, and all of it ----------
    const count = el('b', {}, '–'),
      unit = el('span', {}, 'open'),
      said = el('small', { role: 'status' });
    const back = iconButton('undo', 'Undo', () => undo(), { disabled: true }),
      away = iconButton('open', 'Open the to-do app', () => {
        const { url } = store.state();
        if (url) window.open(open ? `${url}/#task/${open}` : url, '_blank', 'noopener');
      });
    const eye = iconButton(
      'eye',
      'Show done',
      () => {
        showDone = !showDone;
        setIcon(eye, 'eye', showDone ? 'Hide done' : 'Show done');
        eye.classList.toggle('held', showDone);
        eye.setAttribute('aria-pressed', String(showDone));
        draw();
      },
      { 'aria-pressed': 'false' },
    );
    const bad = el('p', { class: 'card-said bad', role: 'status', hidden: true }),
      body = el('div', { class: 'tasks-body' }, nav, main, side);
    const root = el(
      'div',
      { class: 'card-root' },
      body,
      bad,
      el('div', { class: 'card-bar' }, el('p', { class: 'card-figure' }, count, ' ', unit, ' ', said), away, eye, back),
    );
    root.addEventListener('pointerdown', press, true);
    side.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && !e.isComposing) {
        e.stopPropagation();
        show('');
      }
    });

    const draw = () => stay(drawNow);
    function drawNow() {
      const s = store.state(),
        all = store.all(),
        tasks = shown(),
        v = now(),
        day = today(),
        lists = listsOf(all),
        problem = s.trouble || s.lost,
        waits = store.waiting();
      if (open && !one(open)) open = '';
      bad.textContent = problem && s.trouble && waits ? `${s.trouble} Your changes wait here.` : problem;
      bad.hidden = !problem;
      away.hidden = !s.url;
      eye.hidden = v === 'upcoming'; // what's planned and done is nowhere there
      const key = JSON.stringify([all, v, day, showDone, open, s.ready, !!problem, [...ticked.keys()], going]);
      if (key === drawn) return;
      drawn = key;
      const choice = (id, name, ic) =>
        el(
          'button',
          {
            type: 'button',
            'data-key': id,
            'aria-pressed': String(v === id),
            onclick: () => {
              if (now() === id) return;
              open = '';
              set(p.id, id);
              letGo();
              tell('');
              scroll.scrollTop = 0;
              draw();
              hint();
            },
          },
          icon(ic),
          el('span', {}, name),
          el('small', {}, countOf(all, id, day) || ''),
        );
      const across = nav.scrollLeft;
      refill(
        nav,
        choice('today', 'Today', 'sun'),
        choice('upcoming', 'Upcoming', 'clock'),
        choice('inbox', 'Inbox', 'folder'),
        lists.map((l) => choice(`list:${l.id}`, l.name, 'checklist')),
      );
      nav.scrollLeft = across;
      if (at !== v && nav.clientWidth) {
        at = v;
        const b = nav.querySelector('[aria-pressed="true"]');
        nav.scrollLeft = b.offsetLeft - nav.offsetLeft - (nav.clientWidth - b.offsetWidth) / 2;
      }
      const groups = groupsOf(tasks, v, day, { done: showDone, tz: s.tz }),
        down = scroll.scrollTop;
      fill(
        title,
        v === 'today' ? 'Today' : v === 'upcoming' ? 'Upcoming' : v === 'inbox' ? 'Inbox' : store.get(listIn(v)).name,
        v === 'today' ? el('small', {}, longDate(day)) : null,
      );
      refill(
        list,
        groups.flatMap((g) => [
          g.name ? el('li', { class: 'tasks-group' }, g.name) : null,
          ...g.tasks.map((t) => row(t)),
        ]),
      );
      scroll.scrollTop = down;
      none.hidden = !!groups.length;
      none.textContent = !s.ready
        ? problem
          ? ''
          : 'Getting your tasks…'
        : v === 'today'
          ? 'Nothing due today.'
          : v === 'upcoming'
            ? 'Nothing planned.'
            : 'Nothing here yet.';
      none.setAttribute('aria-busy', String(!s.ready && !problem));
      count.textContent = s.ready ? countOf(all, v, day).toLocaleString('en-US') : '–';
      line.disabled = !s.ready;
      body.classList.toggle('tasks-open', !!open);
      side.hidden = !open;
      if (!open) form = null;
      else {
        if (form?.id !== open) {
          form = makeForm(open);
          side.scrollTop = 0;
        }
        form.update();
      }
    }
    views.set(p.id, {
      draw,
      forget: (n) => {
        steps = steps.filter((x) => x.n !== n);
        tell('');
      },
    });
    draw();
    if (!store.state().ready) look();
    else plan();
    return root;
  }
  /** Take a step back, or do it again, while those tasks are still as it left them. */
  async function rewrite(id, step) {
    if (!store.state().ready) await look();
    if (
      !step.now.every(({ id: task, is }) => {
        const t = store.get(task);
        return t
          ? Object.entries(is).every(([k, v]) => JSON.stringify(t[k] ?? null) === JSON.stringify(v))
          : is.deleted === true;
      })
    )
      return { changed: true };
    store.put(step.was.map(({ id: task, is }) => ({ id: task, ...is })));
    views.get(id)?.forget(step.n);
    clearTimeout(soon);
    soon = setTimeout(look, 400);
    return { now: { ...step, was: step.now, now: step.was } };
  }
  return { view, keep, rewrite };
}
