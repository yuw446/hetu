// "Share live…": who may watch, for how long, and which cards they see, with all that goes along. Starting it asks for a fresh check. Taking away and stopping never do.
import { fadeAway } from '../shared/fading.js';
import { siteRow } from '../settings/site-rows.js';
import { fontsOf, fontsSay } from '../settings/site-care.js';
import { showWindow } from '../shared/typing.js';
import { makeAlong } from './along.js';
import { didOf } from './did.js';
import { ANYONE, linkPanel } from './friend-link.js';
import { makePicks } from './watch-picks.js';
import { makeWays } from './ways.js';

const HOURS = [
  [1, 'In 1 hour'],
  [2, 'In 2 hours'],
  [8, 'In 8 hours'],
  [24, 'In a day'],
];
const named = (list) => {
  const all = [...new Set(list)];
  return all.length > 3 ? `${all.slice(0, 2).join(', ')} and ${all.length - 2} more cards` : all.join(' and ');
};
const clock = (ms) => new Date(ms).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });

/** board, behind, cards: what it was opened from. named(id): a board's name. visit(id, again): go to a board, and open its window. now(): how it stands. news(x): how it stands has changed. lead(): this page is shown. call(path, body): ask Hetu. ask(): hear anew how it stands. */
export function openFriends(h, { board, behind, cards, named: nameOf, visit, now, news, lead, call, ask }) {
  const { el, fill, iconButton } = h;
  const what = { board, ...(behind ? { behind } : {}), ...(cards ? { cards } : {}) };
  let seen = null, // the last look
    turn = 0,
    timer = 0,
    busy = false;
  const unfolded = new Set(); // whose changes are open
  const live = () => {
    const x = now();
    return x && !x.preview && x.board === board ? x : null;
  };
  /** Another board that's live now. Only one can be, so starting this one ends it. */
  const other = () => {
    const x = now();
    return x && !x.preview && x.board !== board ? x : null;
  };
  const field = (id, label, more) => {
    const input = el('input', { type: 'text', id, autocomplete: 'off', ...more });
    return { input, row: el('div', { class: 'site-at' }, el('label', { for: id }, label), input) };
  };
  const title = field('show-title', 'What they see at the top', { maxlength: '60' }),
    by = field('show-by', 'Your name', { maxlength: '40', placeholder: 'What friends call you' }),
    who = field('show-who', 'Friends', {
      maxlength: '254',
      type: 'email',
      inputmode: 'email',
      placeholder: 'friend@example.com',
    }),
    add = el('button', { type: 'button', class: 'plain', onclick: () => addWho() }, 'Add'),
    people = el('ul', { class: 'show-people' }),
    links = linkPanel(h, { call, wrong: (t) => wrong(t) }),
    ends = el('select', { id: 'show-ends' }, ...HOURS.map(([n, t]) => el('option', { value: String(n) }, t))),
    picks = makePicks({
      ...{ el, what, call, live: () => live(), news: (x) => news(x) },
      soon: (ms) => soon(ms),
      wrong: (t) => wrong(t),
    }),
    ways = makeWays({
      ...{ el, board, what },
      chosen: (on) => chooseWay(on),
      levels: () => ({ people: seen?.people, chosen: seen?.chosen.levels }),
      told: (is) => ((seen.people = is), drawPeople()),
      soon: (ms) => soon(ms),
      wrong: (t) => wrong(t),
    }),
    key = el('input', { type: 'checkbox' }),
    list = el('div', { class: 'site-out' }, el('p', { role: 'status' }, 'Looking at what they’d see…')),
    said = el('p', { class: 'said', role: 'status' }),
    go = el('button', { type: 'button', class: 'card-go save', disabled: true, onclick: () => start() }, 'Show live'),
    try_ = el('button', { type: 'button', class: 'plain', disabled: true, onclick: () => preview() }, 'Preview'),
    stop = el('button', { type: 'button', class: 'plain', hidden: true, onclick: () => end() }, 'Stop showing');
  const note = el('div', { class: 'show-which', role: 'status', hidden: true }),
    name = el('span', { class: 'v-board', title: nameOf(board) }, nameOf(board));
  const openSays = el('small', {}, 'No email or code'),
    openLink = el('span', {}),
    open = el(
      'div',
      { class: 'show-open' },
      el(
        'label',
        { class: 'site-pick' },
        key,
        el('span', { class: 'share-name' }, el('b', {}, 'Anyone with the link'), openSays),
      ),
      openLink,
    );
  who.row.append(el('div', { class: 'show-add' }, who.input, add), people, open, links.el);
  const dialog = el(
    'dialog',
    { class: 'connect share site-look show-look', 'aria-labelledby': 'show-head' },
    el(
      'div',
      { class: 'share-body' },
      el(
        'header',
        {},
        el('h2', { id: 'show-head' }, 'Share live'),
        name,
        iconButton('close', 'Close', () => dialog.close()),
      ),
      note,
      el(
        'div',
        { class: 'site-main' },
        el(
          'div',
          { class: 'site-side' },
          ways.row,
          who.row,
          el('div', { class: 'show-two' }, by.row, title.row),
          el('div', { class: 'site-at show-line' }, el('label', { for: 'show-ends' }, 'Ends by itself'), ends),
          ...picks.rows,
          ways.about,
        ),
        el('div', { class: 'site-goes' }, list),
      ),
      el('footer', {}, el('div', { class: 'site-to' }, said), stop, try_, go),
    ),
  );

  function drawWay() {
    picks.draw();
    ways.draw();
  }
  function chooseWay(on) {
    what.together = on;
    // A note is there to be written in together. Each has its tick still.
    if (on) what.writes = seen?.cards.filter((c) => c.on && c.note).map((c) => c.id) || [];
    drawWay();
    drawPeople();
    soon(0);
  }
  const wrong = (t) => {
    said.textContent = t;
    said.classList.add('bad');
  };
  /** Which board is live, when it isn't the one they'd think: another than this window's, or this one while they're on another. */
  function drawNote() {
    const was = other(),
      away = now()?.board === board && h.board()?.id !== board;
    note.hidden = !was && !away;
    if (note.hidden) return fill(note);
    const [says, more, label, id] = was
      ? [
          `“${nameOf(was.board)}” is live now${was.watching ? `, with ${was.watching} watching` : ''}.`,
          'Showing this board ends that one, and its links stop working.',
          'Open what’s live',
          was.board,
        ]
      : [
          `${live() ? 'Friends see' : 'You preview'} “${nameOf(board)}”.`,
          `You’re on “${h.board()?.name}”, which isn’t shown.`,
          'Go to that board',
          board,
        ];
    const go = () => {
      dialog.close();
      visit(id, !!was);
    };
    fill(
      note,
      el('p', {}, el('b', {}, says), ' ', more),
      el('button', { type: 'button', class: 'plain', onclick: go }, label),
    );
  }
  /** The line and buttons at the foot. */
  function foot() {
    footed = watchers();
    const on = live();
    said.classList.toggle('bad', !!seen?.hold);
    said.textContent =
      seen?.hold ||
      (on
        ? `${on.watching ? `${on.watching} watching` : 'Nobody is watching yet'}. It ends at ${clock(on.until)}. ${what.together ? 'New ticks' : 'Changes'} reach them when you press Update.`
        : `Nobody sees ${other() ? 'this board' : 'anything'} yet.`);
    stop.hidden = !on;
    go.textContent = on ? 'Update' : other() ? 'Show this instead' : 'Show live';
    try_.disabled = busy || !seen?.stamp || !!on;
    try_.hidden = !!on || !!other(); // it would open what's live, not this
    go.disabled = busy || !seen?.stamp || !((what.people || []).length || what.key);
  }
  /** Who is watching now, and as the list and the foot last showed it. */
  const watchers = () => JSON.stringify([live()?.people, live()?.key, now()?.watching, now()?.board, now()?.preview]);
  let drawn = '',
    footed = '';
  function drawPeople() {
    drawn = watchers();
    drawNote();
    const on = live(),
      inside = new Map((on?.people || []).map((x) => [x.who, x.watching])),
      having = [...(on?.key ? [ANYONE] : []), ...inside.keys()];
    const shown = links.about(having);
    /** With more than one link to show, each has a button for its own. */
    const linkOf = (x, label) =>
      having.length > 1 && having.includes(x)
        ? iconButton('link', label, () => (links.choose(x), drawPeople()), { 'aria-pressed': String(x === shown) })
        : null;
    key.checked = !!what.key;
    openSays.textContent = on?.key?.watching
      ? `${on.key.watching} watching`
      : on && what.key && !on.key
        ? 'Works after Update'
        : what.together
          ? 'No code. They only watch'
          : 'No email or code';
    fill(openLink, linkOf(ANYONE, 'Show the link for anyone'));
    fill(
      people,
      ...(what.people || []).flatMap((x) => [
        el(
          'li',
          {},
          el(
            'span',
            {},
            x,
            inside.get(x)
              ? el('small', {}, ' is watching')
              : on && !inside.has(x)
                ? el('small', {}, ' gets in after Update')
                : null,
          ),
          what.together ? ways.levelOf(x, inside.has(x)) : null,
          linkOf(x, `Show the link for ${x}`),
          iconButton('close', `Take ${x} off`, async () => {
            what.people = what.people.filter((y) => y !== x);
            if (inside.has(x)) news((await call('less', { person: x })).now ?? null);
            drawPeople();
            soon();
          }),
        ),
        didOf(h, {
          ...{ who: x, all: live()?.did || [], panes: h.board()?.layout.panes || [], open: unfolded.has(x) },
          toggled: (on) => unfolded[on ? 'add' : 'delete'](x),
          back: (n) => press('back', { person: x, n }),
        }),
      ]),
    );
  }
  function addWho() {
    const x = who.input.value.trim().toLowerCase();
    if (!x) return;
    if (!who.input.checkValidity()) return wrong(`“${x}” isn’t an email address.`);
    what.people = [...new Set([...(what.people || []), x])];
    who.input.value = '';
    drawPeople();
    soon();
  }
  const box = (key, checked, name, change) =>
    el('input', {
      type: 'checkbox',
      'data-key': key,
      checked,
      'aria-label': name,
      onchange: (e) => change(e.currentTarget.checked),
    });
  async function tick(id, on) {
    const were = what.cards || seen.cards.filter((c) => c.on).map((c) => c.id);
    what.cards = on ? [...were, id] : were.filter((x) => x !== id);
    if (on && what.together && seen.cards.find((c) => c.id === id)?.note) what.writes = [...(what.writes || []), id];
    if (!on && live()?.cards.includes(id)) news((await call('less', { cards: [id] })).now ?? null);
    soon(0);
  }
  async function mayWrite(id, on) {
    what.writes = on ? [...(what.writes || []), id] : (what.writes || []).filter((x) => x !== id);
    if (!on && live()?.cards.includes(id)) news((await call('less', { writes: [id] })).now ?? null);
    soon(0);
  }
  const along = makeAlong({ el, what, box, named: (ids) => named(ids), mayWrite, soon: (ms) => soon(ms) });
  const row = (c) => {
    const fonts = c.on ? fontsOf(c).length : 0,
      held = live()?.held.includes(c.id);
    return siteRow(
      { el },
      {
        key: `row ${c.id}`,
        name: c.title || c.name,
        hot: held
          ? 'Held back since a hidden card led to it. Look at what it saved, then press Update'
          : fonts
            ? fontsSay(fonts)
            : '',
        sum: !c.on
          ? ['Not shown']
          : c.note
            ? [c.writes ? 'Live, and friends may write in it' : 'Live, only to read']
            : c.after?.length && !c.keeps
              ? [`Shown as new: ${named(c.after)} ${new Set(c.after).size > 1 ? 'aren’t' : 'isn’t'} included`]
              : ['Live, with what it saved']
                  .slice(0, 'keeps' in c ? 1 : 0)
                  .concat('keeps' in c ? [] : [`${c.kind}, live`]),
        tick: el(
          'label',
          { class: 'site-pick' },
          box(`card ${c.id}`, c.on, c.title || c.name, (on) => tick(c.id, on)),
        ),
        kids: c.on ? along(c) : [],
      },
    );
  };
  function drawCards() {
    const open = new Set([...list.querySelectorAll('details[open][data-key]')].map((n) => n.dataset.key)),
      at = list.contains(document.activeElement) ? document.activeElement.dataset.key : '';
    const can = seen.cards.filter((c) => !c.why),
      near = can.filter((c) => c.on || c.note || (c.near && !cards)), // a note is never ticked by itself, so it's in sight
      rest = can.filter((c) => !near.includes(c)),
      lacks = can.filter((c) => c.on && c.after?.length && !c.keeps),
      all = () => {
        what.cards = can.map((c) => c.id);
        if (what.together) what.writes = can.filter((c) => c.note).map((c) => c.id);
        soon(0);
      },
      cant = (c) => siteRow({ el }, { key: `row ${c.id}`, name: c.name, hot: c.why, sum: [] }),
      asked = seen.cards.filter((c) => c.why && (c.id === behind || cards?.includes(c.id))), // what it was opened for is never folded away
      not = seen.cards.filter((c) => c.why && !asked.includes(c));
    fill(
      list,
      el('h3', {}, 'Cards they see', el('small', {}, `${can.filter((c) => c.on).length} of ${seen.cards.length}`)),
      el(
        'p',
        { class: 'site-stays' },
        `Friends get the ticked cards and no trace of the others. Their browser gets each card’s code and the names of its sockets too.${what.together ? ' Cards they add are shown to everyone here.' : ''}`,
      ),
      lacks.length
        ? el(
            'p',
            { class: 'show-lacks' },
            `${named(lacks.map((c) => c.title || c.name))} ${lacks.length > 1 ? 'need' : 'needs'} ${named(lacks.flatMap((c) => c.after))}, which friends don’t see, so ${lacks.length > 1 ? 'they start' : 'it starts'} empty there. Tick what’s missing too.`,
          )
        : null,
      can.some((c) => !c.on) && can.length > 1
        ? el(
            'button',
            { type: 'button', class: 'plain show-all', 'data-key': 'all', onclick: all },
            `Tick all ${can.length} that can be shown`,
          )
        : null,
      el('div', {}, ...asked.map(cant), ...near.map(row)),
      ...[
        [rest, `${rest.length} more on this board`, row, 'others'],
        [not, not.length === 1 ? '1 card can’t be shown' : `${not.length} cards can’t be shown`, cant, 'not'],
      ].map(([all, label, draw, key]) =>
        all.length
          ? el('details', { class: 'site-fold', 'data-key': key }, el('summary', {}, label), ...all.map(draw))
          : null,
      ),
      el(
        'p',
        { class: 'site-stays' },
        'An AI that may change this board can also change what friends see. New code in a card waits until you press Update.',
      ),
    );
    for (const n of list.querySelectorAll('details[data-key]')) n.open = open.has(n.dataset.key);
    if (at) list.querySelector(`[data-key="${CSS.escape(at)}"]`)?.focus();
  }
  async function look() {
    const mine = ++turn,
      r = await call('look', { what });
    if (mine !== turn || !dialog.isConnected) return;
    if (!r.ok) {
      seen = null;
      foot();
      return wrong(r.error || 'That didn’t work. Try again in a moment.');
    }
    const first = !seen;
    seen = r;
    news(r.now ?? null);
    if (first) {
      by.input.value = r.by;
      title.input.value = r.title;
      ends.value = String(r.chosen.hours);
      picks.take(r.chosen);
      what.people = r.chosen.people;
      what.together = r.chosen.together;
      drawWay();
      what.key = r.chosen.key;
      own = !!live();
      drawPeople();
    }
    Object.assign(what, {
      cards: r.chosen.cards,
      writes: r.chosen.writes,
      saved: r.chosen.saved,
      title: r.title,
      by: r.by,
      hours: r.chosen.hours,
      copy: r.chosen.copy,
      together: r.chosen.together,
      key: r.chosen.key,
      pointers: r.chosen.pointers,
    });
    drawPeople();
    drawCards();
    foot();
  }
  function soon(wait = 300) {
    turn++;
    go.disabled = try_.disabled = true;
    clearTimeout(timer);
    timer = setTimeout(look, wait);
  }
  let own = false; // the title was typed: until then it follows their name
  by.input.addEventListener('input', () => {
    what.by = by.input.value;
    if (!own) title.input.value = what.title = by.input.value.trim() ? `${by.input.value.trim()}’s board` : '';
    soon();
  });
  title.input.addEventListener('input', () => {
    own = !!title.input.value;
    what.title = title.input.value;
    soon();
  });
  who.input.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter') return;
    e.preventDefault();
    addWho();
  });
  ends.addEventListener('change', () => {
    what.hours = Number(ends.value);
    soon(0);
  });
  key.addEventListener('change', async () => {
    what.key = key.checked;
    if (!what.key && live()?.key) news((await call('less', { key: false })).now ?? null); // off counts at once
    drawPeople();
    soon(0);
  });
  async function press(path, body, after) {
    busy = true;
    foot();
    const r = await call(path, body);
    busy = false;
    foot();
    if (!r.ok) {
      if (r.changed) soon(0);
      return wrong(r.error || 'That didn’t work. Try again in a moment.');
    }
    news(r.now ?? null);
    await after?.(r);
    drawPeople();
    foot();
    if (r.failed?.length) wrong(r.failed.join(' '));
    if (document.activeElement === document.body) go.focus(); // the pressed button was off meanwhile
  }
  const start = () => press('start', { what, stamp: seen.stamp }, lead),
    end = () => press('stop', {}),
    /** The page itself, as a friend gets it. The tab is opened with the press, or the browser would hold it back. */
    preview = () => {
      const tab = window.open('about:blank', '_blank');
      return press('preview', { what }, async (r) => {
        await lead();
        if (!tab) return;
        tab.opener = null;
        tab.location.replace(r.link);
      }).then(() => {
        if (tab && said.classList.contains('bad')) tab.close();
      });
    };
  // Looks every 3 seconds at who came or went, and draws it if the window doesn't show it yet: the page may have heard of it another way.
  const looking = setInterval(async () => {
    if (busy || document.hidden) return;
    if (now()) await ask();
    if (busy || !dialog.isConnected || (watchers() === drawn && (!seen || drawn === footed))) return;
    drawPeople();
    if (seen) foot();
  }, 3000);
  dialog.addEventListener('close', () => {
    clearTimeout(timer);
    clearInterval(looking);
    turn++;
    fadeAway(dialog);
  });
  document.body.append(dialog);
  showWindow(dialog);
  look();
}
