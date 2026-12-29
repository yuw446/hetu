/* global ABOUT, CARDS, by, came, post, give, gave, stage, into, say, notes, moves, meet, led:writable */
/* A friend's page, on top of the player of a website (../site/board.js): it follows what its owner's cards hear and save, or plays with a copy of its own.
   Nothing a friend does here is sent anywhere, but for where they point while they follow and a name they type (meet.js), a card they ask their owner to look at or leave a request on (point.js) and what they write in a note (write.js). */
(() => {
  const at = (id) => document.getElementById(id),
    name = ABOUT.by || 'your friend',
    SETTLES = 700, // ms without a new save until a card takes over what its owner's has saved
    DRAWN = 500, // ms a card that starts anew gets before it's shown
    STAYS = 250; // ms the owner has the same cards in sight before the view goes there: while they move past others it waits
  let now = { all: {}, held: [], gone: [], here: false, seen: [], hand: null, holds: [], watching: 0, pointers: true },
    ended = false,
    away = false, // the friend moved the board while following, and stays where they went
    going = 0,
    live = null;
  led = true;
  const known = (c) => now.all[c.id] || {};
  const startsWith = (c) => ('saved' in known(c) ? known(c).saved : c.first);

  // ---------- one card ----------
  const worded = (m) => ('text' in m ? { ...m, parts: (m.parts || [m.text]).map((text) => ({ title: '', text })) } : m);
  /** All its owner's card has heard, for one that just started. A copy hears by its own cords, and from its owner's only what no card here gives it. */
  function catchUp(c) {
    for (const [inlet, m] of Object.entries(known(c).hears || {}))
      if (led || !into(c.id, inlet).length) post(c, { in: inlet, ...worded(m) });
    if (led && known(c).live) post(c, { live: known(c).live });
  }
  /** Start its page anew with what's saved now. The old one stays in sight until the new one has drawn. */
  function restart(c, calmly = false) {
    clearTimeout(c.soon);
    c.drawn = null;
    c.soon = 0;
    c.saved = startsWith(c);
    c.shows = JSON.stringify(c.saved ?? null);
    if (!c.frame) return;
    // While one starts out of sight, the one before it is what's seen, and it goes on with what it hears.
    if (c.before) {
      c.wire?.close();
      c.frame.remove();
    } else c.before = { frame: c.frame, wire: c.wire };
    const old = c.before,
      fresh = old.frame.cloneNode();
    c.wire = null;
    c.frame = fresh;
    const ends = () => {
      old.wire?.close();
      old.frame.remove();
      c.before = null;
    };
    old.frame.after(fresh);
    if (!calmly) return ends();
    if (old.wire) old.wire.onmessage = null;
    fresh.classList.add('coming');
    c.drawn = () =>
      setTimeout(() => {
        if (c.frame !== fresh) return;
        ends();
        fresh.classList.remove('coming');
      }, DRAWN);
  }
  /** To the card, and to the one that's still seen in its place. */
  function tellBoth(c, m) {
    post(c, m);
    c.before?.wire?.postMessage(m);
  }
  function saved(c) {
    if (!led || !c.frame) return;
    clearTimeout(c.soon);
    if (JSON.stringify(startsWith(c) ?? null) !== c.shows) c.soon = setTimeout(() => restart(c, true), SETTLES);
  }
  function slide(c, value) {
    const range = c.pane.querySelector('input');
    c.value = value;
    if (range) range.value = value;
  }

  // ---------- where the owner is ----------
  /** Go where the owner is, once they stay there. atOnce: without the wait and the way. */
  function look(atOnce = false) {
    point();
    if (!led || away || notes.writing()) return; // what's typed in stays where it is
    const near = stage.clientWidth < 720 && now.hand ? [now.hand.card] : now.seen,
      cards = CARDS.filter((c) => near.includes(c.id) && !c.pane.hidden),
      key = cards.map((c) => c.id).join();
    if (!cards.length || key === look.was) return;
    look.was = key;
    clearTimeout(going);
    if (atOnce) return moves.to(cards, true);
    going = setTimeout(() => led && !away && moves.to(cards), STAYS);
  }
  function stray(yes) {
    away = yes && led;
    clearTimeout(going);
    at('back').hidden = !away;
    look.was = '';
  }
  function point() {
    meet.owner(led && now.here && now.hand?.x !== null ? now.hand : null, name);
  }

  // ---------- the page ----------
  function words(why = '') {
    if (why) return void (at('said').textContent = why);
    const others = now.watching > 1 ? ` · ${now.watching} are watching` : '';
    at('said').textContent = ended
      ? 'It has ended.'
      : !led
        ? 'This copy is yours. Nothing you try here reaches anyone.'
        : `${now.here ? `You see what ${name} does, live${meet.on() ? ', and the others see where you point' : ''}` : `${name} isn’t here just now`}${others}`;
  }
  /** The board can be moved while following. What's on it is only to look at, but for the notes, to read on or to write in. */
  function still() {
    if (document.querySelector('.cover')) return; // a card is being chosen (point.js)
    for (const c of CARDS)
      for (const n of c.pane.children) n.inert = led && ![c.page, c.own, c.foot, c.view].includes(n);
  }
  addEventListener('hetu:chosen', still);
  function mode(following) {
    led = following;
    document.body.classList.toggle('led', following);
    still();
    at('follow').setAttribute('aria-pressed', String(following));
    at('alone').setAttribute('aria-pressed', String(!following));
    at('again').hidden = following;
    meet.mode(following);
    stray(false);
    copy();
    look(true);
    point();
    words();
  }
  /** All cards as their owner has them now. */
  function copy(gently = false) {
    gave.clear();
    for (const c of CARDS) {
      if (c.kind === 'made') {
        // One that has the same saved needs no new start
        if (gently && JSON.stringify(startsWith(c) ?? null) === c.shows) catchUp(c);
        else restart(c);
      }
      if (c.kind === 'note') {
        c.words.value = notes.plain(c);
        if (!led) say(c);
      }
      if (c.result) came.says(c);
      if (c.kind === 'slider') {
        slide(c, known(c).value ?? c.start);
        if (!led) give(c.id, 'level', c.value);
      }
    }
  }
  function without() {
    for (const c of CARDS) {
      c.pane.hidden = now.gone.includes(c.id);
      c.pane.classList.toggle('held', now.held.includes(c.id));
    }
  }
  function news(m) {
    for (const what of ['talks', 'asked', 'wished', 'wishes'])
      if (what in m) dispatchEvent(new CustomEvent(`hetu:${what}`, { detail: m[what] }));
    if (m.end) {
      ended = true;
      dispatchEvent(new Event('hetu:over'));
      notes.end();
      live.close();
      if (led) stage.classList.add('over');
      return words();
    }
    if (m.again || (m.turn && m.turn !== ABOUT.turn)) return location.reload();
    if (m.shown) came.news(m.shown);
    if (m.notes) notes.news(m.notes);
    if ('pointers' in m) meet.allow(m.pointers);
    if (m.all) {
      meet.anew();
      now = { ...now, ...m };
      without();
      if (led) copy(true);
    }
    for (const [id, x] of Object.entries(m.cards || {})) {
      const c = by.get(id),
        had = known(c || {});
      if (!c) continue;
      now.all[id] = { ...had, ...x, hears: { ...had.hears, ...x.hears } };
      if (!led) continue;
      if (c.kind === 'slider' && 'value' in x) slide(c, x.value);
      for (const [inlet, v] of Object.entries(x.hears || {})) tellBoth(c, { in: inlet, ...worded(v) });
      if (x.live) tellBoth(c, { live: x.live });
      if ('saved' in x) saved(c);
    }
    if (led) for (const [id, inlet, v] of m.events || []) tellBoth(by.get(id), { in: inlet, ...v });
    for (const k of ['here', 'seen', 'hand', 'holds', 'watching']) if (k in m) now[k] = m[k];
    if (m.held && !m.all) {
      for (const id of m.held) if (!now.held.includes(id)) delete now.all[id];
      const fresh = m.held.filter((id) => !now.held.includes(id));
      now.held = m.held;
      for (const id of fresh) {
        by.get(id).first = null;
        restart(by.get(id));
      }
      without();
    }
    if (m.gone && !m.all) {
      now.gone = m.gone;
      for (const id of m.gone) for (const x of [by.get(id), by.get(id)?.before]) x?.frame?.remove();
      without();
    }
    look(!!m.all);
    if (m.hands) meet.others(m.hands);
    meet.hold(now.holds, now.here ? name : '');
    if (m.gone || m.all) meet.again();
    words();
  }

  for (const c of CARDS) {
    c.first = c.saved ?? null;
    c.start = c.value;
    c.joined = () => {
      catchUp(c);
      c.drawn?.();
      c.drawn = null;
    };
  }
  document.title = at('title').textContent = ABOUT.title;
  at('follow').textContent = `Follow ${name}`;
  document.querySelector('.mode').hidden = !ABOUT.copy;
  at('follow').addEventListener('click', () => led || mode(true));
  at('alone').addEventListener('click', () => led && mode(false));
  // "Start over" begins the copy anew here, where the website's loads its page again.
  document.addEventListener(
    'click',
    (e) => {
      if (!e.target.closest('#again')) return;
      e.stopPropagation();
      copy();
    },
    true,
  );
  moves.strayed = () => led && !away && stray(true);
  moves.drawn = () => meet.moved();
  at('back').textContent = `Back to ${name}`;
  at('back').addEventListener('click', () => {
    stray(false);
    look();
  });
  addEventListener('resize', () => {
    if (away) return;
    look.was = '';
    look(true);
  });
  document.body.classList.remove('waiting');
  mode(true);
  function listen() {
    live = new EventSource('live');
    live.onmessage = (e) => news(JSON.parse(e.data));
    // Cut off for a moment, the browser comes back by itself. Refused, it's asked why, and tried again in a while.
    live.onerror = async () => {
      if (ended || live.readyState !== EventSource.CLOSED) return;
      const r = await fetch('me').then(
        (x) => x.json(),
        () => null,
      );
      if (r && !r.in) return news({ end: true });
      now.here = false;
      words(r?.full);
      setTimeout(listen, 10_000);
    };
  }
  listen();
})();
