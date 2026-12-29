/* global ABOUT, CARDS, POINT_ICONS */
/* On a friend's page, after follow.js: they press one of the cards, and its owner is asked to come and look at it, or gets a request for it (pointing.js). Once
   the owner comments on a request, they can answer here. */
(() => {
  if (!ABOUT.points && !ABOUT.wishes) return;
  const bar = document.getElementById('point'),
    name = ABOUT.by || 'your friend',
    Name = ABOUT.by || 'Your friend',
    SAID = {
      went: `${Name} went to look`,
      'not now': `${Name} can’t look just now`,
      gone: 'That card isn’t there any more',
      taken: `${Name} accepted your request`,
      granted: 'Your request is done',
      declined: `${Name} declined your request`,
    },
    LONGEST = 300, // of a request and of a reply, as in visitor-wishes.js and request-talk.js
    read = new Map(), // a request → how many comments they saw
    replies = new Map(), // a request → a reply not sent yet
    STAYS = 6000;
  let timer = 0,
    over = false,
    wishes = ABOUT.wishes,
    news = '', // heard while something was being written
    draft = '',
    talks = [], // their requests that the owner commented on: [{ id, card, words, notes }]
    talking = null, // the one that's open: { id, redraw }
    covers = [];
  const el = (tag, more = {}, ...inside) => {
    const n = Object.assign(document.createElement(tag), more);
    n.append(...inside);
    return n;
  };
  const button = (text, onclick, className = '') =>
    el('button', { type: 'button', textContent: text, onclick, className });
  const drawn = (what) => {
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg'),
      path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('aria-hidden', 'true');
    path.setAttribute('d', POINT_ICONS[what]);
    svg.append(path);
    return svg;
  };
  const says = (text, role = 'status') => {
    const p = el('p', { textContent: text });
    p.setAttribute('role', role);
    return p;
  };
  /** Over each card a button, as large as the card, while one is to be chosen. */
  function choosing(then) {
    for (const [cover, rest] of covers) {
      cover.remove();
      for (const n of rest) n.inert = false;
    }
    if (covers.length) dispatchEvent(new Event('hetu:chosen')); // follow.js has the rest still again
    covers = [];
    if (!then) return;
    covers = CARDS.filter((c) => !c.pane.hidden).map((c) => {
      const rest = [...c.pane.children],
        cover = button('', () => then(c), 'cover');
      cover.setAttribute('aria-label', c.name);
      cover.addEventListener('pointerdown', (e) => e.stopPropagation());
      for (const n of rest) n.inert = true;
      c.pane.append(cover);
      return [cover, rest];
    });
  }
  function show(...inside) {
    if (over) return;
    clearTimeout(timer);
    talking = null;
    bar.className = '';
    bar.replaceChildren(...inside);
    bar.hidden = false;
  }
  function rest() {
    choosing(null);
    bar.onsubmit = null;
    if (news) {
      const text = news;
      news = '';
      return done(text);
    }
    const start = (what, text, long, go) => {
      const b = el(
        'button',
        { type: 'button', onclick: go, className: 'ask' },
        drawn(what),
        el('span', { textContent: text }),
      );
      b.setAttribute('aria-label', long);
      b.title = long;
      return b;
    };
    const all = [
      wishes && start('wish', 'Request', 'Leave a request', () => choose('Press the card your request is for', wish)),
      ABOUT.points &&
        start('look', 'Look here', `Ask ${name} to look`, () => choose(`Press the card ${name} should look at`, ask)),
      talks.length &&
        start('talk', 'Comments', `Comments on your requests${talks.some(fresh) ? ', with a new one' : ''}`, comments),
    ].filter(Boolean);
    if (talks.some(fresh)) all.at(-1).classList.add('fresh');
    show(...all);
    bar.className = 'rests';
    bar.hidden = !all.length;
  }
  function choose(text, then) {
    choosing(then);
    show(says(text), button('Cancel', rest));
  }
  /** Answers what's wrong, or ''. */
  const send = (path, body) =>
    fetch(path, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ ...body, show: ABOUT.show }),
    }).then(
      async (x) => (x.ok ? '' : (await x.json().catch(() => ({}))).error || 'That didn’t work. Try again.'),
      () => 'This page can’t reach Hetu. Are you offline?',
    );
  /** What they ask for on a card (a wish, in the code and the saved data). What's written stays until it's sent, also when it can't be just now. */
  function wish(c) {
    choosing(null);
    const words = el('textarea', {
        maxLength: LONGEST,
        rows: 3,
        value: draft,
        placeholder: 'What would you like changed or added?',
      }),
      note = el('small', { textContent: `${Name} reads it first, with your email address.` }),
      go = el('button', { textContent: 'Send', className: 'press' }),
      head = says(`A request for “${c.name}”`);
    note.setAttribute('role', 'status');
    words.setAttribute('aria-label', `Your request for ${c.name}`);
    words.oninput = () => (draft = words.value);
    head.prepend(drawn('wish'));
    bar.onsubmit = async (e) => {
      e.preventDefault();
      if (!words.value.trim()) return words.focus();
      go.disabled = true;
      const no = await send('wish', { card: c.id, words: words.value });
      go.disabled = false;
      if (!no) {
        draft = '';
        return done(`${Name} has your request`);
      }
      note.textContent = no;
      note.className = 'bad';
    };
    show(head, words, note, el('span', { className: 'foot' }, button('Cancel', rest), go));
    bar.className = 'writes';
    words.focus();
  }
  const theirs = (t) => t.notes.filter((n) => n.mine).length,
    fresh = (t) => theirs(t) > (read.get(t.id) || 0),
    named = (t) => CARDS.find((c) => c.id === t.card)?.name || 'a card';
  function comments() {
    if (!talks.length) return rest();
    if (talks.length === 1) return talk(talks[0]);
    show(
      says('Your requests'),
      ...talks.map((t) => {
        const b = button('', () => talk(t), 'one');
        b.append(el('b', { textContent: named(t) }), el('span', { textContent: t.words }));
        if (fresh(t)) b.classList.add('fresh');
        return b;
      }),
      el('span', { className: 'foot' }, button('Close', rest)),
    );
    bar.className = 'writes';
  }
  /** What the two say about one request, before the owner accepts or declines it. mine in a note is the owner's. */
  function talk(t) {
    const head = says(`Your request for “${named(t)}”`),
      list = el('ul'),
      words = el('textarea', { maxLength: LONGEST, rows: 1, placeholder: `Reply to ${name}` }),
      note = el('small'),
      go = el('button', { textContent: 'Send', className: 'press' });
    head.prepend(drawn('talk'));
    note.setAttribute('role', 'status');
    words.setAttribute('aria-label', `Reply to ${name}`);
    words.value = replies.get(t.id) || '';
    words.oninput = () => replies.set(t.id, words.value);
    const redraw = (now) => {
      read.set(now.id, theirs(now));
      list.replaceChildren(
        ...[{ words: now.words }, ...now.notes].map((n) =>
          el(
            'li',
            {},
            el(
              'span',
              {},
              el('b', { textContent: n.mine ? Name : 'You' }),
              n.at
                ? el('time', { textContent: new Date(n.at).toLocaleTimeString([], { timeStyle: 'short' }) })
                : 'Request',
            ),
            el('div', { textContent: n.words }),
          ),
        ),
      );
      list.scrollTop = list.scrollHeight;
    };
    bar.onsubmit = async (e) => {
      e.preventDefault();
      if (!words.value.trim()) return words.focus();
      go.disabled = true;
      const no = await send('wish', { request: t.id, words: words.value });
      go.disabled = false;
      note.textContent = no;
      note.className = 'bad';
      if (no) return;
      words.value = '';
      replies.delete(t.id);
    };
    show(head, list, words, note, el('span', { className: 'foot' }, button('Close', rest), go));
    bar.className = 'writes talks';
    talking = { id: t.id, redraw };
    redraw(t);
    words.focus();
  }
  function ask(c) {
    choosing(null);
    const words = el('input', {
        type: 'text',
        maxLength: 80,
        placeholder: 'Why? You can leave this empty',
        autocomplete: 'off',
      }),
      go = el('button', { textContent: 'Ask', className: 'press' });
    words.setAttribute('aria-label', `Why ${name} should look at ${c.name}`);
    bar.onsubmit = async (e) => {
      e.preventDefault();
      go.disabled = true;
      done((await send('point', { card: c.id, why: words.value })) || `${Name} was asked to look at “${c.name}”`);
    };
    show(says(`“${c.name}”`), words, button('Cancel', rest), go);
    words.focus();
  }
  function done(text) {
    bar.onsubmit = null;
    show(says(text));
    timer = setTimeout(rest, STAYS);
  }
  const busy = () => covers.length > 0 || !!bar.querySelector('input, textarea, .one');
  for (const type of ['hetu:asked', 'hetu:wished'])
    addEventListener(type, (e) => {
      if (!SAID[e.detail]) return;
      if (busy()) news = SAID[e.detail];
      else done(SAID[e.detail]);
    });
  addEventListener('hetu:talks', (e) => {
    talks = Array.isArray(e.detail) ? e.detail : [];
    if (talking) {
      const now = talks.find((t) => t.id === talking.id);
      if (now) talking.redraw(now);
      else rest(); // it was answered, which comes right after this
      return;
    }
    if (busy()) return;
    if (!talks.some(fresh)) return rest();
    bar.onsubmit = null;
    show(says(`${Name} commented on your request`), button('Read', comments, 'press'));
    timer = setTimeout(rest, 2 * STAYS);
  });
  addEventListener('hetu:wishes', (e) => {
    wishes = e.detail === true;
    if (!busy() || (bar.className === 'writes' && !talking)) rest();
  });
  addEventListener('hetu:over', () => {
    over = true;
    choosing(null);
    clearTimeout(timer);
    bar.hidden = true;
  });
  addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && busy()) rest();
  });
  // Another way to look starts the cards anew, so a choice under way is over.
  document.querySelector('.mode').addEventListener('click', rest);
  rest();
})();
