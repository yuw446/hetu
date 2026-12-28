// The shelf's page, and the page of each pack on it. Plain HTML that works before any script: desk/shelf/shelf-page.js only opens the question of where a pack should go.
// Everything it says of a pack is worked out in packs.js from the pack's file, so it goes through esc() like any stranger's words.
import { typeIcon } from '../../desk/cards/dress.js';
import { ICONS, LOGO } from '../../desk/shared/icons.js';
import { MORE_ICONS } from '../../desk/shared/more-icons.js';
import { ICON_LINKS } from '../system/icon.js';

/** Its script and styles come from here, and so do its pictures. Nothing else, and it sends nothing anywhere. */
export const SHELF_CSP =
  "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self'; form-action 'none'; base-uri 'none'; frame-ancestors 'none'";

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const icon = (name) =>
  `<svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><path d="${ICONS[name] || MORE_ICONS[name] || ''}"/></svg>`;
const dots = (list, r, cls) => list.map(([x, y]) => `<circle class="${cls}" cx="${x}" cy="${y}" r="${r}"/>`).join('');
const LOGO_SVG = `<svg class="logo" viewBox="${LOGO.box}" aria-hidden="true">${dots(LOGO.full, 1.5, 'full')}${dots(LOGO.open, 1, 'open')}</svg>`;

// ---------- what's said of a pack ----------
const out = (r) => r.labels.some((l) => l.out);
/** The box beside Install. The first words are Fran's wish and agreed on: they hold for a pack that can send nothing out by itself and whose code is known. */
function box(r) {
  if (out(r)) return '';
  const known = r.known || !r.code.length,
    [head, says] = known
      ? [
          'It all runs in your browser',
          'Your camera and microphone go only to the cards you plug them into. Those can record, turn sound into text, or send it out, like AI and Send webhook. What you write and set is saved in your Hetu.',
        ]
      : [
          'Asks for nothing to send out',
          `It has code${r.by ? ` by ${r.by}` : ' by someone else'}, which asks you before it first runs.`,
        ];
  return `<div class="here">${icon('shield')}<p><b>${esc(head)}</b><span>${esc(says)}</span></p></div>`;
}
const cls = (l) => (l.out ? ' out' : l.calm ? ' calm' : '');
const chips = (r) =>
  `<ul class="chips" aria-label="What it asks for">${r.labels.map((l) => `<li class="chip${cls(l)}">${icon(l.icon)}${esc(l.name)}</li>`).join('')}</ul>`;
const rows = (r) =>
  `<ul class="rows">${r.labels.map((l) => `<li class="label${cls(l)}"><span class="sign">${icon(l.icon)}</span><p><b>${esc(l.name)}</b><span>${esc(l.says)}</span></p></li>`).join('')}</ul>`;
/** Its picture, one for light and one for dark. The one that isn't shown isn't fetched. */
const picture = (x, said) =>
  ['light', 'dark']
    .map(
      (s) =>
        `<img class="only-${s}" src="/shelf/pictures/${x.key}-${s}.webp" width="1600" height="1464" loading="lazy" alt="${esc(said)}">`,
    )
    .join('');
const card = (x, inside) =>
  `<div class="pack c-${esc(x.now.colour)}"><h2 class="pack-bar">${icon(x.now.icon)}<span>${esc(x.now.name)}</span></h2>${inside}</div>`;
/** Signed in, it goes straight to their desk, which shows it before anything is added. Signed out, the script asks where it should go; without it, it's the sign-in. */
const install = (x, signed) => {
  const to = `/?pack=${x.key}`;
  return signed
    ? `<a class="button go" href="${to}">Install</a>`
    : `<a class="button go" href="/login?rd=${encodeURIComponent(to)}" data-install="${x.key}" data-release="${x.now.hash}" data-file="${x.now.path}"${x.now.known ? ' data-plays="1"' : ''}>Install</a>`;
};

// ---------- the pages ----------
const page = ({ title, signed, base, links }, main) => `<!doctype html><html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover"><title>${esc(title)}</title>${ICON_LINKS}
<link rel="stylesheet" href="${base}guide/card.css"><link rel="stylesheet" href="${base}shelf/shelf-page.css"><link rel="stylesheet" href="${base}shelf/shelf-ask.css">
${signed ? '' : `<script type="module" src="${base}shelf/shelf-page.js"></script>`}</head>
<body><header class="top"><a class="home" href="/">${LOGO_SVG}<b>Hetu</b> <span lang="zh">河图</span></a><a class="where" href="/shelf">Shelf</a>
${signed ? '<a class="button" href="/">Your desk</a>' : '<a class="button" href="/login?rd=%2Fshelf">Sign in</a>'}</header>
${main}
<footer><img src="/shelf/pictures/neotype.webp" width="352" height="131" alt="Neotype Lab"><span>by Fran</span>${links ? '<a href="/privacy">Privacy notice</a><a href="/terms">User agreement</a>' : ''}</footer>
${signed ? '' : ASK}</body></html>`;

/** Where a pack should go, for someone who isn't signed in. shelf-page.js fills in which pack. */
const ASK = `<dialog class="ask" aria-labelledby="ask-title"><header><h2 id="ask-title">Where should it go?</h2><form method="dialog"><button class="plain" aria-label="Close" title="Close">${icon('close')}</button></form></header>
<section>${icon('person')}<div><h3>I sign in here</h3><p>It opens on your desk, and shows the pack before anything is added.</p>
<a class="button go" data-to="here">Sign in with Google</a></div></section>
<section>${icon('home')}<div><h3>I have my own Hetu</h3><p>Your Hetu opens and shows the pack before anything is added.</p>
<form class="own" novalidate><label class="unseen" for="own">The address of your Hetu</label><input id="own" type="text" inputmode="url" placeholder="hetu.example.com" autocomplete="off" autocapitalize="off" spellcheck="false" maxlength="200" aria-describedby="own-said">
<button class="button" disabled>Open mine</button></form><p class="said" id="own-said" role="status"></p></div></section>
<section>${icon('smile')}<div><h3>I don’t have a Hetu</h3><p data-plays>Play it on a board right here, without signing in. It stays in this browser.</p><p data-saves>Save the file, for the Hetu you may have later.</p>
<div class="two"><a class="button" data-to="play">${icon('play')}Play it</a><a class="button" data-to="file" download>${icon('download')}Save the file</a></div></div></section></dialog>`;

/** o: { signed, whether someone is signed in; base, where the desk's files are; links, the privacy notice and the agreement have pages }. */
export function shelfPage(packs, o) {
  const [first, ...more] = packs;
  return page(
    { ...o, title: 'Shelf · Hetu' },
    `<main><h1>Boards to take home</h1><p class="lead">Put one on your Hetu, play it, then take it apart.</p>
${
  first
    ? `<article class="first">${card(first, `<a class="shot" href="/shelf/${first.key}">${picture(first, `The board “${first.now.name}”`)}</a>${chips(first.now)}`)}
<div class="beside"><p class="about">${esc(first.about)}</p>${box(first.now)}<div class="two">${install(first, o.signed)}<a class="button" href="/shelf/${first.key}">Look inside</a></div></div></article>`
    : '<p>Nothing is on the shelf now.</p>'
}
${
  more.length
    ? `<div class="more">${more.map((x) => card(x, `<a class="shot" href="/shelf/${x.key}">${picture(x, `The board “${x.now.name}”`)}</a>${chips(x.now)}<div class="foot"><span>${x.now.by ? `By ${esc(x.now.by)}` : ''}</span>${install(x, o.signed)}</div>`)).join('')}</div>`
    : ''
}</main>`,
  );
}

/** One pack: its picture, its cards with their code to read, what it asks for and its releases. */
export function packPage(x, o) {
  const r = x.now;
  return page(
    { ...o, title: `${r.name} · Shelf · Hetu` },
    `<main class="inside"><a class="back" href="/shelf">${icon('back')}Shelf</a><div class="cols"><div class="whole"><h1 class="unseen">${esc(r.name)}</h1>${card(x, `<div class="shot">${picture(x, `The board “${r.name}”, with its cards joined by cords`)}</div>`)}</div>
<div class="cards">${
      r.code.length
        ? `<h2>Open these and change their code</h2><ul class="rows">${r.code
            .map(
              (a, i) =>
                `<li class="code c-${esc(a.colour || 'made')}">${icon(a.icon || typeIcon('made'))}<p><b>${esc(a.name)}</b><span>${esc(a.about)}</span></p><a class="button small" href="/shelf/${x.key}/code-${i + 1}.txt" aria-label="Read the code of ${esc(a.name)}">Read it</a></li>`,
            )
            .join('')}</ul>`
        : ''
    }
${r.own.length ? `<p class="own-cards">${icon('stack')}<span>With Hetu’s own cards: ${esc(r.own.join(', '))}.</span></p>` : ''}</div>
<div class="side"><p class="about">${esc(x.about)}</p>${install(x, o.signed)}${box(r)}
<h2>What it asks for</h2>${rows(r)}<p class="note">Hetu reads this from the board itself. Its maker can’t leave anything out.</p>
<h2>Releases</h2><ul class="rows">${[...x.releases]
      .reverse()
      .map(
        (one) =>
          `<li class="label">${icon('history')}<p><b>Release ${one.n}</b><span>${esc(one.says)}</span></p><a class="button small" href="${one.path}" download aria-label="Save the file of release ${one.n}">Save the file</a></li>`,
      )
      .join(
        '',
      )}</ul><p class="note">To have a newer release, install it from here again. It comes as another board, and the one you have stays as it is.</p></div></div></main>`,
  );
}
