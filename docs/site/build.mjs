// Makes Hetu's docs site: plain HTML pages out of the texts that are already in the code, so the two can't say different things.
//   node docs/site/build.mjs [folder]          the pages, into docs/site/out if no folder is given. Any web server can show them
//   node docs/site/build.mjs --one file.html   everything in one file
// The guide for people is in guide/. The pages on building cards, the cards' how-tos and the self-hosting pages come from where Hetu itself keeps them.
import { cpSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { PAGES } from '../../auth/src/system/docs.js';
import { ACCENTS, LABELS } from '../../auth/desk/cards/kinds.js';
import { HOWTOS } from '../../auth/desk/cards/howto.js';
import { esc, plain, toHtml } from './markdown.mjs';

const here = new URL('./', import.meta.url),
  read = (path) => readFileSync(new URL(path, here), 'utf8');
const REPO = 'https://github.com/yuw446/hetu';
// Where GitHub shows the pages of a repository. A shared link's picture needs the whole address.
const [, owner, name] = /github\.com\/([\w-]+)\/([\w.-]+)$/.exec(REPO) || ['', 'example', 'hetu'],
  SITE = `https://${owner}.github.io/${name}/`;

/** A page of the guide. Its first line is its title. */
const guide = (id, file = id) => {
  const [first, ...rest] = read(`guide/${file}.md`).split('\n');
  return { id, title: first.replace(/^# /, ''), text: rest.join('\n').trim(), from: `docs/site/guide/${file}.md` };
};

// The self-hosting page, cut at its headings.
const HOST = read('../../selfhost/README.md');
const cut = (from, to) => {
  const a = HOST.indexOf(`\n## ${from}\n`),
    b = to ? HOST.indexOf(`\n## ${to}\n`) : HOST.length;
  if (a < 0 || b < 0) throw new Error(`selfhost/README.md has no heading “${a < 0 ? from : to}” any more`);
  return HOST.slice(a, b)
    .replace(/^\n## .*\n/, '')
    .replace(/^(#+)#(?= )/gm, '$1')
    .trim();
};
const host = (id, title, from, to) => ({ id, title, text: cut(from, to), from: 'selfhost/README.md' });

// Every card, by what it's for. The cards of apps that aren't in this repository stay out.
const CARDS = {
  'Notes and files': ['note', 'notes', 'file', 'records', 'folder', 'entry', 'guide'],
  'AI and chains': [
    'ai',
    'ask',
    'route',
    'loop',
    'chain',
    'enter',
    'leave',
    'job',
    'routine',
    'told',
    'step',
    'usage',
    'key',
    'ais',
  ],
  'What starts a chain': ['button', 'timer', 'arrival', 'spot', 'listen', 'hook'],
  'Pictures and video': [
    'paint',
    'style',
    'places',
    'shot',
    'camera',
    'screen',
    'media',
    'filter',
    'capture',
    'lights',
  ],
  'Numbers and hands': ['slider', 'wave', 'range', 'mouse', 'midi', 'scope'],
  Sound: ['mic', 'piano', 'pads', 'sample', 'osc', 'env', 'tone', 'spectrum', 'volume', 'pd'],
  'The web and other apps': ['browser', 'api', 'send', 'source', 'apppage', 'gmail', 'site'],
  'Hetu and your home': [
    'system',
    'inventory',
    'part',
    'repo',
    'invites',
    'flyer',
    'happen',
    'act',
    'homelight',
    'feedback',
    'terms',
  ],
};
const NOT_HERE = ['item', 'items', 'tasks', 'thoughts', 'thought'];
const listed = new Set([...Object.values(CARDS).flat(), ...NOT_HERE]);
const missed = Object.keys(HOWTOS).filter((k) => !listed.has(k));
if (missed.length)
  throw new Error(`No place in the list of cards for: ${missed.join(', ')} (CARDS in docs/site/build.mjs)`);
const cards = {
  id: 'every-card',
  title: 'Every card',
  text: `What each card does and how to use it. The book icon on a card says the same.\n\n${Object.entries(CARDS)
    .map(
      ([name, all]) =>
        `## ${name}\n\n${all
          .filter((k) => HOWTOS[k])
          .map(
            (k) =>
              `### ${LABELS[k] || k[0].toUpperCase() + k.slice(1)} {${ACCENTS[k] || '#6b6a62'}}\n\n${HOWTOS[k].replace(/\n(?=- )/, '\n\n')}`,
          )
          .join('\n\n')}`,
    )
    .join('\n\n')}`,
  from: 'auth/desk/cards/howto.js',
};

// 洛书, the pages for whoever builds cards. A page nobody placed goes under More, so a new one is never lost.
const LUOSHU = {
  'Build a card': ['luoshu', 'start', 'fit', 'kinds', 'code', 'api', 'errors', 'sealed', 'artifacts'],
  Design: ['look', 'parts', 'sliders', 'risks', 'charts', 'posters', 'looks', 'why'],
  'Connect it': ['ports', 'cards', 'setting-off', 'texts', 'services', 'sources', 'saving', 'files', 'pictures'],
  'Move, sound and light': ['quick', 'pace', 'video', 'space', 'sheets', 'live', 'sound', 'midi', 'signals', 'power'],
  'For agents': ['tools', 'boards', 'chats', 'links', 'packages', 'mods'],
};
const luoshu = (p) => ({
  id: `card-${p.id}`,
  title: p.id === 'luoshu' ? '洛书, the card guide' : p.title,
  about: p.about,
  text: p.text,
  from:
    { look: 'auth/desk/guide/guide.md', parts: 'auth/desk/guide/parts.md', cards: 'auth/src/system/docs.js' }[p.id] ||
    `auth/desk/docs/${p.id}.md`,
});
const byId = new Map(PAGES.map((p) => [p.id, p])),
  placed = new Set(Object.values(LUOSHU).flat()),
  more = PAGES.filter((p) => !placed.has(p.id));

const SECTIONS = [
  {
    name: 'Get started',
    pages: [
      { ...guide('index'), home: true },
      guide('on-a-mac'),
      host('at-home', 'Hetu at home', 'At home', 'On a server'),
      guide('first-board'),
    ],
  },
  { name: 'Use Hetu', pages: ['boards', 'cords', 'ai', 'agents', 'sharing'].map((id) => guide(id)) },
  {
    name: 'Self-host',
    pages: [
      host('server', 'Hetu on a server', 'On a server', 'Update'),
      host('update', 'Update', 'Update', 'Backups'),
      host('backups', 'Backups', 'Backups', 'On a container host'),
      host('container-host', 'Container hosts', 'On a container host', "What's different here"),
      host('limits', "What's different", "What's different here", ''),
    ],
  },
  { name: 'Reference', pages: [cards, guide('keys')] },
  ...Object.entries(LUOSHU).map(([name, ids]) => ({
    name,
    build: true,
    pages: ids.filter((id) => byId.has(id)).map((id) => luoshu(byId.get(id))),
  })),
  ...(more.length ? [{ name: 'More', build: true, pages: more.map(luoshu) }] : []),
];
const ALL = SECTIONS.flatMap((s) => s.pages.map((p) => ({ ...p, section: s.name })));
// How a text may name a page: by its title here, or by its title in Hetu.
// The guide's links also work on GitHub, so they name files. This says which page each file is here.
const FILES = {
  'selfhost/README.md#at-home': 'at-home',
  'selfhost/README.md#on-a-server': 'server',
  'selfhost/README.md#backups': 'backups',
  'auth/desk/cards/howto.js': 'every-card',
};
const pageAt = (path) =>
  FILES[path] ||
  ALL.find(
    (p) =>
      p.id === (/^docs\/site\/guide\/([\w-]+)\.md$/.exec(path) || [])[1] ||
      p.id === `card-${(/^auth\/desk\/docs\/([\w-]+)\.md$/.exec(path) || [])[1]}`,
  )?.id;
const named = new Map([...PAGES.map((p) => [p.title, `card-${p.id}`]), ...ALL.map((p) => [p.title, p.id])]);

/** Where a link goes. one: all pages are in one file, so they're told apart after the #. */
const links = (page, one) => ({
  page: (title) => {
    if (!named.has(title)) throw new Error(`${page.from}: no page is called “${title}”`);
    return one ? `#${named.get(title)}` : `${named.get(title)}.html`;
  },
  href: (to) => {
    if (/^(https?:|mailto:)/.test(to)) return to;
    if (to.startsWith('#')) {
      // A heading of the self-hosting page may be a page of its own here.
      const id = { '#on-a-server': 'server' }[to] || (ALL.some((p) => p.id === to.slice(1)) ? to.slice(1) : '');
      if (id) return one ? `#${id}` : `${id}.html`;
      return one ? `#${page.id}--${to.slice(1)}` : to;
    }
    const full = new URL(to, `https://x/${page.from}`),
      id = pageAt(full.pathname.slice(1) + full.hash);
    const part = !id && full.hash ? pageAt(full.pathname.slice(1)) : '';
    if (part) return one ? `#${part}--${full.hash.slice(1)}` : `${part}.html${full.hash}`;
    if (id) return one ? `#${id}` : `${id}.html`;
    return `${REPO}/blob/main${full.pathname}${full.hash}`;
  },
  heading: (id) => (one ? `${page.id}--${id}` : id),
  image: (name) =>
    one
      ? (s) =>
          `data:image/webp;base64,${readFileSync(new URL(`${name === 'board' ? '../' : ''}images/${name}-${s}.webp`, here)).toString('base64')}`
      : (s) => `images/${name}-${s}.webp`,
});

const LOGO = read('../images/logo-light.svg')
    .replace('<svg ', '<svg class="mark" aria-hidden="true" ')
    .replace('fill="#12110e"', 'class="mark-box"'),
  WORD = read('images/hetu-word.svg').trim().replace('<svg ', '<svg class="word" role="img" aria-label="河图" ');
const url = (id, one) => (one ? `#${id}` : `${id}.html`);
const nav = (now, one) =>
  SECTIONS.map((s, i) => {
    const list = `<ul>${s.pages.map((p) => `<li><a href="${url(p.id, one)}"${p.id === now ? ' aria-current="page"' : ''}>${esc(p.title)}</a></li>`).join('')}</ul>`;
    const first = s.build && !SECTIONS[i - 1].build ? '<p class="part">Build cards</p>' : '';
    return `${first}<details${!s.build || s.pages.some((p) => p.id === now) ? ' open' : ''}><summary>${esc(s.name)}</summary>${list}</details>`;
  }).join('');

// The icons of the highlights, which the README shows too. A highlight without one stops the making.
const ICONS = {
  'Works on top of your code agent': 'agent',
  'AI as one card among others': 'ai',
  'Run workloads on the machine of your choice': 'pool',
  'Portable, on any platform': 'portable',
  'A mini agentic IDE': 'ide',
  'You decide who may use what': 'access',
  'See how it all connects': 'map',
  'Your own app for any file type': 'files',
  'Picture, sound and light': 'live',
};
// The small drawings of the steps, and of what holds between the parts.
const DRAWN = {
  'Start with one card': 'rough',
  'Give each step its own card': 'split',
  'Run one step at a time': 'run',
  'Change one part': 'change',
  Contract: 'contract',
  Order: 'order',
  Resources: 'resources',
  Access: 'access',
};
// The pictures of the example boards. One that's the same in light and dark has one file.
// The boards in the carousel at the top: their pictures, and what these show.
const SHOWN = {
  'Neotype Lab': [
    '../images/board',
    'Words and a pixel font go along cords into a picture, then through a screen filter to a camera',
  ],
  'Light bar': ['images/board-light', 'Cards for touch, fade and layout feed a 3D staircase with two lit light bars'],
  'Background music': ['images/board-music', 'Rhythm and harmony cards feed seven instruments, which meet in a mix'],
};
const shown = (name, one) => {
  const [path, alt] = SHOWN[name];
  return ['light', 'dark']
    .map((mode) => {
      const file = `${path}-${mode}.webp`,
        src = one
          ? `data:image/webp;base64,${readFileSync(new URL(file, here)).toString('base64')}`
          : file.replace('../', '');
      return `<img class="in-${mode}" src="${src}" alt="${esc(alt)}"${path.startsWith('..') ? '' : ' loading="lazy"'} width="2200" height="1375">`;
    })
    .join('');
};
/** The home page's Examples, taken out of its text and made into a carousel. site.js adds the buttons; without it one still swipes. */
function carousel(html, one) {
  const part = /<h2 id="examples">[\s\S]*?<ul>([\s\S]*?)<\/ul>/.exec(html);
  if (!part) throw new Error('The home page has no Examples');
  const slides = part[1].replace(/<li><b>(.+?)\.<\/b>([\s\S]*?)<\/li>/g, (_, name, text) => {
    if (!SHOWN[name]) throw new Error(`No picture for “${name}” (SHOWN in docs/site/build.mjs)`);
    return `<li data-name="${esc(name)}">${shown(name, one)}<p><b>${name}</b>${text}</p></li>`;
  });
  return {
    rest: html.replace(part[0], ''),
    slides: `<section class="shows wide" id="examples" aria-label="Examples"><ul role="list" tabindex="0" aria-label="Example boards">${slides}</ul></section>`,
  };
}
const svg = (file, kind) =>
  read(`../images/${file}.svg`).trim().replace('<svg ', `<svg class="${kind}" aria-hidden="true" `);
/** The lists of the home page: a drawing or an icon on each item. */
const dressed = (html) =>
  html.replace(/<(ul|ol)>([\s\S]*?)<\/\1>/g, (_, tag, items) => {
    let kind = 'does-list';
    const list = items.replace(/<li><b>(.+?)\.<\/b>([\s\S]*?)<\/li>/g, (_, title, text) => {
      const name = title.replace(/<[^>]+>/g, '');
      if (!DRAWN[name] && !ICONS[name]) throw new Error(`No icon for “${name}” (ICONS in docs/site/build.mjs)`);
      if (DRAWN[name]) kind = 'four';
      const sign = DRAWN[name] ? svg(`steps/${DRAWN[name]}`, 'drawn') : svg(`icons/${ICONS[name]}`, 'sign');
      return `<li>${sign}<div><b>${title}</b>${text}</div></li>`;
    });
    return `<${tag} class="${kind}" role="list">${list}</${tag}>`;
  });

/** One page's middle and its list of headings. */
function bodyOf(page, one) {
  const { html, heads } = toHtml(page.text, links(page, one)),
    at = ALL.findIndex((p) => p.id === page.id),
    way = (p, word) =>
      p
        ? `<a class="${word === 'Next' ? 'next' : 'back'}" href="${url(p.id, one)}"><small>${word}</small>${esc(p.title)}</a>`
        : '<span></span>';
  const toc =
    heads.filter((h) => h.level === 2).length > 1
      ? heads.filter((h) => h.level <= (page.id === 'every-card' ? 2 : 3))
      : [];
  const show = page.home && carousel(html, one);
  const hero = page.home
    ? `<header class="hero"><h1>An agentic, fluid prototyping interface</h1><div><p>Everything you make keeps its history: the code, the content and the chats behind it.</p><p class="does">Build on a canvas out of small parts, called cards. A card can be a note, a picture, an AI step or a working app, and you connect them with cords. You host it yourself.</p>
<p class="go"><a class="main" href="${url('on-a-mac', one)}">Get the Mac app</a><a href="${url('at-home', one)}">Run it with Docker</a></p></div>
${show.slides}</header>`
    : '';
  return `<main id="main"${page.home ? ' class="home"' : ''}><article>${page.home ? hero : `<p class="where">${esc(page.section)}</p><h1>${esc(page.title)}</h1>${page.about ? `<p class="lead">${esc(page.about)}.</p>` : ''}`}${page.home ? dressed(show.rest) : html}</article>
${page.home ? '' : `<nav class="ways" aria-label="Pages before and after">${way(ALL[at - 1], 'Previous')}${way(ALL[at + 1], 'Next')}</nav>`}
<footer><a href="${REPO}/blob/main/${page.from}">Edit this page</a><a href="https://neotype.faye.run">Made by Faye</a><span>AGPL-3.0</span></footer></main>
<aside class="toc">${toc.length && !page.home ? `<p>On this page</p><ul>${toc.map((h) => `<li class="l${h.level}"><a href="#${h.id}">${esc(h.text)}</a></li>`).join('')}</ul>` : ''}</aside>`;
}
/** Every part of every page, for the search. */
const found = (one) =>
  ALL.flatMap((p) => {
    const l = links(p, one),
      parts = toHtml(p.text, l).parts;
    return parts.map((x) => ({
      t: p.title,
      s: p.section,
      h: x.head,
      u: x.id ? (one ? `#${x.id}` : `${p.id}.html#${x.id}`) : url(p.id, one),
      x: plain(x.text).slice(0, 1500),
    }));
  });

const titleOf = (page) => (page.home ? 'Hetu 河图' : `${page.title} · Hetu docs`),
  aboutOf = (page) =>
    page.about ||
    (page.home
      ? 'An agentic, fluid prototyping interface. Everything you make keeps its history: the code, the content and the chats behind it.'
      : 'How to run Hetu, use its boards and cards, and build cards of your own.');
/** What other sites show of a link to this page. The page for a wrong address has none, but says where its own links start. */
const cardOf = (page) => {
  if (page.lost) return `<meta name="robots" content="noindex">\n<base href="${SITE}">\n`;
  const at = SITE + (page.home ? '' : `${page.id}.html`);
  return `<link rel="canonical" href="${at}">
<meta property="og:type" content="website">
<meta property="og:url" content="${at}">
<meta property="og:title" content="${esc(titleOf(page))}">
<meta property="og:description" content="${esc(aboutOf(page))}">
<meta property="og:image" content="${SITE}images/social.png">
<meta name="twitter:card" content="summary_large_image">
`;
};

const shell = ({ page, one, body, css, js }) => `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(titleOf(page))}</title>
<meta name="description" content="${esc(aboutOf(page))}">
${one ? '' : cardOf(page)}<link rel="icon" href="data:image/svg+xml,${encodeURIComponent(read('../images/logo-light.svg').trim())}">
<script>try{const t=localStorage.getItem('hetu-docs-theme');if(t)document.documentElement.dataset.theme=t}catch{}</script>
${css}
</head>
<body${page.home ? ' class="at-home"' : ''}>
<a class="skip" href="#main">Skip to the text</a>
<header class="top"><button class="icon" id="menu" aria-label="Menu" aria-expanded="false"><svg viewBox="0 0 24 24"><path d="M4 7h16M4 12h16M4 17h16"/></svg></button>
<a class="brand" href="${url('index', one)}">${LOGO}<b>Hetu</b>${WORD}<span>Docs</span></a>
<button class="find" id="find"><svg viewBox="0 0 24 24"><circle cx="11" cy="11" r="6"/><path d="m20 20-4.5-4.5"/></svg><span>Search</span><kbd>/</kbd></button>
<button class="icon" id="theme" aria-label="Light or dark"><svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="8"/><path d="M12 4a8 8 0 0 1 0 16z" class="full"/></svg></button>
<a class="to-docs" href="${url('first-board', one)}">Docs</a><a class="icon" href="${REPO}" aria-label="The code on GitHub"><svg viewBox="0 0 24 24"><path d="m9 8-4 4 4 4M15 8l4 4-4 4"/></svg></a></header>
<div class="cols"><nav class="side" id="side" aria-label="Pages">${nav(page.id, one)}</nav><div class="page" id="page">${body}</div></div>
<dialog id="search" aria-label="Search the docs"><div class="ask"><input id="words" type="search" placeholder="Search the docs" aria-label="Search the docs" autocomplete="off" spellcheck="false"><button class="icon" id="shut" aria-label="Close"><svg viewBox="0 0 24 24"><path d="m6 6 12 12M18 6 6 18"/></svg></button></div><ol id="hits"></ol></dialog>
${js}
</body>
</html>
`;

const safe = (x) => JSON.stringify(x).replaceAll('<', '\\u003c');
if (process.argv[1] && import.meta.url.endsWith(process.argv[1].split(/[\\/]/).slice(-2).join('/'))) {
  if (process.argv[2] === '--one') {
    const bodies = Object.fromEntries(ALL.map((p) => [p.id, { title: p.title, html: bodyOf(p, true) }]));
    writeFileSync(
      process.argv[3],
      shell({
        page: ALL[0],
        one: true,
        body: bodies.index.html,
        css: `<style>${read('style.css')}</style>`,
        js: `<script>window.PAGES=${safe(bodies)};window.FOUND=${safe(found(true))}</script><script>${read('site.js')}</script>`,
      }),
    );
    console.log(`${ALL.length} pages in ${process.argv[3]}`);
  } else {
    const out = new URL(process.argv[2] ? `file://${process.cwd()}/` : 'out/', process.argv[2] ? undefined : here),
      dir = process.argv[2] ? new URL(`${process.argv[2].replace(/\/?$/, '/')}`, out) : out;
    mkdirSync(dir, { recursive: true });
    for (const page of ALL)
      writeFileSync(
        new URL(`${page.id}.html`, dir),
        shell({
          page,
          body: bodyOf(page),
          css: '<link rel="stylesheet" href="style.css">',
          js: '<script src="site.js"></script>',
        }),
      );
    writeFileSync(
      new URL('404.html', dir),
      shell({
        page: { id: '404', title: 'No page here', lost: true },
        body: '<main id="main"><article><h1>No page here</h1><p>The address may be old or mistyped. Search for what you need, or go to the <a href="index.html">home page</a>.</p></article></main><aside class="toc"></aside>',
        css: '<link rel="stylesheet" href="style.css">',
        js: '<script src="site.js"></script>',
      }),
    );
    for (const f of ['style.css', 'site.js']) cpSync(new URL(f, here), new URL(f, dir));
    cpSync(new URL('images', here), new URL('images', dir), { recursive: true });
    for (const f of ['board-light', 'board-dark'])
      cpSync(new URL(`../images/${f}.webp`, here), new URL(`images/${f}.webp`, dir));
    writeFileSync(new URL('found.js', dir), `window.FOUND=${JSON.stringify(found())};\n`);
    writeFileSync(new URL('.nojekyll', dir), '');
    console.log(`${ALL.length} pages in ${dir.pathname}`);
  }
}
