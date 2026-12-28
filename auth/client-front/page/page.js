// Draws what the app worked out (../page.go) and passes on what was pressed. It decides nothing: the app takes a press only if it's one of the rows it
// sent. Everything is put in as text, never as HTML, and the page can't reach any address.
'use strict';
(() => {
  const ICONS = /*icons*/ {};
  const $ = (id) => document.getElementById(id);
  const el = (tag, set = {}, ...inside) => {
    const n = document.createElement(tag);
    for (const [k, v] of Object.entries(set)) if (v != null && v !== false) n.setAttribute(k, v === true ? '' : v);
    n.append(...inside.filter((x) => x != null));
    return n;
  };
  const icon = (name) => {
    const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg'),
      p = document.createElementNS('http://www.w3.org/2000/svg', 'path');
    s.setAttribute('viewBox', '0 0 24 24');
    s.setAttribute('aria-hidden', 'true');
    p.setAttribute('d', ICONS[name] || '');
    s.append(p);
    return s;
  };

  let page = null,
    group = 'general',
    led = 0, // the last place the app sent it to
    shown = '';
  const open = new Set(), // what is unfolded, and which explanations are out
    waits = new Map(); // presses that aren't in what the app sent yet: do → the row as it was

  const send = (do_, value = -1) => {
    (window.chrome?.webview ?? window.webkit?.messageHandlers?.hetu ?? window.hetuTest).postMessage(
      JSON.stringify({ do: do_, value, n: page?.n ?? 0 }),
    );
  };
  const press = (e, do_, value) => {
    e.setAttribute('aria-busy', 'true');
    waits.set(
      do_,
      setTimeout(() => (waits.delete(do_), draw(true)), 20_000),
    );
    send(do_, value);
  };

  const what = (r) =>
    el('span', { class: 'what' }, r.title, r.note ? el('small', { class: r.warn ? 'warn' : null }, r.note) : null);
  const right = (r) => (r.right ? el('span', { class: 'right' }, r.right) : null);

  function tickBox(r, own) {
    const box = el('input', { type: 'checkbox', disabled: !r.do, 'aria-label': own ? r.title : null });
    box.checked = !!r.checked;
    box.dataset.do = r.do || '';
    box.addEventListener('change', () => {
      box.checked = !!r.checked; // it shows what is so. The app sends the page again once it's changed
      press(own ? box : box.closest('.row'), r.do);
    });
    if (own) box.addEventListener('click', (e) => e.stopPropagation());
    return box;
  }

  function row(r, path) {
    const key = `${path}/${r.title}`;
    if (r.inside?.length) {
      const d = el(
        'details',
        {},
        el(
          'summary',
          { class: 'row' },
          r.kind === 'tick' ? tickBox(r, true) : el('span', { class: 'lead fold' }, icon('into')),
          what(r),
          right(r),
          r.kind === 'tick' ? el('span', { class: 'lead fold' }, icon('into')) : null,
        ),
        el('div', { class: 'inside' }, ...r.inside.map((x) => row(x, key))),
      );
      d.open = open.has(key);
      d.dataset.key = key;
      d.addEventListener('toggle', () => (d.open ? open.add(key) : open.delete(key)));
      return d;
    }
    if (r.kind === 'tick') return el('label', { class: 'row' }, tickBox(r), what(r), right(r));
    if (r.kind === 'button') {
      const b = el('button', { type: 'button', class: 'row' }, el('span', { class: 'lead' }, icon(r.icon)), what(r));
      b.addEventListener('click', () => press(b, r.do));
      return b;
    }
    const lead = () => el('span', { class: 'lead' }, r.icon && !r.do ? icon(r.icon) : null);
    if (r.kind === 'number') {
      const n = el('input', { type: 'number', min: 0, max: 100000, step: 1, 'aria-label': r.title });
      n.value = r.value ?? 0;
      n.dataset.do = r.do;
      n.addEventListener('change', () => {
        if (!/^\d{1,6}$/.test(n.value)) return void (n.value = r.value ?? 0);
        press(n, r.do, Number(n.value));
      });
      return el('label', { class: 'row' }, lead(), what(r), n, el('span', { class: 'unit' }, r.unit));
    }
    if (r.kind === 'choice') {
      const s = el(
        'select',
        { 'aria-label': r.title },
        ...r.choices.map((c) => el('option', { value: c.do, selected: !!c.checked }, c.title)),
      );
      s.addEventListener('change', () => press(s, s.value));
      return el('label', { class: 'row' }, lead(), what(r), s);
    }
    const take = r.do
      ? el(
          'button',
          { type: 'button', class: 'icon', 'aria-label': `Remove ${r.title}`, title: 'Remove' },
          icon(r.icon),
        )
      : null;
    take?.addEventListener('click', () => press(take, r.do));
    return el('div', { class: 'row' }, lead(), what(r), right(r), take);
  }

  function part(p) {
    const key = `tip/${group}/${p.title}`,
      tip = p.tip ? el('p', { class: 'tip', hidden: !open.has(key) }, p.tip) : null;
    let info = null;
    if (tip) {
      info = el(
        'button',
        {
          type: 'button',
          class: 'info',
          'aria-label': `About ${p.title}`,
          'aria-expanded': String(!tip.hidden),
          title: p.tip,
        },
        icon('info'),
      );
      info.addEventListener('click', () => {
        tip.hidden = !tip.hidden;
        info.setAttribute('aria-expanded', String(!tip.hidden));
        if (tip.hidden) open.delete(key);
        else open.add(key);
      });
    }
    return el(
      'section',
      { 'aria-label': p.title },
      el('h2', {}, p.title, info),
      tip,
      ...p.rows.map((r) => row(r, `${group}/${p.title}`)),
    );
  }

  function draw(again) {
    const text = JSON.stringify([page.n, group]);
    if (text === shown && !again) return; // someone may be about to press something in it
    const typing = document.activeElement?.type === 'number' && document.activeElement;
    if (typing && !again && !typing.hasAttribute('aria-busy'))
      return void typing.addEventListener('blur', () => draw(), { once: true });
    shown = text;
    if (!page.groups.some((g) => g.id === group)) group = 'general';
    $('state').dataset.dot = page.dot;
    $('state').children[1].textContent = page.title;
    $('state').children[2].textContent = page.name;
    const focus = document.activeElement?.dataset?.do,
      main = $('rows'),
      top = main.scrollTop;
    $('groups').replaceChildren(
      ...page.groups.map((g) => {
        const b = el(
          'button',
          {
            type: 'button',
            role: 'tab',
            'aria-selected': String(g.id === group),
            'aria-controls': 'rows',
            tabindex: g.id === group ? 0 : -1,
          },
          icon(g.icon),
          g.name,
        );
        b.dataset.do = `group ${g.id}`;
        b.addEventListener('click', () => go(g.id));
        return b;
      }),
    );
    main.replaceChildren(...page.groups.find((g) => g.id === group).parts.map(part));
    main.scrollTop = top;
    if (focus)
      [...document.querySelectorAll('[data-do]')].find((x) => x.dataset.do === focus)?.focus({ preventScroll: true });
  }
  function go(id) {
    group = id;
    $('rows').scrollTop = 0;
    draw(true);
    document.querySelector('[aria-selected="true"]').focus();
  }
  $('groups').addEventListener('keydown', (e) => {
    const step = { ArrowDown: 1, ArrowUp: -1 }[e.key];
    if (!step) return;
    e.preventDefault();
    const all = page.groups.map((g) => g.id);
    go(all[(all.indexOf(group) + step + all.length) % all.length]);
  });

  // Nobody here pressed for a window that a chat opened, and it may come up right under the mouse. So nothing in it can be pressed until it has been in sight
  // for a moment, as with a question.
  const REST = 600; // ms
  function rest(n) {
    document.body.inert = true;
    const drawn = () =>
      requestAnimationFrame(() =>
        requestAnimationFrame(() => {
          if (n !== led) return; // it was opened once more meanwhile
          if (document.visibilityState !== 'visible') return void drawn();
          setTimeout(() => n === led && (document.body.inert = false), REST);
        }),
      );
    drawn();
  }

  // The system calls back only for a page that it draws, so the app can tell a window that stays empty.
  let told = false;
  function tell() {
    if (told) return;
    told = true;
    requestAnimationFrame(() => requestAnimationFrame(() => send('drawn')));
  }

  let quiet = 0;
  // What the app calls. show: the page. said: how a press went, or nothing.
  window.hetu = {
    show(p) {
      page = p;
      tell();
      const to = p.lead;
      if (!to || to.n === led || !p.groups.some((g) => g.id === to.group)) return draw();
      led = to.n;
      group = to.group;
      const key = `${group}/${to.row}`;
      open.add(key);
      draw(true);
      rest(led);
      [...document.querySelectorAll('details')].find((d) => d.dataset.key === key)?.scrollIntoView();
    },
    done(do_, words) {
      clearTimeout(waits.get(do_));
      waits.delete(do_);
      if (words) {
        $('said').textContent = words;
        $('said').classList.add('on');
        clearTimeout(quiet);
        quiet = setTimeout(() => $('said').classList.remove('on'), 8000);
      }
      draw(true);
    },
    go(id) {
      if (page?.groups.some((g) => g.id === id)) go(id);
    },
  };
  document.addEventListener('contextmenu', (e) => e.preventDefault());
  send('ready');
})();
