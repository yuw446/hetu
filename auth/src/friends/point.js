/* global ABOUT, CARDS */
/* On a friend's page, after follow.js: they press one of the cards, and its owner is asked to come and look at it (pointing.js). */
(() => {
  if (!ABOUT.points) return;
  const bar = document.getElementById('point'),
    stage = document.querySelector('main'),
    name = ABOUT.by || 'your friend',
    Name = ABOUT.by || 'Your friend',
    SAID = {
      went: `${Name} went to look`,
      'not now': `${Name} can’t look just now`,
      gone: 'That card isn’t there any more',
    },
    STAYS = 6000;
  let timer = 0,
    over = false,
    covers = [],
    was = null; // what couldn't be pressed before, to have it so again
  const el = (tag, more = {}, ...inside) => {
    const n = Object.assign(document.createElement(tag), more);
    n.append(...inside);
    return n;
  };
  const button = (text, onclick, className = '') =>
    el('button', { type: 'button', textContent: text, onclick, className });
  const says = (text, role = 'status') => {
    const p = el('p', { textContent: text });
    p.setAttribute('role', role);
    return p;
  };
  /** Over each card a button, as large as the card, while one is to be chosen. */
  function choosing(on) {
    for (const [cover, rest] of covers) {
      cover.remove();
      for (const n of rest) n.inert = false;
    }
    covers = [];
    if (!on) {
      if (was !== null) dispatchEvent(new Event('hetu:chosen')); // follow.js has the rest still again
      was = null;
      return;
    }
    was = stage.inert;
    stage.inert = false;
    covers = CARDS.filter((c) => !c.pane.hidden).map((c) => {
      const rest = [...c.pane.children],
        cover = button('', () => ask(c), 'cover');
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
    bar.replaceChildren(...inside);
    bar.hidden = false;
  }
  function rest() {
    choosing(false);
    bar.onsubmit = null;
    show(button(`Ask ${name} to look`, choose, 'ask'));
  }
  function choose() {
    choosing(true);
    show(says(`Press the card ${name} should look at`), button('Cancel', rest));
  }
  function ask(c) {
    choosing(false);
    const words = el('input', {
        type: 'text',
        maxLength: 80,
        placeholder: 'Why? You can leave this empty',
        autocomplete: 'off',
      }),
      send = el('button', { textContent: 'Ask', className: 'press' });
    words.setAttribute('aria-label', `Why ${name} should look at ${c.name}`);
    bar.onsubmit = async (e) => {
      e.preventDefault();
      send.disabled = true;
      const r = await fetch('point', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ card: c.id, why: words.value }),
      }).then(
        async (x) => ({ ok: x.ok, ...(await x.json().catch(() => ({}))) }),
        () => ({ error: 'This page can’t reach Hetu. Are you offline?' }),
      );
      done(r.ok ? `${Name} was asked to look at “${c.name}”` : r.error || 'That didn’t work. Try again.');
    };
    show(says(`“${c.name}”`), words, button('Cancel', rest), send);
    words.focus();
  }
  function done(text) {
    bar.onsubmit = null;
    show(says(text));
    timer = setTimeout(rest, STAYS);
  }
  addEventListener('hetu:asked', (e) => {
    if (SAID[e.detail] && !covers.length && !bar.querySelector('input')) done(SAID[e.detail]);
  });
  addEventListener('hetu:over', () => {
    over = true;
    choosing(false);
    clearTimeout(timer);
    bar.hidden = true;
  });
  addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && (covers.length || bar.querySelector('input'))) rest();
  });
  // Another way to look starts the cards anew, so a choice under way is over.
  document.querySelector('.mode').addEventListener('click', rest);
  rest();
})();
