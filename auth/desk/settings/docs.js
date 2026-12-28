// The docs for whoever makes custom cards (the pages are in docs/, and src/system/docs.js reads them; an agent gets the same ones). They
// open in a window from the bar and the Hetu menu, and beside the code in the editor. Where there's room, the list stands beside the page;
// elsewhere one takes the other's place.
import { render } from '../notes/markdown.js';
import { colours } from '../custom/code.js';
import { openWindow } from './window.js';
import { startIn } from '../shared/typing.js';

let coming = null;
/** Every page: [{ id, title, about, text, examples }]. Asked for once, and again when that didn't work. */
const pagesOf = () =>
  (coming ||= fetch('/desk/api/docs')
    .then((r) => {
      if (!r.ok) throw new Error(r.status);
      return r.json();
    })
    .then((r) => r.pages)
    .catch((e) => {
      coming = null;
      throw e;
    }));
const plain = (s) => s.normalize('NFKD').toLowerCase().replace(/’/g, "'");
const last = { page: '', tops: new Map() }; // where they were, for the next time they open

/**
 * add(page, n): make that page's example number n as a card. Answers what went wrong, or ''. first: the page they open at the first time.
 * Answers { root, open(page), focus() }.
 */
export function docsView({ el, fill, icon, iconButton }, { add, head = [], first = 'start' }) {
  let pages = [],
    now = null;
  const said = el('p', { class: 'sr-only', role: 'status' });
  const seek = el('input', {
    type: 'search',
    placeholder: 'Search the docs',
    'aria-label': 'Search the docs',
    autocomplete: 'off',
    spellcheck: 'false',
    oninput: () => {
      list();
      if (seek.value.trim()) root.dataset.at = 'list';
    },
  });
  const index = el('nav', { class: 'docs-index', 'aria-label': 'Pages' }),
    text = el('article', { class: 'docs-text notes-view', tabindex: '0' });
  const back = iconButton(
    'back',
    'All pages',
    () => {
      root.dataset.at = 'list';
      index.querySelector('[aria-current]')?.focus();
    },
    { class: 'icon docs-back' },
  );
  const root = el(
    'div',
    { class: 'docs', 'data-at': 'page' },
    el(
      'div',
      { class: 'docs-top' },
      back,
      el('label', { class: 'search-box docs-seek' }, icon('search'), seek),
      ...head,
    ),
    index,
    text,
    said,
  );
  text.addEventListener(
    'scroll',
    () => {
      if (now) last.tops.set(now.id, text.scrollTop);
    },
    { passive: true },
  );
  seek.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !e.isComposing) {
      e.preventDefault();
      index.querySelector('button')?.click();
    } else if (e.key === 'Escape' && seek.value) {
      e.preventDefault();
      e.stopPropagation();
      seek.value = '';
      list();
    }
  });

  /** The pages, or while something is looked for, the parts of them that have all of its words. */
  function list() {
    const words = plain(seek.value).split(/\s+/).filter(Boolean);
    const item = (p, small, onclick) =>
      el(
        'button',
        {
          type: 'button',
          class: 'win-item',
          title: small ? null : p.about,
          'aria-current': !words.length && p === now ? 'page' : null,
          onclick,
        },
        el('span', {}, el('b', {}, p.title), small ? el('small', {}, small) : null),
      );
    if (!words.length)
      return fill(
        index,
        pages.map((p) => item(p, '', () => open(p.id))),
      );
    const found = pages
      .flatMap((p) =>
        p.text.split(/^(?=## )/m).map((part) => ({ p, heading: /^## (.*)/.exec(part)?.[1] || '', part: plain(part) })),
      )
      .map((x) => ({ ...x, head: plain(`${x.p.title} ${x.heading}`) }))
      .filter((x) => words.every((w) => x.head.includes(w) || x.part.includes(w)))
      .sort((a, b) => words.filter((w) => b.head.includes(w)).length - words.filter((w) => a.head.includes(w)).length);
    fill(
      index,
      found.length
        ? found.map((x) => item(x.p, x.heading || x.p.about, () => open(x.p.id, x.heading)))
        : el('p', { class: 'docs-none' }, 'Nothing has all of these words.'),
    );
    said.textContent = found.length ? `${found.length} found` : 'Nothing found';
  }

  /** A block of code in its colours. about: what an example is, when it can be made as a card. */
  function block(code, about, n) {
    const copy = iconButton('copy', 'Copy the code', async () => {
      try {
        await navigator.clipboard.writeText(code);
        copy.replaceChildren(icon('check'));
        setTimeout(() => copy.replaceChildren(icon('copy')), 1600);
        said.textContent = 'Copied';
      } catch {
        getSelection().selectAllChildren(pre);
      }
    });
    const pre = el(
      'pre',
      { tabindex: '0' },
      el(
        'code',
        {},
        colours(code).map(([kind, t]) => (kind ? el('span', { class: `is-${kind}` }, t) : t)),
      ),
    );
    if (!about) return el('figure', { class: 'docs-code' }, copy, pre);
    const wrong = el('p', { class: 'card-said bad', role: 'status', hidden: true });
    const make = el(
      'button',
      {
        type: 'button',
        class: 'plain',
        onclick: async () => {
          make.disabled = true;
          make.setAttribute('aria-busy', 'true');
          const no = await add(now.id, n);
          make.disabled = false;
          make.removeAttribute('aria-busy');
          wrong.textContent = no;
          wrong.hidden = !no;
        },
      },
      icon('plus'),
      'Make this card',
    );
    const ports = (name, all = []) =>
      all.length
        ? el(
            'span',
            {},
            `${name} `,
            all.flatMap((p, i) => [i ? ', ' : '', el('code', {}, p.name), ` ${p.type}`]),
          )
        : null;
    return el(
      'figure',
      { class: 'docs-code' },
      el(
        'figcaption',
        {},
        el(
          'span',
          { class: 'docs-what' },
          el('b', {}, about.name),
          ports('In:', about.inlets),
          ports('Out:', about.outlets),
        ),
        make,
        copy,
      ),
      wrong,
      pre,
    );
  }
  const wiki = (title) => {
    const p = pages.find((x) => x.title === title);
    return p
      ? el('button', { type: 'button', class: 'docs-link', onclick: () => open(p.id) }, title)
      : document.createTextNode(title);
  };
  /** The icons a table has in a column called Sign, each before its name. */
  function signs(box) {
    for (const t of box.querySelectorAll('table'))
      if (t.querySelector('th')?.textContent === 'Sign')
        for (const c of t.querySelectorAll('td:first-child code'))
          c.replaceWith(el('span', { class: 'docs-sign' }, icon(c.textContent), c.cloneNode(true)));
    return box;
  }
  /** Show a page. heading: from there on. */
  function open(id, heading = '') {
    const p = pages.find((x) => x.id === id) || pages[0];
    now = p;
    last.page = p.id;
    root.dataset.at = 'page';
    const out = [el('h2', {}, p.title)];
    let n = 0;
    p.text.split(/^```/m).forEach((part, i) => {
      if (!(i % 2)) return out.push(render(part, { onWiki: wiki }));
      const [, info, code] = /^([^\n]*)\n([\s\S]*)$/.exec(part),
        about = /\{.*\}$/.test(info) ? p.examples[n] : null;
      out.push(block(code.replace(/\n$/, ''), about, about ? n++ : 0));
    });
    fill(text, out);
    signs(text);
    list();
    const at = heading && [...text.querySelectorAll('h3')].find((h) => h.textContent === heading.replace(/`/g, ''));
    text.scrollTop = 0;
    if (at) text.scrollTop = at.offsetTop - text.offsetTop - 12;
    else if (!heading) text.scrollTop = last.tops.get(p.id) || 0;
    if (root.contains(document.activeElement) && document.activeElement !== seek) text.focus({ preventScroll: true });
  }
  async function start() {
    fill(text, el('p', { class: 'card-empty', 'aria-busy': 'true' }, 'Getting the docs…'));
    try {
      pages = await pagesOf();
    } catch {
      return fill(
        text,
        el(
          'p',
          { class: 'docs-none' },
          navigator.onLine ? 'The docs didn’t arrive. ' : 'You seem to be offline. ',
          el('button', { type: 'button', class: 'docs-link', onclick: start }, 'Try again'),
        ),
      );
    }
    open(last.page || first);
  }
  start();
  // On a touch screen the search field would bring up the keyboard, over half of the page.
  return {
    root,
    open,
    focus: () => startIn(seek, text),
  };
}

/** The docs in a window of their own. add: as in docsView; the window closes once the card is made. board(): go to the 洛书 board, which shows the look the docs are about, or null. */
export function openDocs(h, { add, restore, board = null }) {
  const { dialog } = openWindow({ el: h.el, iconButton: h.iconButton, name: 'docs-win', title: '洛书 Docs', restore });
  const toBoard =
    board &&
    h.iconButton('palette', 'Open the 洛书 board', () => {
      dialog.close();
      board();
    });
  const view = docsView(h, {
    first: 'luoshu',
    head: toBoard ? [toBoard] : [],
    add: async (page, n) => {
      const no = await add(page, n);
      if (!no) dialog.close();
      return no;
    },
  });
  dialog.querySelector('.win-body').replaceWith(view.root);
  view.focus();
  return dialog;
}
