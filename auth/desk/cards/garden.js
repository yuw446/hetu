// Garden cards: the thought garden as a tree, to read, plant in and change; and one of its thoughts as a card. The thoughts stay in the garden: a
// card is one more device of it (tasks-store.js), by way of Hetu's graph (src/cards/tasks.js). A board keeps only which subject a Garden card shows
// (garden-rules.js), and which thought a card is. An item's card lists the thoughts about that item (items.js), which are filled in here.
import { cleanThought } from './clean-thought.js';
import {
  LOOSE,
  SAYS,
  aboutItem,
  countOf,
  edited,
  found,
  gardenOf,
  moved,
  pathOf,
  placesFor,
  plant,
  rowsOf,
  same,
  subjectOf,
  textOf,
  viewOf,
  without,
} from './garden-rules.js';
import { render } from '../notes/markdown.js';
import { backOf } from './tasks-rules.js';
import { makeStore } from './tasks-store.js';
import { needsCheck, sayerOf, summaryOf } from './thought-tree.js';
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
const s = (n) => (n === 1 ? '' : 's'),
  day = (at) => new Date(at).toLocaleDateString([], { month: 'short', day: 'numeric', year: 'numeric' });

/** h: the desk's helpers. email: whose garden it is. pane(id): that pane, if it's on the open board. panes(): all of them. set(id, change): change that card.
 *  name(id, text): call it that. pin(thought, by): put it on the board as a card. goTo(thought): show it on the board, from an item's card. pickItem(): their choice of an item, or null; null when there are none. */
export function makeGarden(h, { email, pane, panes, set, name, pin, goTo, pickItem, wrote, unwrote }) {
  const { el, fill, icon, iconButton, stay } = h,
    views = new Map(),
    lists = new Map(),
    key = `hetu-desk:garden:${email}`; // views: pane id → its card; lists: an item card's id → what draws its thoughts
  let timer = 0,
    soon = 0,
    tree = null;
  const store = makeStore({
    tidy: cleanThought,
    app: 'the garden',
    async ask(docs, since) {
      try {
        const r = await fetch(docs ? '/desk/api/garden' : `/desk/api/garden?since=${since}`, {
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
      tree = null;
      for (const v of [...views.values(), ...lists.values()]) v.draw();
    },
  });
  const all = () => (tree ??= gardenOf(store.all())),
    me = () => store.state().name || 'Fran';
  const wanted = () => panes().some((p) => ['thoughts', 'thought', 'item'].includes(p.app));
  const look = () => store.sync().finally(plan);
  function plan() {
    clearTimeout(timer);
    if (wanted() && !document.hidden) timer = setTimeout(look, EVERY);
  }
  /** What was changed goes out a moment later, so that a few quick changes make one request. */
  const send = () => {
    clearTimeout(soon);
    soon = setTimeout(look, 400);
  };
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
    for (const m of [views, lists]) for (const id of m.keys()) if (!ids.has(id)) m.delete(id);
    if (!wanted()) clearTimeout(timer);
  }

  /** What both cards do with a change: make it, say it, and take it back. */
  function changer(p, said) {
    let steps = [];
    const back = iconButton('undo', 'Undo', undo, { disabled: true }),
      tell = (text) => {
        said.textContent = text;
        back.disabled = !steps.length;
      };
    function change(words, changes, says = 'changed a thought in') {
      const done = store.put(changes),
        n = crypto.randomUUID(),
        was = done.map((d) => backOf(d.before, d.after));
      steps.push({ n, was });
      steps = steps.slice(-STEPS);
      wrote(
        p.id,
        'garden',
        was.map(({ id, was: x }) => ({ id, is: nulls(x) })),
        done.map(({ before, after }, i) => ({
          id: after.id,
          is: before
            ? nulls(Object.fromEntries(Object.keys(was[i].was).map((k) => [k, after[k]])))
            : nulls({ deleted: null, ...after }, 'updated'),
        })),
        says,
        { whole: true, about: { n } },
      );
      tell(words);
      send();
    }
    function undo() {
      const step = steps.pop();
      if (step) {
        store.put(step.was.map(({ id, was }) => ({ id, deleted: null, ...was })));
        unwrote(step.n);
        send();
      }
      tell(step ? 'Undone' : '');
    }
    return {
      change,
      tell,
      back,
      forget: (n) => {
        steps = steps.filter((x) => x.n !== n);
        tell('');
      },
    };
  }
  const tick = (t, change) =>
    change(
      t.checked ? 'Not checked' : 'Checked',
      [{ id: t.id, checked: t.checked ? 0 : Date.now() }],
      t.checked ? 'unticked a thought in' : 'checked a thought in',
    );
  const says = (t) => {
    const [ic, text] = SAYS[sayerOf(t)];
    return el('span', { class: 'garden-says', role: 'img', 'aria-label': text, title: text }, icon(ic));
  };
  const checkOf = (t, change, more = {}) =>
    needsCheck(t)
      ? el(
          'button',
          {
            type: 'button',
            class: 'garden-check',
            'data-key': `check ${t.id}`,
            'aria-pressed': String(!!t.checked),
            'aria-label': `Checked: ${t.title}`,
            title: t.checked ? `Checked ${day(t.checked)}` : 'Not checked yet',
            ...more,
            onclick: () => {
              const x = store.get(t.id);
              if (x) tick(x, change);
            },
          },
          el('span', { class: 'card-tick' }),
        )
      : el('span', { class: 'garden-check' });
  const items = (t) =>
    (t.about || []).map((a) =>
      el('span', { class: 'garden-item' }, icon('cube'), el('span', {}, a.name || `Item ${a.item}`)),
    );
  const troubleOf = () => {
    const st = store.state(),
      problem = st.trouble || st.lost;
    return problem && st.trouble && store.waiting() ? `${st.trouble} Your changes wait here.` : problem;
  };
  /** Fill a place again and leave the focus where it was. */
  function refill(place, ...kids) {
    const at = place.contains(document.activeElement) && document.activeElement.dataset.key;
    fill(place, ...kids);
    if (at) [...place.querySelectorAll('[data-key]')].find((n) => n.dataset.key === at)?.focus({ preventScroll: true });
  }

  // ---------- the tree ----------
  function treeView(p) {
    let open = '',
      drawn = '',
      at = ''; // at: the subject its button was last brought into sight for
    const said = el('small', { role: 'status' }),
      { change, tell, back, forget } = changer(p, said),
      one = (id) => (id ? store.get(id) : null);
    const now = () => viewOf((pane(p.id) || p).shows || '', all());

    const nav = el('nav', { class: 'card-pick tasks-views', 'aria-label': 'Subjects' });
    const line = el('input', {
      class: 'tasks-add',
      'aria-label': 'Find or plant a thought',
      placeholder: 'Find or plant a thought',
      autocomplete: 'off',
      enterkeyhint: 'done',
      maxlength: 300,
      oninput: () => {
        draw();
        scroll.scrollTop = 0;
      },
    });
    line.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && line.value && !e.isComposing) {
        e.stopPropagation();
        line.value = '';
        draw();
      }
      if (e.key !== 'Enter' || e.isComposing || !line.value.trim()) return;
      e.preventDefault(); // or the button that gets the focus is pressed too
      const hits = found(store.all(), line.value);
      if (hits.length) show(hits[0].id);
      else add(line.value);
    });
    const title = el('h2'),
      list = el('ul', { class: 'tasks-list garden-list' }),
      none = el('p', { class: 'card-empty' });
    const scroll = el('div', { class: 'card-look text tasks-look' }, title, list, none),
      main = el('section', { class: 'tasks-main' }, line, scroll);

    /** Plant one, under a certain thought or in the subject that shows. */
    function add(text, under = null) {
      const v = now(),
        t = plant(text, { thoughts: store.all(), home: under ?? (v === LOOSE ? '' : v), name: me() });
      if (!t) return;
      change('Planted', [t], 'planted a thought in');
      line.value = '';
      if (under === null) {
        const to = subjectOf(all(), t.id);
        if (to !== v) set(p.id, { shows: to });
        show(t.id, '.garden-text');
      }
    }
    function row({ id, depth = 0, group = false }, where = '') {
      const t = one(id),
        text = group ? '' : where || summaryOf(t, 200);
      const what = el(
        'button',
        {
          type: 'button',
          class: 'tasks-what garden-what',
          'data-key': `open ${id}`,
          'aria-expanded': String(open === id),
          onclick: () => show(open === id ? '' : id),
        },
        el('span', {}, t.title || 'Untitled'),
        text ? el('small', {}, text) : null,
      );
      return group
        ? el('li', { class: 'tasks-group garden-group' }, what)
        : el(
            'li',
            { class: 'garden-row', style: depth ? { '--deep': Math.min(depth, 4) } : null },
            what,
            el('span', { class: 'garden-about' }, items(t)),
            says(t),
            checkOf(t, change),
          );
    }

    // ---------- the open thought ----------
    const side = el('aside', { class: 'tasks-side garden-side', 'aria-label': 'Thought', hidden: true });
    let form = null; // the fields of the thought it was made for, kept while it's open so that a sync takes no letter away
    function show(id, focus = '.tasks-shut') {
      const was = open;
      open = id;
      draw();
      if (id) side.querySelector(focus).focus({ preventScroll: true });
      else
        [...list.querySelectorAll('[data-key]')]
          .find((n) => n.dataset.key === `open ${was}`)
          ?.focus({ preventScroll: true });
    }
    function makeForm(id) {
      const save = (more, words = 'Saved') => {
        if (one(id)) change(words, [{ ...more, id }]);
      };
      const write = (more) => {
        const c = one(id) && edited(one(id), more, { name: me() });
        if (c) change('Saved', [c]);
      };
      const named = (label, n) => el('label', { class: 'card-field' }, el('span', {}, label), n);
      const path = el('p', { class: 'tasks-from' }),
        called = el('input', {
          class: 'tasks-name',
          'aria-label': 'Thought',
          maxlength: 300,
          onchange: () => (called.value.trim() ? write({ title: called.value }) : update()),
        });
      const text = el('textarea', {
        class: 'garden-text',
        'aria-label': 'What you know',
        placeholder: 'What you know about it',
        onchange: () => write({ text: text.value }),
      });
      const who = el(
        'div',
        { class: 'tasks-levels garden-who', role: 'group', 'aria-label': 'Whose words' },
        Object.entries(SAYS).map(([by, [ic, words]]) =>
          el(
            'button',
            {
              type: 'button',
              'data-by': by,
              onclick: () => {
                if (sayerOf(one(id)) !== by) save({ by, checked: 0 });
              },
            },
            icon(ic),
            { me: 'Your view', source: 'A source', claude: 'Claude' }[by] || words,
          ),
        ),
      );
      const checked = el(
        'label',
        { class: 'garden-checked' },
        el('input', {
          type: 'checkbox',
          onchange: () => {
            const t = one(id);
            if (t) tick(t, change);
          },
        }),
        el('span'),
      );
      const homes = el('select', {
        'aria-label': 'Sits under',
        onchange: () => {
          const to = homes.value;
          if (!one(id)) return;
          change('Moved', [moved(store.all(), id, to)], 'moved a thought in');
          const v = subjectOf(all(), id);
          if (v !== now()) set(p.id, { shows: v });
          draw();
        },
      });
      const about = el('ul', { class: 'card-list garden-items' }),
        more = pickItem
          ? el(
              'button',
              {
                type: 'button',
                'aria-haspopup': 'dialog',
                onclick: async () => {
                  const got = await pickItem(),
                    t = one(id);
                  if (got && t && !(t.about || []).some((a) => a.item === got.id))
                    save({ about: [...(t.about || []), { item: got.id, name: got.name }] }, 'Item added');
                },
              },
              icon('plus'),
              'Item',
            )
          : null;
      const from = el('div', { class: 'garden-from' }),
        linked = el('div', { class: 'garden-from' });
      const under = el('input', {
        'aria-label': 'Plant a thought under this one',
        placeholder: 'Plant a thought under this one',
        autocomplete: 'off',
        enterkeyhint: 'done',
        maxlength: 300,
      });
      under.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' && !e.isComposing && under.value.trim() && one(id)) {
          add(under.value, id);
          under.value = '';
          const v = subjectOf(all(), id);
          if (v !== now()) {
            set(p.id, { shows: v });
            draw();
          }
        }
      });
      const bin = iconButton('trash', 'Delete the thought', () => {
        const t = one(id);
        if (!t) return;
        open = '';
        change(`Deleted: ${t.title}`, without(store.all(), id), 'deleted a thought from');
        startIn(line);
      });
      const card = iconButton('pin', 'Put it on the board as a card', () => {
          if (one(id)) pin(one(id), p.id);
        }),
        shut = iconButton('close', 'Close', () => show(''), { class: 'icon tasks-shut' });
      fill(
        side,
        el('header', {}, path, bin, card, shut),
        called,
        text,
        who,
        checked,
        named('Sits under', homes),
        el('div', { class: 'garden-things' }, about, more),
        from,
        linked,
        under,
      );
      const put = (n, value) => {
        if (document.activeElement !== n && n.value !== value) n.value = value;
      };
      let places = '',
        things = '',
        links = '';
      /** The fields as the thought is now, but the one being typed in. */
      function update() {
        const t = one(id),
          where = pathOf(all(), id),
          by = sayerOf(t);
        path.textContent = where;
        path.title = where;
        put(called, t.title);
        put(text, textOf(t).text);
        for (const b of who.children) b.setAttribute('aria-pressed', String(b.dataset.by === by));
        checked.hidden = !needsCheck(t);
        checked.firstChild.checked = !!t.checked;
        checked.lastChild.textContent = t.checked ? `Checked ${day(t.checked)}` : 'I checked this';
        const to = [['', 'Nowhere yet', 0], ...placesFor(all(), id)],
          k = JSON.stringify(to);
        if (k !== places) {
          places = k;
          fill(
            homes,
            to.map(([v, n, depth]) => el('option', { value: v }, `${'\u2003'.repeat(depth)}${n}`)),
          );
        }
        homes.value = all().tree.homeOf(id);
        const a = JSON.stringify(t.about || []);
        if (a !== things) {
          things = a;
          fill(
            about,
            (t.about || []).map((x) =>
              el(
                'li',
                {},
                icon('cube'),
                el('span', {}, x.name || `Item ${x.item}`),
                iconButton('close', `Not about ${x.name || `item ${x.item}`}`, () => {
                  const o = one(id);
                  if (o) save({ about: o.about.filter((y) => y.item !== x.item) }, 'Item taken off');
                }),
              ),
            ),
          );
        }
        const l = JSON.stringify([t.sources, t.question, (t.links || []).map((x) => one(x)?.title), t.named]);
        if (l === links) return;
        links = l;
        const kin = (t.links || []).map(one).filter(Boolean);
        fill(
          from,
          (t.sources || [])
            .filter((x) => x.title || x.url)
            .map((x) =>
              el(
                'p',
                {},
                'From ',
                x.url ? el('a', { href: x.url, target: '_blank', rel: 'noopener' }, x.title || x.url) : x.title,
              ),
            ),
          t.question ? el('p', {}, `Still open: ${t.question}`) : null,
        );
        from.hidden = !from.children.length;
        fill(
          linked,
          kin.map((o) =>
            el(
              'button',
              {
                type: 'button',
                class: 'plain',
                onclick: () => {
                  const v = subjectOf(all(), o.id);
                  if (v !== now()) set(p.id, { shows: v });
                  show(o.id);
                },
              },
              `${(t.named || []).find((n) => n.to === o.id)?.name || 'Linked to'}: ${o.title}`,
            ),
          ),
        );
        linked.hidden = !kin.length;
      }
      return { id, update };
    }

    // ---------- the bar, and all of it ----------
    const count = el('b', {}, '–'),
      unit = el('span', {}, 'thoughts');
    const away = iconButton('open', 'Open the garden', () => {
      const { url } = store.state();
      if (url) window.open(open ? `${url}/#/t/${open}` : url, '_blank', 'noopener');
    });
    const bad = el('p', { class: 'card-said bad', role: 'status', hidden: true }),
      body = el('div', { class: 'tasks-body garden-body' }, nav, main, side);
    const root = el(
      'div',
      { class: 'card-root' },
      body,
      bad,
      el('div', { class: 'card-bar' }, el('p', { class: 'card-figure' }, count, ' ', unit, ' ', said), away, back),
    );
    side.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && !e.isComposing) {
        e.stopPropagation();
        show('');
      }
    });

    const draw = () => stay(drawNow);
    function drawNow() {
      const st = store.state(),
        g = all(),
        v = now(),
        problem = troubleOf(),
        typed = line.value.trim();
      if (open && !one(open)) open = '';
      bad.textContent = problem;
      bad.hidden = !problem;
      away.hidden = !st.url;
      const k = JSON.stringify([store.all(), v, open, st.ready, !!problem, typed]);
      if (k === drawn) return;
      drawn = k;
      const choice = (id, text, ic) =>
        el(
          'button',
          {
            type: 'button',
            'data-key': id,
            'aria-pressed': String(v === id && !typed),
            onclick: () => {
              if (now() === id && !line.value) return;
              open = '';
              line.value = '';
              set(p.id, { shows: id });
              tell('');
              draw();
              scroll.scrollTop = 0;
            },
          },
          icon(ic),
          el('span', {}, text),
          el('small', {}, countOf(g, id).thoughts || ''),
        );
      const across = nav.scrollLeft;
      refill(
        nav,
        g.subjects.map((id) => choice(id, one(id).title, 'sprout')),
        g.loose.length ? choice(LOOSE, 'No place yet', 'folder') : null,
      );
      nav.scrollLeft = across;
      if (at !== v && nav.clientWidth) {
        at = v;
        const b = nav.querySelector(`[data-key="${v}"]`);
        if (b) nav.scrollLeft = b.offsetLeft - nav.offsetLeft - (nav.clientWidth - b.offsetWidth) / 2;
      }
      const top = !typed && v !== LOOSE ? one(v) : null,
        down = scroll.scrollTop,
        hits = typed ? found(store.all(), typed) : [],
        rows = typed ? hits : rowsOf(g, v);
      refill(
        title,
        typed
          ? 'Found'
          : top
            ? el(
                'button',
                {
                  type: 'button',
                  class: 'garden-top',
                  'data-key': `open ${v}`,
                  'aria-expanded': String(open === v),
                  onclick: () => show(open === v ? '' : v),
                },
                el('span', {}, top.title),
                summaryOf(top, 240) ? el('small', {}, summaryOf(top, 240)) : null,
              )
            : 'No place yet',
      );
      title.hidden = !st.ready && !store.all().length;
      refill(
        list,
        typed && !hits.some((t) => same(t.title, typed))
          ? el(
              'li',
              {},
              el(
                'button',
                {
                  type: 'button',
                  class: 'tasks-what garden-plant',
                  'data-key': 'plant',
                  disabled: !st.ready || null,
                  onclick: () => add(line.value),
                },
                icon('sprout'),
                el(
                  'span',
                  {},
                  `Plant “${typed}”`,
                  el('small', {}, v === LOOSE ? 'with no place yet' : `in ${one(v).title}`),
                ),
              ),
            )
          : null,
        rows.map((r) => row(r, typed ? pathOf(g, r.id) : '')),
      );
      scroll.scrollTop = down;
      none.hidden = !!rows.length || !!typed;
      none.textContent = !st.ready
        ? problem
          ? ''
          : 'Getting your thoughts…'
        : 'Nothing here yet. Type a thought above to plant it.';
      none.setAttribute('aria-busy', String(!st.ready && !problem));
      const n = countOf(g, v);
      count.textContent = st.ready ? n.thoughts.toLocaleString('en-US') : '–';
      unit.textContent = `thought${s(n.thoughts)}${n.unchecked ? ` · ${n.unchecked} not checked` : ''}`;
      line.disabled = !st.ready;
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
    return {
      root,
      draw,
      forget,
      show: (id) => {
        const v = subjectOf(all(), id);
        line.value = '';
        if (v !== now()) set(p.id, { shows: v });
        show(id);
      },
    };
  }

  // ---------- one thought ----------
  function oneView(p) {
    const said = el('small', { role: 'status' }),
      { change, back, forget } = changer(p, said),
      words = el('div', { class: 'notes-view garden-words' }),
      about = el('div', { class: 'garden-about' });
    const inside = el('div', { class: 'card-look text garden-one' }, words, about),
      none = el('div', { class: 'card-off', hidden: true }, el('p')),
      bad = el('p', { class: 'card-said bad', role: 'status', hidden: true });
    const from = el('p', { class: 'card-figure' }),
      check = el('span', { class: 'garden-tick' }),
      edit = iconButton('pencil', 'Change it', () => goTo(p.thought, { edit: true }));
    const root = el(
      'div',
      { class: 'card-root' },
      inside,
      none,
      bad,
      el('div', { class: 'card-bar' }, from, edit, back, check),
    );
    let drawn = '';
    function draw() {
      const t = store.get(p.thought),
        st = store.state(),
        problem = troubleOf(),
        k = JSON.stringify([t, st.ready, problem]);
      if (k === drawn) return;
      drawn = k;
      inside.hidden = from.hidden = check.hidden = edit.hidden = !t;
      none.hidden = !!t;
      bad.textContent = t ? problem : '';
      bad.hidden = !bad.textContent;
      if (!t) {
        none.firstChild.textContent =
          problem ||
          (st.ready
            ? 'This thought isn’t in the garden any more. You can close the card.'
            : 'Getting it from the garden…');
        return;
      }
      if (t.title !== (pane(p.id) || p).title) name(p.id, t.title);
      const { text } = textOf(t),
        source = (t.sources || []).find((x) => x.title)?.title;
      fill(
        words,
        text
          ? render(text, { onWiki: (x) => el('span', { class: 'wiki' }, x) })
          : el('p', { class: 'card-empty' }, 'Only a title so far.'),
      );
      fill(about, items(t));
      fill(
        from,
        el('span', {}, says(t)),
        ' ',
        el('span', {}, sayerOf(t) === 'source' && source ? `From ${source}` : SAYS[sayerOf(t)][1]),
        ' ',
        said,
      );
      refill(check, needsCheck(t) ? checkOf(t, change) : null);
    }
    return { root, draw, forget };
  }

  function view(p) {
    const v = p.app === 'thought' ? oneView(p) : treeView(p);
    views.set(p.id, v);
    v.draw();
    if (!store.state().ready) look();
    else plan();
    return v.root;
  }
  /** Fill a place on an item's card with the thoughts about it. */
  function about(id, item, place) {
    let drawn = null;
    const draw = () => {
      const mine = item ? aboutItem(store.all(), item) : [],
        k = JSON.stringify(mine.map((t) => [t.id, t.title, t.checked, t.by]));
      if (k === drawn) return;
      drawn = k;
      place.hidden = !mine.length;
      refill(
        place,
        el('h3', {}, 'What you know about it'),
        el(
          'div',
          { class: 'card-pick' },
          mine.map((t) =>
            el(
              'button',
              {
                type: 'button',
                'data-key': t.id,
                title: `${t.title} (${SAYS[sayerOf(t)][1].toLowerCase()})`,
                onclick: () => goTo(t.id, { from: id }),
              },
              icon(SAYS[sayerOf(t)][0]),
              el('span', {}, t.title),
            ),
          ),
        ),
      );
    };
    lists.set(id, { draw });
    draw();
    if (!store.state().ready) look();
    else plan();
  }
  /** Take a step back, or do it again, while those thoughts are still as it left them. */
  async function rewrite(id, step) {
    if (!store.state().ready) await look();
    if (
      !step.now.every(({ id: x, is }) => {
        const t = store.get(x);
        return t
          ? Object.entries(is).every(([k, v]) => JSON.stringify(t[k] ?? null) === JSON.stringify(v))
          : is.deleted === true;
      })
    )
      return { changed: true };
    store.put(step.was.map(({ id: x, is }) => ({ id: x, ...is })));
    views.get(id)?.forget(step.n);
    send();
    return { now: { ...step, was: step.now, now: step.was } };
  }
  return {
    view,
    keep,
    rewrite,
    about,
    show: (id, thought) => views.get(id)?.show?.(thought),
    get: (id) => store.get(id),
  };
}
