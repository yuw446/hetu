// The Invite page card (app 'flyer'): the words of a small page for guests, a picture of how it looks, and the buttons that put it
// online and take it off again (src/cards/flyers.js keeps both). What goes online is what the card shows at the press, so nothing that
// changes on the board afterwards reaches the guests by itself.
import { api } from '../shared/api.js';
import { CSS, FIELDS, FONTS, LOOKS, fontAt, outline, rowGuests, rowsOut, toNode, typedGuests } from './flyer-look.js';
import { startIn } from '../shared/typing.js';

const LINES = [
  ['when', 'When', 'Saturday at seven'],
  ['where', 'Where', 'My place, five flights up'],
  ['bring', 'Bring', 'Something to drink'],
  ['reply', 'Email for answers', 'Guests can see it'],
];
const when = (at) =>
  new Date(at).toLocaleString([], { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
let sheet = null;
/** The page's own styles and fonts, for the picture of it. They stay inside it. */
function styles() {
  if (sheet) return sheet;
  sheet = new CSSStyleSheet();
  sheet.replaceSync(
    `:host { display: block; container-type: inline-size; } .flyer { min-height: var(--room, 100%); } a { pointer-events: none; }${CSS}`,
  );
  for (const [file, [name, weight]] of Object.entries(FONTS)) {
    const f = new FontFace(name, `url(${fontAt(file)}) format("woff2")`, { weight });
    document.fonts.add(f);
    f.load().catch(() => {});
  }
  return sheet;
}

/** pane(id), set(id, change), flush(): the card as it is now, change it, and save the board. pluggedIn(id, inlet): whether something is plugged in there. changed(): what it gives out is different now. */
export function makeFlyer({ el, fill, iconButton, setIcon }, { pane, set, flush, pluggedIn, changed }) {
  const views = new Map(),
    links = new Map(),
    brought = new Map();
  async function call(card, what = '', method = 'GET', body) {
    try {
      const r = await api(`/desk/api/flyers/${card}${what}`, {
        method,
        headers: body ? { 'content-type': 'application/json' } : {},
        body: body && JSON.stringify(body),
        signal: AbortSignal.timeout(30_000),
      });
      return {
        error: 'That didn’t work. Try again in a moment.',
        ...(await r.json().catch(() => ({}))),
        ok: r.ok,
        code: r.status,
      };
    } catch {
      return { ok: false, code: 0, error: 'Hetu can’t be reached just now. Try again in a moment.' };
    }
  }

  function view(p) {
    let s = null,
      open = null,
      trouble = '',
      saving = 0,
      busy = false,
      sure = false,
      timer = 0,
      drawn = '',
      listed = '',
      list = false;
    const narrow = () => (root.clientWidth || pane(p.id)?.w || 0) < 460;
    const field = (k, props = {}, tag = 'input') => {
      const f = el(tag, { maxlength: String(FIELDS[k]), ...props });
      f.addEventListener('keydown', (e) => e.stopPropagation());
      f.addEventListener('input', () => edit(k, f.value));
      return f;
    };
    const fields = {
      title: field('title', { placeholder: 'Come over for Koi night' }),
      words: field('words', { rows: '3', placeholder: 'What’s going on, in a line or two' }, 'textarea'),
    };
    for (const [k, , hint] of LINES)
      fields[k] = field(k, { placeholder: hint, ...(k === 'reply' ? { type: 'email', autocomplete: 'off' } : {}) });
    const look = el(
      'select',
      { onchange: () => edit('look', look.value) },
      LOOKS.map(([v, name]) => el('option', { value: v }, name)),
    );
    const row = (name, f) => el('label', { class: 'card-field' }, el('span', {}, name), f),
      wordsName = el('span', {}, 'Words');
    const guests = el('textarea', {
        rows: '3',
        maxlength: '12000',
        placeholder: 'One name to a line. Leave it empty for one link for everyone.',
        oninput: () => {
          if (s) {
            s.guests = guests.value;
            later();
          }
        },
        onkeydown: (e) => e.stopPropagation(),
      }),
      guestsName = el('span', {}, 'Guests');
    const page = el(
      'div',
      { class: 'card-page' },
      row('Title', fields.title),
      el('label', { class: 'card-field' }, wordsName, fields.words),
      LINES.map(([k, name]) => row(name, fields[k])),
      el('label', { class: 'card-field' }, guestsName, guests),
      row('Look', look),
    );
    const tab = el(
      'button',
      {
        type: 'button',
        class: 'card-tab',
        onclick: () => {
          open = page.hidden;
          draw();
          if (open) startIn(fields.title);
        },
      },
      el('span', {}, 'Words'),
    );
    const paper = el('div', { class: 'flyer-paper', role: 'img', 'aria-label': 'How the page looks' }),
      shade = paper.attachShadow({ mode: 'open' }),
      scroll = el(
        'div',
        { class: 'card-look full flyer-look', tabindex: '0', 'aria-label': 'How the page looks' },
        paper,
      ),
      people = el('div', { class: 'card-look text', hidden: true });
    shade.adoptedStyleSheets = [styles()];
    const go = el('button', { type: 'button', class: 'card-go', onclick: () => putOnline() }),
      said = el('span', { class: 'card-said', role: 'status' });
    const link = iconButton('link', 'Links for guests', () => {
        list = !list;
        draw();
      }),
      off = el('button', { type: 'button', hidden: true, onclick: takeOff });
    const bad = el('p', { class: 'card-said bad', role: 'alert', hidden: true }),
      root = el(
        'div',
        { class: 'card-root flyer-card' },
        el('div', { class: 'card-pages' }, tab, page, scroll, people),
        bad,
        el('div', { class: 'card-bar' }, go, link, off, said),
      );

    /** The page as the card shows it: what's typed, with what's plugged in for its words. */
    const now = () => ({
      ...s.page,
      ...(pluggedIn(p.id, 'text') ? { words: (brought.get(p.id)?.text || '').slice(0, FIELDS.words) } : {}),
    });
    const invited = () =>
      pluggedIn(p.id, 'guests') ? rowGuests(brought.get(p.id)?.guests || '') : typedGuests(s.guests);
    const differs = () =>
      !!s.live &&
      JSON.stringify([now(), s.picture, invited()]) !==
        JSON.stringify([
          s.live.page,
          s.live.picture,
          s.live.guests.filter((g) => g.key).map(({ key, name }) => ({ key, name })),
        ]);
    const later = () => {
      trouble = '';
      sure = false;
      clearTimeout(saving);
      saving = setTimeout(save, 700);
      draw();
    };
    function edit(k, value) {
      if (!s) return;
      s.page[k] = value;
      later();
      if (k === 'title' && value.trim() !== (pane(p.id)?.title || '')) set(p.id, { title: value.trim() || undefined });
    }
    async function save() {
      clearTimeout(saving);
      saving = 0;
      const what = { page: s.page, guests: s.guests };
      let r = await call(p.id, '', 'PUT', what);
      if (r.code === 404) {
        await flush();
        r = await call(p.id, '', 'PUT', what);
      } // a card just put on the board
      if (!r.ok) {
        trouble = `Not saved: ${r.error}`;
        draw();
      }
      return r.ok;
    }
    function take(r) {
      s = { ...r, ...(saving && s ? { page: s.page, guests: s.guests } : {}) };
      const out = r.live ? JSON.stringify(rowsOut(r.live.guests)) : '';
      if (links.get(p.id) !== out) {
        links.set(p.id, out);
        changed();
      }
    }
    async function step(what, method, body) {
      busy = true;
      trouble = '';
      sure = false;
      draw();
      if (saving) await save();
      if (!trouble) {
        await flush();
        const r = await call(p.id, what, method, body?.());
        if (r.ok) take(r);
        else trouble = r.error;
      }
      busy = false;
      if (trouble) await refresh();
      else draw();
    }
    function putOnline() {
      const seen = { page: now(), picture: s.picture, guests: invited() };
      return step('/online', 'POST', () => seen);
    }
    function takeOff() {
      if (!sure) {
        sure = true;
        draw();
        off.focus();
        setTimeout(() => {
          if (sure) {
            sure = false;
            draw();
          }
        }, 6000);
        return;
      }
      return step('/online', 'DELETE');
    }
    async function copy(g, button) {
      const name = button.getAttribute('aria-label');
      let done = true;
      try {
        await navigator.clipboard.writeText(g.link);
      } catch {
        done = false;
      }
      setIcon(button, done ? 'check' : 'link', done ? 'Copied' : name);
      if (!done) {
        trouble = 'The link couldn’t be copied. Open the page and copy its address there.';
        draw();
      }
      setTimeout(() => setIcon(button, 'link', name), 2500);
    }
    /** Every guest with their link, as it is online now. */
    function drawPeople() {
      const all = s.live?.guests || [],
        key = JSON.stringify(all);
      if (key === listed) return;
      listed = key;
      fill(
        people,
        el(
          'ul',
          { class: 'card-list' },
          all.map((g) => {
            const name = g.name || 'Everyone',
              b = iconButton('link', `Copy ${g.name ? `the link for ${g.name}` : 'the link'}`, () => copy(g, b));
            return el(
              'li',
              {},
              el('span', {}, name),
              iconButton('open', `Open the page${g.name ? ` as ${g.name} sees it` : ''}`, () =>
                window.open(g.link, '_blank', 'noopener'),
              ),
              b,
            );
          }),
        ),
      );
    }

    function draw() {
      if (open === null && s) open = !narrow() || !s.page.title;
      page.hidden = !(open ?? true);
      tab.setAttribute('aria-expanded', String(!page.hidden));
      tab.title = page.hidden ? 'Change the words' : 'Close the words';
      const ready = !!s && !busy,
        on = !!s?.live,
        brings = pluggedIn(p.id, 'text'),
        rows = pluggedIn(p.id, 'guests');
      if (s) {
        for (const [k, f] of Object.entries(fields)) {
          const v = k === 'words' && brings ? now().words : s.page[k];
          if (f.value !== v) f.value = v;
        }
        look.value = s.page.look;
        guests.closest('label').hidden = rows;
        if (!rows && guests.value !== s.guests) guests.value = s.guests;
        fields.words.readOnly = brings;
        wordsName.textContent = brings ? 'Words, from the card plugged in' : 'Words';
        const n = now(),
          guest = invited()[0]?.name || '',
          key = JSON.stringify([n, s.picture, guest]);
        if (key !== drawn) {
          drawn = key;
          shade.replaceChildren(
            toNode(outline(n, { guest, picture: s.picture ? `/desk/api/ai/drawn/${s.picture}` : '' })),
          );
          for (const a of shade.querySelectorAll('a')) a.tabIndex = -1;
        }
      }
      list &&= on;
      scroll.hidden = list;
      people.hidden = !list;
      if (list) drawPeople();
      setIcon(link, list ? 'back' : 'link', list ? 'Back to the page' : 'Links for guests');
      const text = on ? 'Update' : 'Put online';
      if (go.textContent !== text) go.textContent = text;
      go.disabled = !ready || !s.page.title.trim() || (on && !differs());
      go.title = on ? 'Show guests what’s on the card now' : 'Anyone with the link can then open it';
      if (busy) go.setAttribute('aria-busy', 'true');
      else go.removeAttribute('aria-busy');
      link.hidden = off.hidden = !on;
      off.disabled = !ready;
      off.textContent = sure ? (s.live.guests.length > 1 ? 'End all links' : 'End the link') : 'Take offline';
      bad.hidden = !trouble;
      bad.textContent = trouble;
      const n = s && invited().length;
      said.textContent =
        !s || trouble
          ? ''
          : on
            ? differs()
              ? 'Not updated yet'
              : `Online, ${when(s.at)}`
            : !s.page.title.trim()
              ? 'Give it a title first'
              : n
                ? `For ${n} guest${n === 1 ? '' : 's'}`
                : 'Only you can see it';
      said.title =
        said.textContent === 'Not updated yet' ? 'Guests still see the page as it was at the last press' : '';
    }
    async function refresh() {
      clearTimeout(timer);
      const r = await call(p.id);
      if (r.ok) {
        if (!busy) take(r);
      } else if (r.code === 404 && !s) {
        await flush();
        timer = setTimeout(refresh, 1500);
        return;
      } else if (!s) trouble = r.error;
      draw();
      if (root.isConnected) v.seen = true;
      if (root.isConnected || !v.seen) timer = setTimeout(tick, 15_000);
    }
    function tick() {
      if (!root.isConnected && v.seen) {
        if (views.get(p.id) === v) views.delete(p.id);
        return;
      }
      if (document.hidden) {
        timer = setTimeout(tick, 5000);
        return;
      }
      refresh();
    }
    new ResizeObserver(() => paper.style.setProperty('--room', `${scroll.clientHeight}px`)).observe(scroll);
    const v = { refresh, draw, seen: false };
    views.set(p.id, v);
    draw();
    setTimeout(refresh);
    return root;
  }
  return {
    view,
    /** What comes in by the cords: text for its words, and rows of guests. */
    bring: (card, { text, guests }) => {
      const had = brought.get(card),
        now = {
          text: text
            .map((x) => x.text)
            .filter(Boolean)
            .join('\n\n'),
          guests:
            guests
              .map((x) => x.text)
              .filter(Boolean)
              .at(-1) || '',
        };
      if (had?.text === now.text && had?.guests === now.guests) return;
      brought.set(card, now);
      views.get(card)?.draw();
    },
    textOf: (card) => links.get(card),
  };
}
