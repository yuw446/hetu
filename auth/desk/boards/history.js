// The versions of a board: a popup with a timeline on the left, and on the right what changed in the chosen one, with the
// wording before and after. From there Fran can go back to it, or blank one that shouldn't have been kept. The server
// records them (src/boards/history.js).
import { portsOf } from '../cords/patch.js';
import { api } from '../shared/api.js';
import { EDGES } from '../cards/edge.js';
import { rewritten } from './proof.js';
import { fadeAway } from '../shared/fading.js';
import { showWindow } from '../shared/typing.js';

const call = async (path, method = 'GET', body) => {
  try {
    const r = await api(path, {
      method,
      headers: body ? { 'content-type': 'application/json' } : {},
      body: body ? JSON.stringify(body) : undefined,
    });
    const j = await r.json().catch(() => ({}));
    return { ...j, ok: r.ok, error: r.ok ? '' : j.error || 'That didn’t work. Try again in a moment.' };
  } catch {
    return { ok: false, error: 'You seem to be offline.' };
  }
};
const clock = (ms) => new Date(ms).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
const day = (ms) => {
  const d = new Date(ms),
    today = new Date(),
    before = new Date(today.getFullYear(), today.getMonth(), today.getDate() - 1);
  if (d.toDateString() === today.toDateString()) return 'Today';
  if (d.toDateString() === before.toDateString()) return 'Yesterday';
  return d.toLocaleDateString([], {
    month: 'short',
    day: 'numeric',
    ...(d.getFullYear() === today.getFullYear() ? { weekday: 'short' } : { year: 'numeric' }),
  });
};
/** Who made a version, besides oneself. */
const WHO = { claude: 'Claude', friend: 'A friend' };
const when = (ms) => `${day(ms)}, ${clock(ms)}`;

const DID = {
  added: 'Added',
  removed: 'Removed',
  prompt: 'Prompt edited',
  code: 'New code',
  patch: 'New patch',
  plugged: 'Cord plugged in',
  unplugged: 'Cord unplugged',
  renamed: 'Renamed',
};
const CORD = new Set(['plugged', 'unplugged']);
/** What was done to a card, in a word or two. */
export function did(c) {
  if (c.kind !== 'set') return DID[c.kind];
  const keys = c.sets.map((s) => s.key),
    one = keys.length === 1 ? keys[0] : '';
  if (one === 'on') return (c.sets[0].on ?? c.sets[0].now) ? 'Turned on' : 'Turned off';
  if (one === 'frozen') return c.sets[0].now ? 'Frozen' : 'Unfrozen';
  if (one === 'icon' || one === 'colour') return `New ${one}`;
  if (keys.length && keys.every((k) => k === 'edge' || k === 'edgeColour')) return 'New border';
  if (keys.every((k) => ['words', 'pictures'].includes(k))) return 'Who runs its AI';
  if (keys.length && keys.every((k) => ['front', 'names', 'faces'].includes(k))) return 'What it shows changed';
  return one === 'title' || one === 'name' ? 'Renamed' : one === 'folder' ? 'Moved' : 'Settings changed';
}
/** A version's line in the list: { card, name, said }. nameOf: what a card is called. A card counts before a cord on it. */
export function headline(what, nameOf) {
  const cards = new Map(what.filter((c) => c.card && !CORD.has(c.kind)).map((c) => [c.card.id, c.card])),
    cord = what.find((c) => CORD.has(c.kind)),
    [card] = cards.values();
  const said = [...new Set(what.map(did))].map((t, i) => (i ? t.toLowerCase() : t)).join(', ');
  if (card) return { card, name: nameOf(card) + (cards.size > 1 ? ` and ${cards.size - 1} more` : ''), said };
  if (cord) return { card: cord.card, name: `${nameOf(cord.card)} → ${nameOf(cord.to)}`, said };
  return { card: null, name: 'The board', said };
}

const pieces = (t) => t.split(/(\s+|\p{Script=Han})/u).filter(Boolean);
/** Two texts as runs, [text, changed], for each side: words both have in the same order are the same. */
export function compare(was, now) {
  const a = pieces(was),
    b = pieces(now),
    w = b.length + 1,
    t = new Uint16Array((a.length + 1) * w);
  for (let i = a.length - 1; i >= 0; i--)
    for (let j = b.length - 1; j >= 0; j--)
      t[i * w + j] = a[i] === b[j] ? t[(i + 1) * w + j + 1] + 1 : Math.max(t[(i + 1) * w + j], t[i * w + j + 1]);
  const left = [],
    right = [],
    add = (side, text, changed) => {
      const last = side.at(-1);
      if (last && last[1] === changed) last[0] += text;
      else side.push([text, changed]);
    };
  let i = 0,
    j = 0;
  while (i < a.length || j < b.length) {
    if (i < a.length && j < b.length && a[i] === b[j]) {
      add(left, a[i++], false);
      add(right, b[j++], false);
    } else if (j >= b.length || (i < a.length && t[(i + 1) * w + j] >= t[i * w + j + 1])) add(left, a[i++], true);
    else add(right, b[j++], true);
  }
  return [left, right];
}

const SET = {
  frozen: 'Frozen',
  keeps: 'Keeps running out of view',
  joins: 'Its pictures',
  words: 'AI for words',
  pictures: 'AI for pictures',
  on: 'On',
  'icon': 'Icon',
  colour: 'Colour',
  edge: 'Border',
  edgeColour: 'Border colour',
  title: 'Name',
  name: 'Name',
  every: 'Every',
  rounds: 'Rounds',
  daily: 'Each day at',
  tz: 'Time zone',
  watch: 'Waits for',
  look: 'Looks for',
  ways: 'Looks for',
  question: 'Question',
  by: 'Decided by',
  who: 'Answered by',
  model: 'Model',
  lang: 'Language',
  busy: 'If still running',
  what: 'Watches',
  limit: 'Limit',
  of: 'Counts',
  shape: 'Shape',
  shapes: 'Screen shapes',
  leaving: 'Asks before links',
  knob: 'Knob',
  board: 'Chain',
  pinned: 'Pinned',
  evolve: 'Evolves',
};
const say = (key, v) =>
  v === null || v === ''
    ? ['words', 'pictures'].includes(key)
      ? 'Up to each card'
      : ['on', 'pinned', 'evolve', 'frozen', 'keeps'].includes(key)
        ? 'No'
        : ['icon', 'colour', 'model', 'name'].includes(key)
          ? 'the usual one'
          : key === 'who'
            ? 'Claude'
            : key === 'edge'
              ? 'None'
              : key === 'edgeColour'
                ? 'grey'
                : '–'
    : key === 'frozen'
      ? new Date(v).toLocaleDateString([], { month: 'short', day: 'numeric', year: 'numeric' })
      : key === 'edge'
        ? EDGES[v] || String(v)
        : v === true
          ? 'Yes'
          : key === 'every'
            ? `${v} min`
            : Array.isArray(v)
              ? v.filter(Boolean).join(', ') || '–'
              : String(v);
/** What a setting is called, and how its value reads. */
export const nameOfSet = (key) => SET[key] || 'Settings',
  valueOf = (key, v) => (SET[key] ? say(key, v ?? null) : typeof v === 'string' && v.length < 80 ? v : 'another value');
const WONT = {
  off: 'Stays off until you turn it on',
  address: 'Gets a new web address',
  sendto: 'Needs its address again',
  code: 'Keeps its newest code',
  copy: 'Comes back as a copy, since it’s on another board now',
  answers: 'Past answers are gone',
  recordings: 'Pictures and recordings are gone',
  patch: 'Its patch from then wasn’t kept',
  saved: 'Anything it had saved is gone',
  deleted: 'Left out, since it was deleted',
  board: 'The board it runs was deleted',
};

/** board: { id, name }. nameOf(card), badgeOf(card): what a card is called, and its icon in its colour. saved(): save the page's own
 *  last changes, and say whether they are. wentBack(board): the board as it is after going back. */
export function openHistory({
  el,
  fill,
  icon,
  iconButton,
  openMenu,
  board,
  restore,
  saved,
  nameOf,
  badgeOf,
  wentBack,
}) {
  const at = `/desk/api/boards/${encodeURIComponent(board.id)}/versions`;
  let versions = [],
    more = false,
    origin = null,
    chosen = 0,
    asked = 0;
  const plain = (name) => el('span', { class: 'badge' }, icon(name));
  const info = (id, about, text) =>
    el(
      'span',
      { class: 'card-info' },
      iconButton('info', about, () => {}, { 'aria-expanded': 'false', 'aria-describedby': id }),
      el('span', { class: 'card-tip', id, role: 'tooltip' }, text),
    );
  const list = el('div', { class: 'v-list' }, el('p', { class: 'v-quiet' }, 'Loading…')),
    panel = el('section', { class: 'v-panel', 'aria-label': 'What changed', tabindex: '-1' });
  const sealed = el('button', {
    type: 'button',
    class: 'v-sealed',
    'aria-live': 'polite',
    onclick: () => showCheck(true),
  });
  const dialog = el(
    'dialog',
    { class: 'connect versions', 'aria-labelledby': 'versions-title' },
    el(
      'div',
      { class: 'v-root' },
      el(
        'header',
        { class: 'v-top' },
        el('h2', { id: 'versions-title' }, 'Board version history'),
        el('span', { class: 'v-board' }, board.name),
        info(
          'v-about',
          'About versions',
          'Hetu keeps the board after each change to its cards, cords and prompts. Moving things around doesn’t count. Answers, a note’s text and API keys aren’t in a version.',
        ),
        iconButton('close', 'Close', () => dialog.close()),
      ),
      el('div', { class: 'v-body' }, el('div', { class: 'v-side-list' }, list, sealed), panel),
    ),
  );

  /** What a version's line says. The first ones, and one that went back, say so instead of what changed. */
  function line(v) {
    if (v.blank) return { badge: plain('minus'), name: 'Blanked', said: '' };
    if (v.back) {
      const to = versions.find((x) => x.n === v.back);
      return {
        badge: plain('undo'),
        name: 'Went back',
        said: to ? `To ${when(to.at).replace(/^(Today|Yesterday)/, (d) => d.toLowerCase())}` : 'To an older version',
      };
    }
    if (v.n === 1 && origin) return { badge: plain('board'), name: 'Installed', said: `From “${origin.name}”` };
    if (v.n === 1)
      return {
        badge: plain('board'),
        name: v.by ? 'New board' : 'Versions began',
        said: v.by ? '' : 'The board as it was',
      };
    if (!v.what.length) return { badge: plain('pencil'), name: 'Changed', said: 'After a blank version' };
    const h = headline(v.what, nameOf);
    return { ...h, badge: h.card ? badgeOf(h.card) : plain('pencil') };
  }
  /** The same, but one version that can't be told of never keeps the others from being listed. */
  function lineOf(v) {
    try {
      return line(v);
    } catch (err) {
      console.error('version', v.n, err);
      return { badge: plain('pencil'), name: 'Changed', said: '' };
    }
  }
  function item(v) {
    const l = lineOf(v);
    return el(
      'button',
      {
        type: 'button',
        class: `v-item${v.blank ? ' blank' : ''}`,
        'data-n': String(v.n),
        'aria-current': v.n === chosen ? 'true' : null,
        onclick: () => choose(v.n, true),
      },
      l.badge,
      el('span', { class: 'v-what' }, el('span', { class: 'v-name' }, l.name), l.said ? el('small', {}, l.said) : null),
      el(
        'span',
        { class: 'v-when' },
        v.by === 'claude'
          ? el('span', { class: 'v-by', role: 'img', 'aria-label': 'By Claude', title: 'By Claude' }, icon('spark'))
          : v.by === 'friend'
            ? el(
                'span',
                { class: 'v-by', role: 'img', 'aria-label': 'By a friend', title: 'By a friend' },
                icon('person'),
              )
            : null,
        el('time', {}, clock(v.at)),
      ),
    );
  }
  function drawList() {
    const days = new Map();
    for (const v of versions) {
      const d = day(v.at);
      if (!days.has(d)) days.set(d, []);
      days.get(d).push(v);
    }
    fill(
      list,
      versions.length
        ? [...days].map(([d, vs]) => el('section', { class: 'v-day' }, el('h3', {}, d), vs.map(item)))
        : el('p', { class: 'v-quiet' }, 'The first version comes with the board’s next change.'),
      more
        ? el(
            'button',
            {
              type: 'button',
              class: 'v-older',
              onclick: async (e) => {
                e.currentTarget.setAttribute('aria-busy', 'true');
                await load(versions.at(-1).n);
                drawList();
              },
            },
            'Older',
          )
        : null,
    );
  }
  async function load(before = 0) {
    const r = await call(`${at}${before ? `?before=${before}` : ''}`);
    if (!r.ok) {
      if (!before) fill(list, el('p', { class: 'v-quiet bad' }, r.error));
      return false;
    }
    versions = before ? [...versions, ...r.versions] : r.versions;
    more = r.more;
    origin = r.origin || null;
    return true;
  }

  const small = (n) => window.matchMedia('(max-width: 720px)').matches && n;
  /** Show a version on the right. open: it was pressed, so on a phone it takes the list's place. told: what just happened to it. */
  async function choose(n, open = false, told = '') {
    const v = versions.find((x) => x.n === n),
      turn = ++asked;
    if (!v) return;
    chosen = n;
    sealed.removeAttribute('aria-current');
    for (const b of list.querySelectorAll('.v-item')) {
      if (Number(b.dataset.n) === n) b.setAttribute('aria-current', 'true');
      else b.removeAttribute('aria-current');
    }
    if (open) {
      dialog.classList.add('v-open');
      if (small(true)) panel.focus({ preventScroll: true });
    }
    const r = v.blank ? { ok: true } : await call(`${at}/${n}`);
    if (turn !== asked) return;
    if (!r.ok) return draw(v, [el('p', { class: 'v-quiet bad' }, r.error)]);
    v.look = r;
    try {
      show(v, told);
    } catch (err) {
      console.error('version', n, err);
      draw(v, [el('p', { class: 'v-quiet bad' }, 'What changed in this version can’t be shown. It’s still kept.')]);
    }
  }
  const note = (text) => (text ? el('p', { class: 'v-told', role: 'status' }, text) : null);
  /** The panel: whose version it is and from when, what's in it, and a foot for what can be done with it. */
  function draw(v, body, foot = null, menu = null) {
    fill(
      panel,
      el(
        'header',
        { class: 'v-head' },
        iconButton('back', 'All versions', closePanel, { class: 'icon v-back' }),
        el('div', {}, el('h3', {}, when(v.at)), el('small', {}, WHO[v.by] || (v.by ? 'You' : 'Hetu'))),
        menu,
      ),
      el('div', { class: 'v-changes' }, [body].flat(Infinity)),
      foot ? el('footer', { class: 'v-foot' }, foot) : null,
    );
  }
  function closePanel() {
    dialog.classList.remove('v-open');
    dialog.querySelector('.v-side-list [aria-current]')?.focus();
  }

  function show(v, told = '') {
    if (v.blank) return draw(v, [note(told), el('p', { class: 'v-quiet' }, 'What this version held was blanked.')]);
    const now = !v.look.back.length,
      more = iconButton(
        'more',
        'More',
        () => {
          const r = more.getBoundingClientRect();
          openMenu(
            r.right,
            r.bottom + 4,
            [{ label: 'Blank this version…', icon: 'trash', danger: true, onSelect: () => askBlank(v) }],
            { title: 'This version', icon, restore: more, into: dialog },
          );
        },
        { 'aria-haspopup': 'menu' },
      );
    draw(
      v,
      [
        note(told),
        v.n === 1 && origin
          ? el(
              'p',
              { class: 'v-quiet' },
              `A copy of “${origin.name}”, version ${origin.version}${origin.by ? `. Its file says ${origin.by} made it` : ''}.`,
            )
          : null,
        v.look.what.length
          ? cardsOf(v.look.what)
          : el(
              'p',
              { class: 'v-quiet' },
              v.n === 1 ? 'An empty board.' : 'The version before it is blank, so what changed can’t be shown.',
            ),
      ],
      now
        ? el('span', { class: 'v-quiet' }, 'The board is like this now')
        : el(
            'button',
            { type: 'button', class: 'v-go', onclick: () => askBack(v) },
            icon('undo'),
            'Go back to this version',
          ),
      more,
    );
  }
  const text = (runs, tag) => runs.map(([t, changed]) => (changed && t.trim() ? el(tag, {}, t) : t));
  const side = (label, inside) => el('div', { class: 'v-side' }, el('small', {}, label), el('p', {}, inside));
  /** Everything that changed, by card. */
  function cardsOf(what) {
    const by = new Map();
    for (const c of what) {
      const key = c.card?.id || 'board';
      if (!by.has(key)) by.set(key, []);
      by.get(key).push(c);
    }
    return [...by.values()].map((cs) => {
      const { card } = cs[0];
      return el(
        'section',
        { class: 'v-card' },
        el(
          'h4',
          {},
          card ? badgeOf(card) : plain('pencil'),
          el('span', { class: 'v-name' }, card ? nameOf(card) : 'The board'),
          el('small', {}, [...new Set(cs.map(did))].map((t, i) => (i ? t.toLowerCase() : t)).join(', ')),
        ),
        cs.flatMap(detail),
      );
    });
  }
  const port = (card, sideOf, name) => {
    const p = portsOf(card)[sideOf].find((x) => x.name === name);
    return p?.short || p?.label?.split(':')[0].replace(/ (in|out)$/, '') || name;
  };
  function detail(c) {
    if (c.kind === 'prompt') {
      const [was, now] = compare(c.was, c.now);
      return el(
        'div',
        { class: 'v-sides' },
        side('Before', c.was ? text(was, 'del') : el('i', {}, 'Empty')),
        side('After', c.now ? text(now, 'ins') : el('i', {}, 'Empty')),
      );
    }
    if ((c.kind === 'added' && c.now) || (c.kind === 'removed' && c.was))
      return el('div', { class: 'v-sides one' }, side('Prompt', c.now || c.was));
    if (c.kind === 'renamed') return el('p', { class: 'v-set' }, el('del', {}, c.was), ' → ', el('ins', {}, c.now));
    if (CORD.has(c.kind))
      return el(
        'p',
        { class: 'v-set' },
        icon('cord'),
        el('span', {}, `${port(c.card, 'out', c.out)} → ${nameOf(c.to)}: ${port(c.to, 'in', c.in)}`),
      );
    if (c.kind === 'set')
      return c.sets
        .filter((s) => SET[s.key])
        .map((s) =>
          el(
            'p',
            { class: 'v-set' },
            el('small', {}, SET[s.key]),
            el('span', {}, `${say(s.key, s.was)} → ${say(s.key, s.now)}`),
          ),
        );
    return null;
  }

  /** One question in the panel's place, with one way ahead and one back. go() answers what went wrong, or nothing. */
  function ask(v, title, body, label, go, danger = false) {
    const bad = el('p', { class: 'v-told bad', role: 'status' }),
      cancel = el(
        'button',
        {
          type: 'button',
          class: 'v-plain',
          onclick: () => {
            show(v);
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
          yes.disabled = cancel.disabled = true;
          yes.setAttribute('aria-busy', 'true');
          bad.textContent = '';
          const problem = await go();
          if (!problem) return;
          yes.disabled = cancel.disabled = false;
          yes.removeAttribute('aria-busy');
          bad.textContent = problem;
        },
      },
      label,
    );
    draw(v, [el('h4', { class: 'v-ask' }, title), body, bad], [cancel, yes]);
    cancel.focus();
  }
  async function again(n, told) {
    if (await load()) {
      chosen = n;
      drawList();
      await choose(n, false, told);
      runCheck();
    }
    panel.focus({ preventScroll: true });
  }

  function askBack(v) {
    const { back, wont, undo } = v.look,
      by = new Map();
    for (const c of back) {
      const key = c.card?.id || 'board';
      by.set(key, [...(by.get(key) || []), c]);
    }
    const rows = [...by.values()],
      names = (cards) => [...new Set(cards.map(nameOf))].join(', ');
    ask(
      v,
      'Go back to this version?',
      [
        el('small', { class: 'v-label' }, 'What changes on the board'),
        el(
          'ul',
          { class: 'v-rows' },
          rows.slice(0, 8).map((cs) => {
            const { card } = cs[0];
            return el(
              'li',
              {},
              card ? badgeOf(card) : plain('pencil'),
              el('span', { class: 'v-name' }, card ? nameOf(card) : 'The board'),
              el('small', {}, [...new Set(cs.map(did))].map((t, i) => (i ? t.toLowerCase() : t)).join(', ')),
            );
          }),
          rows.length > 8 ? el('li', {}, el('small', {}, `And ${rows.length - 8} more`)) : null,
        ),
        wont.length
          ? [
              el('small', { class: 'v-label' }, 'What doesn’t come back as it was'),
              el(
                'ul',
                { class: 'v-wont' },
                wont.map((w) => el('li', {}, el('span', {}, names(w.cards)), el('small', {}, WONT[w.kind]))),
              ),
            ]
          : null,
        el(
          'p',
          { class: 'v-quiet' },
          `Anything running on the board stops. ${undo ? 'The board as it is now stays in the list, so you can undo this.' : 'The newest version was blanked, so this can’t be undone.'}`,
        ),
      ],
      'Go back',
      async () => {
        if (!(await saved()))
          return 'Your last change isn’t saved yet, so going back would lose it. Try again in a moment.';
        const r = await call(`${at}/${v.n}/back`, 'POST', {});
        if (!r.ok) return r.error;
        wentBack(r.board);
        dialog.querySelector('.v-board').textContent = r.board.name;
        await again(r.n, undo ? 'Done. To undo it, go back to the version before this one.' : 'Done.');
      },
    );
  }
  function askBlank(v) {
    const { also } = v.look,
      all = el('input', { type: 'checkbox' });
    all.checked = true;
    ask(
      v,
      'Blank this version?',
      [
        el('p', {}, 'What it holds is gone for good. The list still shows that there was a version, and when.'),
        also.length
          ? el(
              'label',
              { class: 'v-also' },
              all,
              also.length === 1
                ? 'Also blank another version with some of the same text'
                : `Also blank ${also.length} other versions with some of the same text`,
            )
          : null,
        el('p', { class: 'v-quiet' }, 'Nightly backups keep it a while longer.'),
      ],
      'Blank it',
      async () => {
        const r = await call(`${at}/${v.n}/blank`, 'POST', { all: also.length > 0 && all.checked });
        if (!r.ok) return r.error;
        await again(
          v.n,
          `${r.blanked.length === 1 ? 'Blanked.' : `Blanked ${r.blanked.length} versions.`}${r.still ? ' Some of that text is still on the board. If it shouldn’t be, take it out there too.' : ''}${r.closed ? ' Some of it is still in a closed card, which you can delete under Closed cards in the board’s settings.' : ''}`,
        );
      },
      true,
    );
  }

  // Whether the history is as Hetu signed it (src/boards/checked.js). It's asked when the popup opens, and its line keeps its place meanwhile.
  let checked = null;
  const things = (r) => [r.board, ...r.cards, ...r.notes],
    wrong = (r) => things(r).filter((x) => x.problems.length);
  function drawSealed() {
    const r = checked,
      bad = r?.ok && wrong(r).length > 0;
    fill(
      sealed,
      icon(!r ? 'check' : bad || !r.ok ? 'question' : 'check'),
      el(
        'span',
        {},
        !r
          ? 'Checking the history…'
          : !r.ok
            ? 'The history couldn’t be checked'
            : bad
              ? 'The history was altered'
              : 'Nothing was altered',
      ),
    );
    sealed.classList.toggle('bad', !!bad);
    sealed.toggleAttribute('aria-busy', !r);
  }
  async function runCheck() {
    checked = null;
    drawSealed();
    checked = await call(`/desk/api/boards/${encodeURIComponent(board.id)}/check`);
    drawSealed();
    if (sealed.hasAttribute('aria-current')) showCheck();
  }
  const many = (n, one, more = `${one}s`) => `${n} ${n === 1 ? one : more}`;
  const date = (ms) => new Date(ms).toLocaleDateString([], { month: 'short', day: 'numeric', year: 'numeric' });
  /** What the check found. open: it was pressed. told, bad: what just came of a proof. */
  function showCheck(open = false, told = '', bad = false) {
    asked++;
    chosen = 0;
    for (const b of list.querySelectorAll('.v-item')) b.removeAttribute('aria-current');
    sealed.setAttribute('aria-current', 'true');
    if (open) {
      dialog.classList.add('v-open');
      if (small(true)) panel.focus({ preventScroll: true });
    }
    const r = checked,
      says = told ? el('p', { class: `v-told${bad ? ' bad' : ''}`, role: 'status' }, told) : null;
    const page = (body, foot = null) =>
      fill(
        panel,
        el(
          'header',
          { class: 'v-head' },
          iconButton('back', 'All versions', closePanel, { class: 'icon v-back' }),
          el('div', {}, el('h3', {}, 'History check'), el('small', {}, 'Signed by this Hetu')),
        ),
        el('div', { class: 'v-changes' }, says, body),
        foot ? el('footer', { class: 'v-foot' }, foot) : null,
      );
    if (!r) return page(el('p', { class: 'v-quiet' }, 'Checking…'));
    if (!r.ok)
      return page(
        el('p', { class: 'bad' }, r.error),
        el(
          'button',
          {
            type: 'button',
            class: 'v-plain',
            onclick: () => {
              runCheck();
              showCheck();
            },
          },
          'Try again',
        ),
      );
    const found = wrong(r),
      pane = (x) => board.layout?.panes.find((p) => (x.card ? p.made === x.card : x.note && p.piece === x.note)),
      called = (x) =>
        x.card || x.note ? (pane(x) ? nameOf(pane(x)) : x.card ? 'A custom card' : 'A note') : 'The board';
    const also = [
        r.cards.length ? many(r.cards.length, 'custom card') : '',
        r.notes.length ? many(r.notes.length, 'note') : '',
      ]
        .filter(Boolean)
        .join(' and '),
      anew = [
        ...new Map(
          things(r)
            .flatMap((x) => x.signers.slice(1))
            .map((s) => [s.id, s]),
        ).values(),
      ];
    page(
      [
        ...(found.length
          ? [
              el('p', { class: 'bad' }, 'Some of the history isn’t as Hetu signed it.'),
              ...found.map((x) =>
                el(
                  'section',
                  { class: 'v-card' },
                  el('h4', {}, pane(x) ? badgeOf(pane(x)) : plain('board'), el('span', { class: 'v-name' }, called(x))),
                  x.problems.slice(0, 8).map((p) => {
                    const v = x === r.board && versions.find((y) => y.n === p.n);
                    return el(
                      'p',
                      { class: 'v-set v-wrong' },
                      el('small', {}, v ? when(v.at) : p.n ? `Version ${p.n}` : `Entry ${p.entry}`),
                      el('span', {}, p.why),
                    );
                  }),
                  x.problems.length > 8 ? el('small', {}, `And ${x.problems.length - 8} more`) : null,
                ),
              ),
            ]
          : [
              el(
                'p',
                {},
                `${r.board.versions === 1 ? 'The one version of this board is' : `All ${r.board.versions} versions of this board are`} as Hetu signed ${r.board.versions === 1 ? 'it' : 'them'}${also ? `, and so are those of ${also} on it` : ''}.`,
              ),
            ]),
        r.unread
          ? el(
              'p',
              { class: 'v-quiet' },
              `${many(r.unread, 'card or note', 'cards and notes')} couldn’t be checked just now.`,
            )
          : null,
        el(
          'p',
          { class: 'v-quiet' },
          `Signing began ${date(r.board.from)}. Versions from before that are as they were on that day.${anew.map((s) => ` Hetu has had a new key since ${date(s.from)}, as after restoring a backup.`).join('')}`,
        ),
        ...(found.length
          ? []
          : [
              el('small', { class: 'v-label' }, 'What this shows'),
              el(
                'p',
                { class: 'v-quiet' },
                'Nobody changed, added or took out a version without Hetu’s key. Blanked and deleted things are gone, and only that it happened stays.',
              ),
            ]),
        el('small', { class: 'v-label' }, 'What it can’t show'),
        el(
          'p',
          { class: 'v-quiet' },
          'The key is on Hetu’s own server, so whoever runs that could write a new history and sign it. A proof you keep somewhere else would show that. It holds fingerprints and times, and none of the board’s words.',
        ),
      ],
      [
        el('button', { type: 'button', class: 'v-plain', onclick: () => older.click() }, 'Compare\u00a0a\u00a0proof'),
        el('button', { type: 'button', class: 'v-go', onclick: saveProof }, icon('download'), 'Save\u00a0a\u00a0proof'),
      ],
    );
  }
  const proofOf = (also = []) => call(`/desk/api/boards/${encodeURIComponent(board.id)}/proof`, 'POST', { also });
  async function saveProof(e) {
    const b = e.currentTarget;
    b.disabled = true;
    b.setAttribute('aria-busy', 'true');
    const { ok, error, ...proof } = await proofOf();
    if (!ok) return showCheck(false, error, true);
    const url = URL.createObjectURL(new Blob([JSON.stringify(proof)], { type: 'application/json' }));
    el('a', {
      href: url,
      download: `${board.name.replace(/[\\/:*?"<>|]+/g, ' ').trim() || 'Board'} proof ${new Date().toLocaleDateString('en-CA')}.json`,
    }).click();
    setTimeout(() => URL.revokeObjectURL(url), 60_000);
    showCheck(false, 'Saved. Keep it somewhere other than Hetu.');
  }
  const older = el('input', {
    type: 'file',
    accept: '.json,application/json',
    hidden: true,
    onchange: async () => {
      const [file] = older.files;
      older.value = '';
      if (!file) return;
      const say = (text, bad = true) => showCheck(false, text, bad);
      let was, at;
      try {
        was = JSON.parse(await file.text());
        at = JSON.parse(was.says).at;
        if (was.hetu !== 'history-proof-1' || !was.chains.every((c) => c.entries.length)) throw 0;
      } catch {
        return say('That file isn’t a proof from Hetu.');
      }
      if (!was.chains.some((c) => c.thing === ofBoard())) return say('That proof is of another board.');
      say('Comparing…', false);
      const { ok, error, ...now } = await proofOf(was.chains.map((c) => c.thing));
      if (!ok) return say(error);
      let found;
      try {
        found = rewritten(was, now);
      } catch {
        return say('That file can’t be read.');
      }
      const bad = found.filter((f) => f.why !== 'deleted'),
        own = found.find((f) => f.thing === ofBoard());
      if (own?.why === 'anew' || own?.why === 'deleted')
        return say(`This board was deleted after ${date(at)} and made again. Its history from before that is gone.`);
      say(
        bad.length
          ? `The history isn’t what it was on ${date(at)}: ${own ? 'the board’s own was rewritten' : `${many(bad.length, 'card or note was', 'cards or notes were')} rewritten`}.`
          : `Everything in the proof from ${date(at)} is still there, unchanged.${found.length ? ` ${many(found.length, 'card or note was', 'cards or notes were')} deleted since.` : ''}`,
        bad.length > 0,
      );
    },
  });
  const ofBoard = () => `board:${board.id}`;

  // Up and down go through the list, as in any timeline.
  list.addEventListener('keydown', (e) => {
    const by = { ArrowDown: 1, ArrowUp: -1 }[e.key],
      all = [...list.querySelectorAll('.v-item')],
      next = by && all[all.indexOf(document.activeElement) + by];
    if (!by) return;
    e.preventDefault();
    if (next) {
      next.focus();
      if (!small(true)) choose(Number(next.dataset.n));
    }
  });
  let pressed = null;
  dialog.addEventListener('pointerdown', (e) => {
    pressed = e.target;
  });
  dialog.addEventListener('click', (e) => {
    if (e.target === dialog && pressed === dialog) dialog.close();
  });
  dialog.addEventListener('keydown', (e) => e.stopPropagation()); // the board's own keys stay out of it
  dialog.addEventListener('close', () => {
    fadeAway(dialog);
    if (restore?.isConnected) restore.focus({ preventScroll: true });
  });
  document.body.append(dialog);
  dialog.append(older);
  showWindow(dialog);
  runCheck();
  load().then((ok) => {
    if (!ok) return;
    drawList();
    if (versions[0]) choose(versions[0].n);
  });
  return dialog;
}
