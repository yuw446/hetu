// The versions of a custom card: a window like the board's (history.js), with what the card saved before on the left, under the version of its code that saved it,
// and on the right the card itself, opened with that data to look at. From there one goes back to the data, alone or with its code, or deletes it. The server
// keeps them (src/custom/card-saves.js) and does the going back (goBack in src/custom/made-saves.js).
import { seenIn } from '../cards/shape-rules.js';
import { preview } from './card-look.js';
import { ofAnotherKind, few } from './fits.js';
import { fadeAway } from '../shared/fading.js';
import { showWindow } from '../shared/typing.js';
import { makeCardReaders } from './card-readers.js';

const clock = (ms) => new Date(ms).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
/** When it was, as short as it can be: the time alone today. */
export const when = (ms, now = Date.now()) => {
  const d = new Date(ms),
    t = new Date(now),
    y = new Date(t.getFullYear(), t.getMonth(), t.getDate() - 1);
  if (d.toDateString() === t.toDateString()) return clock(ms);
  if (d.toDateString() === y.toDateString()) return `Yesterday, ${clock(ms)}`;
  return `${d.toLocaleDateString([], { month: 'short', day: 'numeric', ...(d.getFullYear() === t.getFullYear() ? {} : { year: 'numeric' }) })}, ${clock(ms)}`;
};
/** How each came to be kept. Never that someone chose it: a card can save by itself right after a press. */
const HOW = {
  you: ['pencil', 'After you used it'],
  itself: ['reload', 'By itself'],
  before: ['code', 'Before new code'],
  back: ['undo', 'Before you went back'],
  now: ['check', 'What it has now'],
};

/** The list as it's drawn: [{ code, saves }], newest first, a group for each stretch of saves by one version of the code. What the card has now comes first, also when it isn't kept as an older one. */
export function grouped({ saves, version, at, empty }) {
  const all = empty || saves.some((s) => s.now) ? saves : [{ n: 0, at, by: 'now', code: version, now: true }, ...saves],
    out = [];
  for (const s of all) {
    if (out.at(-1)?.code === s.code) out.at(-1).saves.push(s);
    else out.push({ code: s.code, saves: [s] });
  }
  return out;
}

/** card: { name, board, badge(), rows }, rows being whether a Records card is plugged into it. call(path, method): the server's answer about this card's older saves.
 *  readers: { ask(body), openMenu }, for who may read them (card-readers.js). look(): what the preview needs, or null while the card itself isn't running. use(save, code): go back to it, with that version of the code unless it's 0; answers what went wrong, or ''.
 *  forget(save): delete it; answers { older } or { error }. */
export function openCardVersions({ el, fill, icon, iconButton, card, restore, call, readers, look, use, forget }) {
  let all = null,
    chosen = null,
    asked = 0,
    shown = null,
    withOld = false; // whether the card is drawn by the code that saved the data, where that's another
  const list = el('div', { class: 'v-list' }, el('p', { class: 'v-quiet' }, 'Loading…')),
    panel = el('section', { class: 'v-panel', 'aria-label': 'The chosen data', tabindex: '-1' });
  const about =
    'Hetu keeps some of what this card saved: what it had after you used it, before its code changed, and now and then what it saved by itself. An agent reads these only with your yes.';
  const agents = makeCardReaders({ el, fill, icon, ...readers, dialog: () => dialog }),
    dialog = el(
      'dialog',
      { class: 'connect versions of-card', 'aria-labelledby': 'card-versions-title' },
      el(
        'div',
        { class: 'v-root' },
        el(
          'header',
          { class: 'v-top' },
          card.badge(),
          el('h2', { id: 'card-versions-title' }, card.name),
          el('span', { class: 'v-board' }, 'Content version history'),
          el(
            'span',
            { class: 'card-info' },
            iconButton('info', 'About versions', () => {}, {
              'aria-expanded': 'false',
              'aria-describedby': 'cv-about',
            }),
            el('span', { class: 'card-tip', id: 'cv-about', role: 'tooltip' }, about),
          ),
          iconButton('close', 'Close', () => dialog.close()),
        ),
        el('div', { class: 'v-body' }, el('div', { class: 'v-side-list' }, list, agents.root), panel),
      ),
    );
  const small = () => window.matchMedia('(max-width: 720px)').matches,
    plain = (name) => el('span', { class: 'badge' }, icon(name)),
    codeOf = (n) => all.codes.find((c) => c.n === n),
    isNow = (n) => n === all.version || !!codeOf(n)?.same,
    key = (s) => String(s.n);
  const note = (text, bad = false) =>
    text ? el('p', { class: `v-told${bad ? ' bad' : ''}`, role: 'status' }, text) : null;

  const item = (s) =>
    el(
      'button',
      {
        type: 'button',
        class: 'v-item',
        'data-n': key(s),
        'aria-current': s === chosen ? 'true' : null,
        onclick: () => choose(s, true),
      },
      plain(HOW[s.by][0]),
      el('span', { class: 'v-what' }, el('span', { class: 'v-name' }, when(s.at)), el('small', {}, HOW[s.by][1])),
      s.now ? el('span', { class: 'v-when' }, 'Now') : null,
    );
  function drawList() {
    const groups = grouped(all);
    fill(
      list,
      all.empty && groups.length ? el('p', { class: 'v-quiet' }, 'The card is empty now.') : null,
      groups.map((g) => {
        const c = codeOf(g.code);
        return el(
          'section',
          { class: 'v-day' },
          el(
            'h3',
            {},
            g.code ? `Code, version ${g.code}` : 'Older code',
            c ? el('small', {}, ` from ${when(c.at)}`) : null,
          ),
          g.saves.map(item),
        );
      }),
      groups.some((g) => g.saves.some((s) => s.n))
        ? null
        : el('p', { class: 'v-quiet' }, 'Nothing older is kept yet. It begins with the next change in the card.'),
    );
    return groups.flatMap((g) => g.saves);
  }
  async function load() {
    const r = await call('');
    if (!r.ok) {
      fill(list, el('p', { class: 'v-quiet bad' }, r.error || 'That didn’t work. Try again in a moment.'));
      return false;
    }
    all = r;
    agents.load(Math.max(0, ...r.saves.filter((s) => s.n).map((s) => s.at)));
    return true;
  }
  const clear = () => {
    shown?.stop();
    shown = null;
  };
  function draw(s, body, foot = null, more = null) {
    clear();
    fill(
      panel,
      el(
        'header',
        { class: 'v-head' },
        iconButton(
          'back',
          'All versions',
          () => {
            dialog.classList.remove('v-open');
            list.querySelector('[aria-current]')?.focus();
          },
          { class: 'icon v-back' },
        ),
        el(
          'div',
          {},
          el('h3', {}, `Data from ${when(s.at).replace(/^Y/, 'y')}`),
          el(
            'small',
            {},
            !s.code
              ? 'Saved by older code'
              : isNow(s.code)
                ? `Saved by version ${s.code} of the code, ${s.code === all.version ? 'the one' : 'the same as'} it has now`
                : `Saved by version ${s.code} of the code. It has version ${all.version} now`,
          ),
        ),
        more,
      ),
      el('div', { class: 'v-changes' }, [body].flat(Infinity)),
      foot ? el('footer', { class: 'v-foot' }, foot) : null,
    );
  }
  async function choose(s, open = false, told = '') {
    const turn = ++asked;
    chosen = s;
    for (const b of list.querySelectorAll('.v-item')) {
      if (b.dataset.n === key(s)) b.setAttribute('aria-current', 'true');
      else b.removeAttribute('aria-current');
    }
    if (open) {
      dialog.classList.add('v-open');
      if (small()) panel.focus({ preventScroll: true });
    }
    if (!s.n)
      return draw(
        s,
        [note(told), el('p', { class: 'v-quiet' }, 'This is what the card on the board shows.')],
        el('span', { class: 'v-quiet' }, 'The card has this now'),
      );
    const r = await call(`/${s.n}`);
    if (turn !== asked || !dialog.isConnected) return;
    if (!r.ok) return draw(s, el('p', { class: 'v-quiet bad' }, r.error || 'That didn’t work. Try again in a moment.'));
    s.kind = r.kind;
    s.withCode = r.with_code; // what using its code too would do to other cards and cords
    s.fit = r.fit; // what of it may not fit the code of now (fitOf in src/custom/made-saves.js)
    show(s, seenIn(r.state), told);
  }
  /** What of the chosen data may not fit the code the card has now: loud for another kind, and one quiet line for names that only one of the two has. */
  function fits({ fit }) {
    if (!fit) return null;
    if (fit.converts)
      return el(
        'p',
        { class: 'v-quiet' },
        `This data has an older form. Version ${all.version} of the code turns it into its own when the card opens, as you see here.`,
      );
    const also = [
      fit.gone.length ? `Not in this data: ${few(fit.gone)}.` : '',
      fit.more.length ? `Only in this data: ${few(fit.more)}.` : '',
    ]
      .filter(Boolean)
      .join(' ');
    if (!fit.kinds.length && !fit.stated)
      return also ? el('p', { class: 'v-quiet' }, `${also} That’s often fine.`) : null;
    return el(
      'div',
      { class: 'v-fit', role: 'status' },
      el('b', {}, `${fit.stated ? 'Doesn’t' : 'May not'} fit version ${all.version} of the code`),
      ofAnotherKind(fit, (was, now) => `is ${was} here. This code saves ${now}.`).map((x) => el('div', {}, x)),
      fit.other ? el('div', {}, 'It was saved as another kind of data, which can mean something else.') : null,
      also ? el('p', { class: 'v-quiet' }, also) : null,
    );
  }
  function show(s, state, told = '') {
    const bad = el('p', { class: 'v-told bad', role: 'status' }),
      says = (text) => {
        bad.textContent = text;
      },
      now = look();
    const old = isNow(s.code) ? null : codeOf(s.code),
      press = (label, code, kind, sign) => {
        const b = el(
          'button',
          {
            type: 'button',
            class: kind,
            onclick: async () => {
              const no = await busy(b, () => use(s, code));
              if (no) says(no);
              else dialog.close();
            },
          },
          sign ? icon(sign) : null,
          label,
        );
        return b;
      };
    draw(
      s,
      [note(told)],
      s.now
        ? el('span', { class: 'v-quiet' }, 'The card has this now')
        : [
            old && !old.held
              ? el(
                  'button',
                  { type: 'button', class: 'v-plain', onclick: () => askCode(s, state) },
                  'Use its code too…',
                )
              : null,
            press('Use this data', 0, 'v-go', 'undo'),
          ],
      s.now ? null : iconButton('trash', 'Delete this data…', () => askForget(s, state)),
    );
    const body = panel.querySelector('.v-changes'),
      choice = !!(now?.older && old && !old.held),
      byOld = choice && withOld,
      how = byOld ? { ...now, src: now.older(old.n), white: !!old.white } : now;
    if (how) shown = preview({ el }, how, state, says, s.kind);
    const by = (label, on, is, says = null) =>
      el(
        'button',
        {
          type: 'button',
          class: 'v-tab',
          'aria-pressed': String(on),
          'aria-label': says, // read out with a pause
          onclick: () => {
            if (on) return;
            withOld = is;
            show(s, state);
            panel.querySelector('.v-tab[aria-pressed="true"]')?.focus();
          },
        },
        label,
      );
    body.append(
      ...[
        byOld ? null : fits(s),
        shown?.root,
        choice
          ? el(
              'div',
              { class: 'v-drawn', role: 'group', 'aria-label': 'The code that draws it' },
              el('span', {}, 'Drawn by code'),
              el(
                'div',
                { class: 'v-tabs' },
                by(`Version ${old.n}`, byOld, true),
                by([`Version ${all.version}`, el('b', {}, 'now')], !byOld, false, `Version ${all.version}, now`),
              ),
            )
          : null,
        el(
          'p',
          { class: 'v-quiet' },
          how
            ? `Only to look at: it runs with what’s plugged in now, and saves and sends nothing.${old && !choice ? ` It’s drawn by version ${all.version} of the code.` : ''}`
            : 'Start the card on its board to see it here with this data.',
        ),
        bad,
        card.rows && !s.now
          ? el('p', { class: 'v-quiet' }, 'Rows in the Records card plugged into it stay as they are.')
          : null,
        card.room && !s.now
          ? el(
              'p',
              { class: 'v-quiet' },
              'What it keeps in the storage you gave it stays as it is now. No older version of that is kept.',
            )
          : null,
      ].filter(Boolean),
    );
  }
  /** Do what a button says, with every button in the foot waiting. */
  async function busy(b, go) {
    const foot = [...panel.querySelectorAll('.v-foot button, .v-head > .icon:not(.v-back)')];
    for (const x of foot) x.disabled = true;
    b.setAttribute('aria-busy', 'true');
    const no = await go();
    if (no) {
      for (const x of foot) x.disabled = false;
      b.removeAttribute('aria-busy');
    }
    return no;
  }
  /** One question in the panel's place. go() answers what went wrong, or ''. */
  function ask(s, state, title, body, label, go, danger = false) {
    const bad = el('p', { class: 'v-told bad', role: 'status' }),
      cancel = el(
        'button',
        {
          type: 'button',
          class: 'v-plain',
          onclick: () => {
            show(s, state);
            panel.focus({ preventScroll: true });
          },
        },
        'Cancel',
      );
    const yes = el(
      'button',
      {
        type: 'button',
        class: `v-go${danger ? ' danger' : ''}`,
        onclick: async () => {
          bad.textContent = '';
          bad.textContent = (await busy(yes, go)) || '';
        },
      },
      label,
    );
    asked++;
    draw(s, [el('h4', { class: 'v-ask' }, title), body, bad], [cancel, yes]);
    cancel.focus();
  }
  /** The cords that stay plugged in with the older code but stop fitting it, each by its socket. */
  function strained({ code, withCode }) {
    const all = withCode?.strained || [];
    if (!all.length) return null;
    return el(
      'div',
      { class: 'v-fit' },
      el(
        'b',
        {},
        `${all.length === 1 ? 'A cord stays in but doesn’t' : `${all.length} cords stay in but don’t`} fit version ${code}`,
      ),
      all.slice(0, 4).map((x) => el('div', {}, `${x.at}: ${x.why.replace(/^(This|What)/, (w) => w.toLowerCase())}`)),
      all.length > 4 ? el('div', {}, `And ${all.length - 4} more.`) : null,
    );
  }
  function askCode(s, state) {
    const { others: n, boards } = all,
      where = boards.length
        ? `, also on ${boards
            .slice(0, 3)
            .map((x) => `“${x}”`)
            .join(', ')}${boards.length > 3 ? ` and ${boards.length - 3} more` : ''}`
        : '';
    ask(
      s,
      state,
      `Go back to version ${s.code} of its code too?`,
      [
        el(
          'p',
          {},
          n
            ? `The code changes for every copy of this card: this one and ${n === 1 ? 'one other' : `${n} others`}${where}. The others keep the data they have.`
            : 'No other card has this code.',
        ),
        s.withCode?.others
          ? el(
              'p',
              { class: 'bad' },
              `${s.withCode.others === 1 ? 'One of the others has' : `${s.withCode.others} of the others have`} newer data that doesn’t fit version ${s.code}.`,
            )
          : null,
        s.withCode?.cut.length
          ? el(
              'p',
              { class: 'bad' },
              `${s.withCode.cut.length === 1 ? 'A cord comes' : `${s.withCode.cut.length} cords come`} out, since version ${s.code} has other sockets: ${few([...new Set(s.withCode.cut)])}.`,
            )
          : null,
        strained(s),
        el(
          'p',
          { class: 'v-quiet' },
          `Version ${all.version} of the code stays kept, and so does what this card has now.`,
        ),
      ],
      'Use both',
      async () => {
        const no = await use(s, s.code);
        if (!no) dialog.close();
        return no;
      },
    );
  }
  function askForget(s, state) {
    ask(
      s,
      state,
      'Delete this data?',
      [
        el('p', {}, 'It’s gone for good, with any other here that holds the very same. What the card has now stays.'),
        el('p', { class: 'v-quiet' }, 'Nightly backups keep it a while longer.'),
      ],
      'Delete it',
      async () => {
        const r = await forget(s);
        if (r.error) return r.error;
        if (await load()) {
          const [first] = drawList();
          if (first) await choose(first, false, 'Deleted.');
          else {
            chosen = null;
            clear();
            fill(panel, el('div', { class: 'v-changes' }, note('Deleted.')));
          }
        }
        dialog.classList.remove('v-open');
        panel.focus({ preventScroll: true });
        return '';
      },
      true,
    );
  }

  // Up and down go through the list, as on the board's.
  list.addEventListener('keydown', (e) => {
    const by = { ArrowDown: 1, ArrowUp: -1 }[e.key],
      items = [...list.querySelectorAll('.v-item')],
      next = by && items[items.indexOf(document.activeElement) + by];
    if (!by) return;
    e.preventDefault();
    next?.focus();
    if (!small()) next?.click();
  });
  let pressed;
  dialog.addEventListener('pointerdown', (e) => {
    pressed = e.target;
  });
  dialog.addEventListener('click', (e) => {
    if (e.target === dialog && pressed === dialog) dialog.close();
  });
  dialog.addEventListener('keydown', (e) => e.stopPropagation());
  dialog.addEventListener('close', () => {
    asked++;
    clear();
    fadeAway(dialog);
    if (restore?.isConnected) restore.focus({ preventScroll: true });
  });
  document.body.append(dialog);
  showWindow(dialog);
  load().then((ok) => {
    if (!ok || !dialog.isConnected) return;
    const [first] = drawList();
    if (first) choose(first);
  });
  return dialog;
}
