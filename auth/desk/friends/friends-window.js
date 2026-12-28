// "Share live…": who may watch, for how long, and which cards they see, with all that goes along. Starting it asks for a fresh check. Taking away and stopping never do.
import { fadeAway } from '../shared/fading.js';
import { showWindow } from '../shared/typing.js';
import { makeCardList } from './card-list.js';
import { didOf } from './did.js';
import { ANYONE, linkPanel } from './friend-link.js';
import { makePicks } from './watch-picks.js';
import { makeStaying } from './staying.js';
import { makeWays } from './ways.js';

const HOURS = [
  [1, 'In 1 hour'],
  [2, 'In 2 hours'],
  [8, 'In 8 hours'],
  [24, 'In a day'],
];
const clock = (ms) => new Date(ms).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });

/** board, behind, cards: what it was opened from. named(id): a board's name. visit(id, again): go to a board, and open its window. now(): how it stands. stays(): the boards that stay shared. news(x, stays): how it stands has changed. lead(): this page is shown. call(path, body): ask Hetu. ask(): hear anew how it stands. */
export function openFriends(h, { board, behind, cards, named: nameOf, visit, now, stays, news, lead, call, ask }) {
  const { el, fill, iconButton } = h;
  const what = { board, ...(behind ? { behind } : {}), ...(cards ? { cards } : {}) };
  let seen = null, // the last look
    turn = 0,
    timer = 0,
    busy = false,
    late = false; // something was changed since the last look, so its go-ahead no longer counts
  const unfolded = new Set(); // whose changes are open
  const live = () => {
    if (what.stays) return stay.live();
    const x = now();
    return x && !x.preview && x.board === board ? x : null;
  };
  /** Another board that's live now. Only one can be, so starting this one ends it. */
  const other = () => {
    const x = now();
    return x && !x.preview && x.board !== board && !what.stays ? x : null;
  };
  const heard = (r) => news(r.now ?? null, r.stays);
  /** Take something of what's shared away. It counts at once. */
  const less = async (body) => {
    const on = live(),
      r = what.stays
        ? await call('stay', { share: on.id, do: body.person ? 'off' : 'less', ...body })
        : await call('less', body);
    if (r.ok) return heard(r);
    wrong(r.error || 'That didn’t work. Try again in a moment.');
  };
  const stay = makeStaying({
    ...{ el, fill, iconButton, board, what, all: stays, named: nameOf },
    press: (body) => press('stay', body),
    visit: (id) => (dialog.close(), visit(id, true)),
  });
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
      list: 'show-known',
      placeholder: 'friend@example.com',
    }),
    known = el('datalist', { id: 'show-known' }),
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
      ...{ el, board, what, stays: stay.about },
      chosen: (on) => chooseWay(on),
      levels: () => ({ people: seen?.people, chosen: seen?.chosen.levels }),
      told: (is) => ((seen.people = is), drawPeople()),
      soon: (ms) => soon(ms),
      wrong: (t) => wrong(t),
    }),
    key = el('input', { type: 'checkbox' }),
    list = makeCardList({
      ...{ el, fill, what, behind, cards },
      seen: () => seen,
      live: () => live(),
      less: (body) => less(body),
      soon: (ms) => soon(ms),
    }),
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
  who.row.append(el('div', { class: 'show-add' }, who.input, known, add), people, open, links.el);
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
          el('div', { class: 'site-at show-line' }, el('label', { for: 'show-ends' }, 'Ends'), ends),
          ...picks.rows,
          ways.about,
          stay.others,
        ),
        el('div', { class: 'site-goes' }, list.el),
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
    if (!on || stays().some((x) => x.board === board)) turnTo(on);
    // A note is there to be written in together. Each has its tick still.
    if (on) what.writes = seen?.cards.filter((c) => c.on && c.note).map((c) => c.id) || [];
    drawWay();
    drawPeople();
    soon(0);
  }
  /** To what stays shared, or back to a show: another list of people and cards, so all of it is asked anew. */
  function turnTo(on) {
    if (!!what.stays === on) return;
    what.stays = on;
    if (!stays().some((x) => x.board === board)) return;
    for (const k of ['cards', 'writes', 'saved', 'people', 'levels', 'title', 'by', 'key']) delete what[k];
    seen = null;
  }
  const wrong = (t) => {
    said.textContent = t;
    said.classList.add('bad');
  };
  /** Which board is live, when it isn't the one they'd think: another than this window's, or this one while they're on another. */
  function drawNote() {
    const was = other(),
      away = !what.stays && now()?.board === board && h.board()?.id !== board;
    const lacks = !was && stay.lacks(what.stays ? live() : null);
    note.hidden = !was && !away && !lacks;
    if (note.hidden) return fill(note);
    if (lacks) return fill(note, el('p', {}, el('b', {}, lacks[0]), ' ', lacks[1]));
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
      (what.stays
        ? stay.foot(on)
        : on
          ? `${on.watching ? `${on.watching} watching` : 'Nobody is watching yet'}. It ends at ${clock(on.until)}. ${what.together ? 'New ticks' : 'Changes'} reach them when you press Update.`
          : `Nobody sees ${other() ? 'this board' : 'anything'} yet.`);
    stop.hidden = !on;
    stop.textContent = what.stays ? 'End sharing' : 'Stop showing';
    go.textContent = on ? 'Update' : what.stays ? 'Share' : other() ? 'Show this instead' : 'Show live';
    try_.disabled = busy || late || !seen?.stamp || !!on;
    try_.hidden = !!on || !!other(); // it would open what's live, not this
    go.disabled = busy || late || !seen?.stamp || !((what.people || []).length || what.key);
  }
  /** Who is watching now, and as the list and the foot last showed it. */
  const watchers = () =>
    JSON.stringify([live()?.people, live()?.key, now()?.watching, now()?.board, now()?.preview, stays()]);
  let drawn = '',
    footed = '';
  function drawPeople() {
    drawn = watchers();
    drawNote();
    stay.draw();
    stay.ends(ends);
    open.hidden = links.el.hidden = !!what.stays;
    const on = live(),
      inside = new Map((on?.people || []).map((x) => [x.who, x.watching])),
      having = [...(on?.key ? [ANYONE] : []), ...inside.keys()];
    const shown = what.stays ? '' : links.about(having);
    /** With more than one link to show, each has a button for its own. */
    const linkOf = (x, label) =>
      !what.stays && having.length > 1 && having.includes(x)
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
              ? el('small', {}, what.stays ? ' is here' : ' is watching')
              : on && !inside.has(x)
                ? el('small', {}, ' gets in after Update')
                : null,
          ),
          what.together ? ways.levelOf(x, inside.has(x)) : null,
          linkOf(x, `Show the link for ${x}`),
          iconButton('close', `Take ${x} off`, async () => {
            what.people = what.people.filter((y) => y !== x);
            if (inside.has(x)) await less({ person: x });
            drawPeople();
            soon();
          }),
        ),
        didOf(h, {
          ...{ who: x, all: live()?.did || [], panes: h.board()?.layout.panes || [], open: unfolded.has(x) },
          toggled: (on) => unfolded[on ? 'add' : 'delete'](x),
          back: (n) => (what.stays ? doing(x, 'back', n) : press('back', { person: x, n })),
          keep: what.stays ? () => doing(x, 'keep') : null,
        }),
      ]),
    );
  }
  const doing = (person, act, n = 0) => press('stay', { share: live().id, do: act, person, n });
  function addWho() {
    const x = who.input.value.trim().toLowerCase();
    if (!x) return;
    if (!who.input.checkValidity()) return wrong(`“${x}” isn’t an email address.`);
    what.people = [...new Set([...(what.people || []), x])];
    who.input.value = '';
    drawPeople();
    soon();
  }
  async function look() {
    const mine = ++turn,
      r = await call('look', { what });
    if (mine !== turn || !dialog.isConnected) return;
    late = false;
    if (!r.ok) {
      seen = null;
      foot();
      return wrong(r.error || 'That didn’t work. Try again in a moment.');
    }
    const first = !seen;
    seen = r;
    heard(r);
    if (first) {
      what.stays = r.chosen.stays;
      by.input.value = r.by;
      title.input.value = r.title;
      if (!what.stays) ends.value = String(r.chosen.hours);
      fill(known, ...(r.known || []).map((x) => el('option', { value: x })));
      if (live()?.news) call('stay', { share: live().id, do: 'looked' });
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
      wishes: r.chosen.wishes,
      together: r.chosen.together,
      key: r.chosen.key,
      pointers: r.chosen.pointers,
    });
    drawPeople();
    list.draw();
    foot();
  }
  function soon(wait = 300) {
    turn++;
    late = true;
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
    what.stays = stay.chosen(ends);
    if (what.stays) what.key = false;
    else what.hours = Number(ends.value);
    drawWay();
    drawPeople();
    soon(0);
  });
  key.addEventListener('change', async () => {
    what.key = key.checked;
    if (!what.key && live()?.key) await less({ key: false }); // off counts at once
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
    heard(r);
    await after?.(r);
    drawPeople();
    foot();
    if (r.failed?.length) wrong(r.failed.join(' '));
    if (document.activeElement === document.body) go.focus(); // the pressed button was off meanwhile
  }
  const start = () => press('start', { what, stamp: seen.stamp }, what.stays ? null : lead),
    end = () => (what.stays ? press('stay', { share: live().id, do: 'end' }) : press('stop', {})),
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
    if (now() || stays().length) await ask();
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
