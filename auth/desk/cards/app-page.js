// The App page card (app 'apppage'): one page of an app Fran connected, such as Notion, as it is there now. The page stays in its app, where it's changed.
// Which page it is, its name and its text are the server's (src/agents/app-cards.js), so the board only says that there is such a card.
// It's read again as the card opens, every few minutes while somebody looks, and on a press.
import { api } from '../shared/api.js';
import { render } from '../notes/markdown.js';
import { textOut } from './app-page-rules.js';

const AGAIN = 5 * 60_000, // between two looks at a page
  TYPED = 500, // ms after the last letter until it searches
  AWAY = 'Hetu can’t be reached just now. Try again in a moment.';
const isLink = (s) => /^https?:\/\//i.test(s.trim());
/** "Dec 20", with the year when it's another one. */
const day = (at) =>
  new Date(at).toLocaleDateString([], {
    month: 'short',
    day: 'numeric',
    ...(new Date(at).getFullYear() === new Date().getFullYear() ? {} : { year: 'numeric' }),
  });
/** "3:20 PM", with the day when it wasn't today. */
const time = (at) =>
  (new Date(at).toDateString() === new Date().toDateString() ? '' : `${day(at)}, `) +
  new Date(at).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });

/** pane(id): the card as it is now. flush(): save the board. renamed(p): a card has another name. changed(): so may what it gives out. connect(): opens Connected apps in Settings. */
export function makeAppPage({ el, fill, iconButton }, { pane, flush, renamed, changed, connect }) {
  const pages = new Map(); // card → the page it shows
  async function call(card, what = '', method = 'GET', body = null) {
    try {
      const r = await api(`/desk/api/app-pages/${card}${what}`, {
        method,
        headers: body ? { 'content-type': 'application/json' } : {},
        body: body && JSON.stringify(body),
        signal: AbortSignal.timeout(60_000),
      });
      return {
        error: 'That didn’t work. Try again in a moment.',
        ...(await r.json().catch(() => ({}))),
        ok: r.ok,
        code: r.status,
      };
    } catch {
      return { ok: false, code: 0, error: AWAY };
    }
  }
  /** The same, for a card the server may not know yet. */
  async function ask(card, ...a) {
    const r = await call(card, ...a);
    if (r.code !== 404) return r;
    await flush();
    return call(card, ...a);
  }

  function view(p) {
    let s = null, // what the server said last: { page, apps }
      choosing = false,
      busy = '',
      trouble = '',
      found = null,
      app = '',
      n = 0, // the last search, so that a slow answer doesn't replace a newer one
      wait = 0,
      timer = 0,
      seen = false,
      drawn = null,
      listed = null;
    const id = p.id;

    const field = el('input', {
      type: 'text',
      'aria-label': 'Find a page',
      placeholder: 'Find a page, or paste its link',
      maxlength: '1000',
      autocomplete: 'off',
      autocapitalize: 'off',
      spellcheck: 'false',
      oninput: () => {
        trouble = '';
        clearTimeout(wait);
        if (!field.value.trim()) {
          found = null;
          n++;
          if (busy === 'find') busy = '';
        } else if (isLink(field.value)) found = null;
        else wait = setTimeout(find, TYPED);
        draw();
      },
      onkeydown: (e) => {
        e.stopPropagation();
        if (e.key === 'Enter') {
          e.preventDefault();
          clearTimeout(wait);
          if (isLink(field.value)) choose(field.value.trim());
          else find();
        } else if (e.key === 'Escape' && s?.page) back();
      },
    });
    const which = el('select', { 'aria-label': 'App', hidden: true, onchange: () => ((app = which.value), find()) }),
      list = el('div', { class: 'card-pick app-page-found' }),
      none = el('p', { class: 'card-empty' }),
      go = el('button', { type: 'button', hidden: true, onclick: connect }, 'Connect Notion'),
      picks = el(
        'div',
        { class: 'card-look text app-page-picks', hidden: true },
        which,
        field,
        list,
        el('div', { class: 'app-page-none' }, none, go),
      ),
      text = el('div', { class: 'card-look text', tabindex: '0', 'aria-label': 'The page' });
    const bad = el('p', { class: 'card-said bad', role: 'alert', hidden: true }),
      open = iconButton('open', 'Open in Notion', () => window.open(s.page.url, '_blank', 'noopener')),
      again = iconButton('reload', 'Read it again now', () => look(true)),
      other = iconButton('search', 'Choose another page', () => (choosing ? back() : start())),
      said = el('span', { class: 'card-said', role: 'status' }),
      bar = el('div', { class: 'card-bar' }, open, again, other, said),
      root = el('div', { class: 'card-root' }, picks, text, bad, bar);

    function start() {
      choosing = true;
      trouble = '';
      found = null;
      field.value = '';
      draw();
      field.focus();
    }
    function back() {
      choosing = false;
      trouble = s?.trouble || '';
      draw();
    }
    function take(r) {
      const was = pages.get(id);
      s = r;
      trouble = r.trouble || '';
      if (s.page) pages.set(id, s.page);
      else pages.delete(id);
      if (was?.title !== s.page?.title && pane(id)) renamed(pane(id));
      if (textOut(was) !== textOut(s.page)) changed();
    }
    async function look(now = false) {
      clearTimeout(timer);
      if (now) {
        busy = 'look';
        draw();
      }
      const r = await ask(id, '/look', 'POST', { now });
      if (busy === 'look') busy = '';
      if (r.ok) take(r);
      else trouble = r.error;
      draw();
      next();
    }
    async function find() {
      const words = field.value.trim();
      if (!words || isLink(words) || !app) return;
      const mine = ++n;
      busy = 'find';
      draw();
      const r = await call(id, '/find', 'POST', { app, words });
      if (mine !== n) return;
      busy = '';
      if (r.ok) found = r.found;
      else trouble = r.error;
      draw();
    }
    async function choose(what) {
      if (busy === 'choose') return;
      n++;
      busy = 'choose';
      trouble = '';
      draw();
      const r = await ask(id, '', 'PUT', { app, what });
      busy = '';
      if (r.ok) {
        choosing = false;
        take(r);
        text.scrollTop = 0;
      } else trouble = r.error;
      draw();
      next();
    }

    function drawPicks() {
      const apps = s.apps ?? [];
      if (!apps.some((a) => a.id === app)) app = (apps.find((a) => !a.over) ?? apps[0])?.id ?? '';
      const key = JSON.stringify([apps, found]);
      if (key !== listed) {
        listed = key;
        fill(
          which,
          apps.map((a) => el('option', { value: a.id }, a.name)),
        );
        which.value = app;
        fill(
          list,
          (found ?? []).map((x) =>
            el(
              'button',
              { type: 'button', 'aria-pressed': String(x.id === s.page?.id), onclick: () => choose(x.id) },
              el('span', {}, x.title, x.path ? el('small', {}, x.path) : null),
            ),
          ),
        );
      }
      which.hidden = apps.length < 2;
      field.hidden = !apps.length;
      go.hidden = !!apps.length;
      for (const b of list.children) b.disabled = busy === 'choose';
      list.hidden = !found?.length || isLink(field.value);
      none.parentNode.hidden = !list.hidden;
      none.textContent = !apps.length
        ? 'Sign in to Notion once, and its pages can be here.'
        : busy === 'choose'
          ? 'Getting the page…'
          : isLink(field.value)
            ? trouble
              ? ''
              : 'Press Enter to show that page.'
            : busy === 'find'
              ? 'Searching…'
              : found
                ? 'No page by that name.'
                : 'The page you choose shows here, and stays in Notion.';
    }
    function drawText() {
      const page = s.page,
        key = page.at ? page.text : null;
      if (key === drawn && text.childNodes.length) return;
      drawn = key;
      if (!page.at)
        return fill(
          text,
          el(
            'p',
            { class: 'card-empty', 'aria-busy': String(!trouble) },
            trouble ? 'Nothing to show.' : 'Getting the page…',
          ),
        );
      if (!page.text) return fill(text, el('p', { class: 'card-empty' }, 'This page is empty.'));
      const top = text.scrollTop,
        body = el(
          'div',
          { class: 'notes-view ai-text' },
          render(page.text, { onWiki: (t) => el('span', { class: 'wiki' }, t) }),
        );
      for (const a of body.querySelectorAll('a[href]')) a.title = new URL(a.href).host; // where a link leads, whatever its words say
      fill(text, body, page.cut ? el('p', { class: 'card-empty' }, `The rest is in ${page.app}.`) : null);
      text.scrollTop = top;
    }
    function draw() {
      const page = s?.page,
        pick = !!s && (choosing || !page);
      picks.hidden = !pick;
      text.hidden = pick;
      if (pick) drawPicks();
      else if (page) drawText();
      else fill(text, el('p', { class: 'card-empty', 'aria-busy': 'true' }, 'Getting the page…'));
      bar.hidden = !page;
      open.disabled = !page?.url;
      again.disabled = busy === 'look' || pick;
      if (busy === 'look') again.setAttribute('aria-busy', 'true');
      else again.removeAttribute('aria-busy');
      other.setAttribute('aria-pressed', String(pick));
      other.classList.toggle('held', pick);
      bad.hidden = !trouble;
      bad.textContent = trouble;
      // With trouble it says how old this is.
      said.textContent = page?.at
        ? page.edited && !trouble
          ? `Changed ${day(page.edited)}`
          : `Read ${time(page.at)}`
        : '';
      said.title = page?.at ? `Read ${time(page.at)}` : '';
    }
    function next() {
      clearTimeout(timer);
      if (root.isConnected) seen = true;
      if (seen && !root.isConnected) return; // closed, or drawn anew
      timer = setTimeout(
        () => (document.hidden || !root.isConnected ? next() : look()),
        document.hidden ? 5000 : AGAIN,
      );
    }
    draw();
    setTimeout(async () => {
      const r = await ask(id);
      if (r.ok) take(r);
      else trouble = r.error;
      draw();
      if (pane(id) && (!r.ok || s?.page)) look();
      else next();
    });
    return root;
  }
  return {
    view,
    titleOf: (card) => pages.get(card)?.title || '',
    textOf: (card) => textOut(pages.get(card)),
  };
}
