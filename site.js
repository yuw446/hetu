// The docs site's own script: search, the menu on a phone, light or dark, copying code, and which heading is in view.
{
  const $ = (id) => document.getElementById(id),
    root = document.documentElement;
  const make = (tag, props = {}, ...kids) => {
    const n = Object.assign(document.createElement(tag), props);
    n.append(...kids);
    return n;
  };
  const COPY =
      '<svg viewBox="0 0 24 24"><rect x="9" y="9" width="10" height="10" rx="2"/><path d="M15 9V7a2 2 0 0 0-2-2H7a2 2 0 0 0-2 2v6a2 2 0 0 0 2 2h2"/></svg>',
    DONE = '<svg viewBox="0 0 24 24"><path d="m5 13 4 4L19 7"/></svg>';

  /** What a page needs once it's there: a copy button on each piece of code, and the list of headings that follows along. */
  let spy = null;
  function dress() {
    for (const pre of document.querySelectorAll('main pre')) {
      const button = make('button', { className: 'icon copy', type: 'button', innerHTML: COPY });
      button.setAttribute('aria-label', 'Copy');
      button.addEventListener('click', async () => {
        try {
          await navigator.clipboard.writeText(pre.textContent);
          button.innerHTML = DONE;
          button.setAttribute('aria-label', 'Copied');
          setTimeout(() => {
            button.innerHTML = COPY;
            button.setAttribute('aria-label', 'Copy');
          }, 1500);
        } catch {
          getSelection().selectAllChildren(pre);
        }
      });
      const box = make('div', { className: 'code' });
      pre.replaceWith(box);
      box.append(pre, button);
    }
    carousel();
    spy?.disconnect();
    const rows = new Map([...document.querySelectorAll('.toc a')].map((a) => [decodeURIComponent(a.hash.slice(1)), a]));
    if (!rows.size) return;
    spy = new IntersectionObserver(
      (seen) => {
        const first = seen.find((e) => e.isIntersecting);
        if (!first) return;
        for (const a of rows.values()) a.classList.remove('now');
        rows.get(first.target.id)?.classList.add('now');
      },
      { rootMargin: '-64px 0px -70% 0px' },
    );
    for (const h of document.querySelectorAll('main h2, main h3')) if (rows.has(h.id)) spy.observe(h);
  }

  /** The buttons over the example boards: one for each by name, and two to step. Swiping and the arrow keys work without them. */
  function carousel() {
    const box = document.querySelector('.shows'),
      list = box?.querySelector('ul');
    if (!list) return;
    const slides = [...list.children],
      bar = make('div', { className: 'shows-bar' });
    let now = 0;
    const go = (n) => list.scrollTo({ left: slides[(n + slides.length) % slides.length].offsetLeft - list.offsetLeft });
    const names = slides.map((s, i) =>
      make('button', { type: 'button', textContent: s.dataset.name, onclick: () => go(i) }),
    );
    const step = (label, by, d) => {
      const b = make('button', { type: 'button', className: 'step', onclick: () => go(now + by) });
      b.innerHTML = `<svg viewBox="0 0 24 24"><path d="${d}"/></svg>`;
      b.setAttribute('aria-label', label);
      return b;
    };
    const mark = (n) => {
      now = n;
      names.forEach((b, i) => (i === n ? b.setAttribute('aria-current', 'true') : b.removeAttribute('aria-current')));
    };
    bar.append(
      ...names,
      make('span', { className: 'steps' }, step('Previous', -1, 'm14 6-6 6 6 6'), step('Next', 1, 'm10 6 6 6-6 6')),
    );
    box.prepend(bar);
    mark(0);
    const seen = new IntersectionObserver(
      (all) => all.forEach((e) => e.isIntersecting && mark(slides.indexOf(e.target))),
      { root: list, threshold: 0.6 },
    );
    for (const s of slides) seen.observe(s);
  }

  // Light or dark, kept in this browser.
  $('theme').addEventListener('click', () => {
    const dark = root.dataset.theme
      ? root.dataset.theme === 'dark'
      : matchMedia('(prefers-color-scheme: dark)').matches;
    root.dataset.theme = dark ? 'light' : 'dark';
    try {
      localStorage.setItem('hetu-docs-theme', root.dataset.theme);
    } catch {}
  });

  // The menu, on a small screen.
  const menu = (open) => {
    $('side').classList.toggle('open', open);
    $('menu').setAttribute('aria-expanded', String(open));
    document.body.style.overflow = open ? 'hidden' : '';
  };
  $('menu').addEventListener('click', () => menu(!$('side').classList.contains('open')));

  // Search. The list of all parts is fetched at the first use.
  let at = 0;
  const load = () =>
    window.FOUND
      ? Promise.resolve()
      : new Promise((done, failed) =>
          document.head.append(make('script', { src: 'found.js', onload: done, onerror: failed })),
        );
  const low = (s) => s.normalize('NFKD').toLowerCase().replaceAll('’', "'");
  function find(typed) {
    const words = low(typed).split(/\s+/).filter(Boolean);
    if (!words.length) return [];
    return window.FOUND.map((p) => {
      const title = low(p.t),
        head = low(p.h),
        text = low(p.x);
      if (!words.every((w) => title.includes(w) || head.includes(w) || text.includes(w))) return null;
      let score = 1;
      for (const w of words)
        score +=
          (head.startsWith(w) ? 14 : head.includes(w) ? 8 : 0) +
          (title.startsWith(w) ? (p.h ? 4 : 16) : title.includes(w) ? (p.h ? 2 : 10) : 0) +
          Math.min(3, text.split(w).length - 1);
      // The pages for people come before those for whoever writes cards, when both fit as well.
      if (/^(Get started|Use Hetu|Self-host|Reference)$/.test(p.s)) score *= 1.4;
      return { p, score };
    })
      .filter(Boolean)
      .sort((a, b) => b.score - a.score)
      .slice(0, 12)
      .map((x) => x.p);
  }
  /** Text with the words that were looked for marked, from a little before the first. */
  function marked(text, typed) {
    const words = low(typed).split(/\s+/).filter(Boolean),
      flat = text.toLowerCase(),
      first = Math.min(...words.map((w) => flat.indexOf(w)).filter((i) => i >= 0), text.length);
    const from = first > 60 && first < text.length ? text.lastIndexOf(' ', first - 40) + 1 : 0,
      piece = `${from ? '… ' : ''}${text.slice(from, from + 190)}`;
    const node = make('span');
    const rule = new RegExp(`(${words.map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|')})`, 'gi');
    piece.split(rule).forEach((t, i) => node.append(i % 2 ? make('mark', {}, t) : t));
    return node;
  }
  const point = (n) => {
    const all = [...$('hits').querySelectorAll('a')];
    if (!all.length) return;
    at = (n + all.length) % all.length;
    all.forEach((a, i) => a.classList.toggle('on', i === at));
    all[at].scrollIntoView({ block: 'nearest' });
  };
  function show() {
    const typed = $('words').value.trim(),
      hits = window.FOUND ? find(typed) : [];
    $('hits').replaceChildren(
      ...hits.map((p) =>
        make(
          'li',
          {},
          make(
            'a',
            { href: p.u },
            make('b', {}, p.h || p.t),
            ' ',
            make('small', {}, p.h ? p.t : p.s),
            marked(p.x, typed),
          ),
        ),
      ),
      ...(typed && !hits.length
        ? [make('li', { className: 'none' }, window.FOUND ? `Nothing found for “${typed}”.` : 'Loading…')]
        : []),
    );
    point(0);
  }
  const open = () => {
    if ($('search').open) return;
    menu(false);
    $('search').showModal();
    $('words').select();
    load().then(show, () => {
      $('hits').replaceChildren(make('li', { className: 'none' }, 'The search couldn’t load. Try again.'));
    });
  };
  $('find').addEventListener('click', open);
  $('shut').addEventListener('click', () => $('search').close());
  $('search').addEventListener('click', (e) => {
    if (e.target === $('search') || e.target.closest('#hits a')) $('search').close();
  });
  $('words').addEventListener('input', show);
  $('words').addEventListener('keydown', (e) => {
    if (e.isComposing) return;
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      point(at + (e.key === 'ArrowDown' ? 1 : -1));
    } else if (e.key === 'Enter') $('hits').querySelector('a.on')?.click();
  });
  addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && !$('search').open) menu(false);
    const slash = e.key === '/' && !e.metaKey && !e.ctrlKey && !e.altKey && !e.target.closest('input, textarea');
    if (slash || ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k')) {
      e.preventDefault();
      open();
    }
  });

  // All pages in one file: what's after the # says which is shown, and where in it.
  if (window.PAGES) {
    let now = 'index';
    const go = () => {
      const want = decodeURIComponent(location.hash.slice(1)),
        id = window.PAGES[want.split('--')[0]] ? want.split('--')[0] : want && want !== 'main' ? now : 'index';
      if (id !== now) {
        now = id;
        $('page').innerHTML = window.PAGES[id].html;
        document.body.classList.toggle('at-home', id === 'index');
        document.title = id === 'index' ? 'Hetu 河图' : `${window.PAGES[id].title} · Hetu docs`;
        for (const a of $('side').querySelectorAll('a')) {
          const on = a.getAttribute('href') === `#${id}`;
          if (on) {
            a.setAttribute('aria-current', 'page');
            a.closest('details').open = true;
          } else a.removeAttribute('aria-current');
        }
        dress();
      }
      menu(false);
      const part = want.includes('--') && $(want);
      if (part) part.scrollIntoView();
      else scrollTo(0, 0);
    };
    addEventListener('hashchange', go);
    dress();
    go();
  } else {
    dress();
    $('side').querySelector('[aria-current]')?.scrollIntoView({ block: 'nearest' });
  }
}
