// The privacy notice and the user agreement (terms/*.md): their pages, and who agreed to which version. Someone who signs in is
// asked once, and again only when VERSION goes up. Nothing of this shows while a detail that only Hetu's owner can give is blank.
import fs from 'node:fs';
import { ICONS, LOGO } from '../../desk/shared/icons.js';

/** Goes up only when something important changes: everyone is then asked again. DATE is of the latest change, small ones too. */
export const VERSION = 1,
  DATE = '2026-12-29';
/** What changed, in a sentence or two, for those who agreed to the version before. */
export const CHANGED = '';
/** What the texts can't know, each from its line in .env, so that none of it is in the code: who runs this Hetu, how to reach them, the country or state they're in, the youngest age allowed, the country the server is in, the company that hosts it, a sentence or two on where backups are kept and whether they’re encrypted, and whose law applies. */
export const DETAILS = {
  who: 'TERMS_WHO',
  contact: 'TERMS_CONTACT',
  place: 'TERMS_PLACE',
  age: 'TERMS_AGE',
  server: 'TERMS_SERVER',
  host: 'TERMS_HOST',
  backups: 'TERMS_BACKUPS',
  law: 'TERMS_LAW',
};
/** And where the code is (SOURCE_URL), which none of the texts needs. */
export const detailsFrom = (env = {}) =>
  Object.fromEntries(
    Object.entries({ ...DETAILS, source: 'SOURCE_URL' }).map(([k, name]) => [k, String(env[name] ?? '').trim()]),
  );

const read = (name) => fs.readFileSync(new URL(`../terms/${name}.md`, import.meta.url), 'utf8');
/** points: an icon for each point under "In short", in order. */
export const TEXTS = {
  privacy: {
    title: 'Privacy notice',
    path: '/privacy',
    whole: 'Read the whole notice',
    icon: 'shield',
    points: ['globe', 'board', 'spark', 'eyeoff', 'person', 'mail'],
    text: read('privacy'),
  },
  agreement: {
    title: 'User agreement',
    path: '/terms',
    whole: 'Read the whole agreement',
    icon: 'book',
    points: ['pencil', 'sprout', 'key', 'heart', 'leave'],
    text: read('agreement'),
  },
};
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
/** The words, with the details in them. {name} is who runs it without what follows a comma: "Fran" of "Fran, Neotype Lab". */
const filled = (text, details) =>
  text.replace(/\{(\w+)\}/g, (_, k) =>
    k === 'name'
      ? String(details.who ?? '')
          .split(',')[0]
          .trim()
      : details[k],
  );
/** The points under "In short". */
const shortOf = (text) =>
  text
    .split(/^## /m)[1]
    .split('\n')
    .filter((l) => l.startsWith('- '))
    .map((l) => l.slice(2));

/** One line's words: **bold** and links to Hetu's own pages. */
const words = (s) =>
  esc(s)
    .replace(/\*\*(.+?)\*\*/g, '<b>$1</b>')
    .replace(/\[([^\]]+)\]\((\/[a-z]+)\)/g, '<a href="$2">$1</a>');
/** The little Markdown these texts use: headings, paragraphs, lists and tables. h: what a heading becomes. */
export function htmlOf(text, h = 'h2') {
  return text
    .trim()
    .split(/\n{2,}/)
    .map((block) => {
      const lines = block.split('\n');
      if (block.startsWith('## ')) return `<${h}>${words(block.slice(3))}</${h}>`;
      if (lines.every((l) => l.startsWith('- ')))
        return `<ul>${lines.map((l) => `<li>${words(l.slice(2))}</li>`).join('')}</ul>`;
      if (lines.every((l) => l.startsWith('|'))) {
        const [head, , ...rows] = lines.map((l) =>
          l
            .split('|')
            .slice(1, -1)
            .map((c) => words(c.trim())),
        );
        return `<table><thead><tr>${head.map((c) => `<th scope="col">${c}</th>`).join('')}</tr></thead><tbody>${rows.map((r) => `<tr>${r.map((c) => `<td>${c}</td>`).join('')}</tr>`).join('')}</tbody></table>`;
      }
      return `<p>${words(lines.join(' '))}</p>`;
    })
    .join('\n');
}

const icon = (name) => `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${ICONS[name]}"/></svg>`;
const dots = (list, r, more = '') => list.map(([x, y]) => `<circle cx="${x}" cy="${y}" r="${r}"${more}/>`).join('');
export const MARK = `<span class="mark"><svg viewBox="${LOGO.box}" aria-hidden="true"><g fill="currentColor" stroke="none">${dots(LOGO.full, 1.5)}</g>${dots(LOGO.open, 1)}</svg>Hetu <small lang="zh">河图</small></span>`;

// These pages, and the Mac app's (../system/mac-page.js), look like a board with cards on it: the desk's dots, a card's edge and its coloured bar (desk/desk.css).
export const CSS = `<style>:root{--theme:#bc5513;--dot:color-mix(in oklab,var(--fg) 14%,transparent)}@media(prefers-color-scheme:dark){:root{--theme:#ef9450;--dot:color-mix(in oklab,var(--fg) 12%,transparent)}}
body.wide{background:var(--bg) radial-gradient(circle,var(--dot) 1px,transparent 1.2px) 0 0/24px 24px;min-height:100dvh;place-items:center}body.wide main{padding:1.5rem 1.25rem}body.wide main:has(.ask){width:min(62rem,100%)}
.terms svg{flex:none;width:1.25rem;height:1.25rem;fill:none;stroke:currentColor;stroke-width:2;stroke-linecap:round;stroke-linejoin:round}.terms :is(p,li,td,b,h2,.who){overflow-wrap:anywhere}.terms b{font-weight:600}
.terms .top{flex-wrap:wrap;gap:.25rem 1rem;margin:0 0 2rem}.terms .mark{display:inline-flex;align-items:center;gap:.5rem;color:var(--fg)}.terms .mark svg{width:28px;height:28px;stroke-width:1}.terms .mark small{margin:0}.terms a:has(.mark){text-decoration:none}.terms .who{margin:0;font-size:.85rem}
.terms h1{font-size:1.75rem;margin:0 0 .25rem}.lead{color:var(--dim);margin:0 0 1.5rem}
.sheet{--a:#5f7d95;display:flex;flex-direction:column;min-width:0;background:var(--surface);border:1px solid color-mix(in oklab,var(--a) 55%,var(--rule));border-radius:var(--radius);box-shadow:var(--shadow)}.sheet.agreement{--a:#6f9a4e}
.sheet>h2{display:flex;align-items:center;gap:.6rem;margin:0;padding:.6rem 1rem;font-size:1rem;letter-spacing:0;text-transform:none;color:var(--fg);border-bottom:1px solid var(--rule);border-radius:calc(var(--radius) - 1px) calc(var(--radius) - 1px) 0 0;background:color-mix(in oklab,var(--a) 10%,var(--surface))}.sheet>h2 svg,.points svg{color:var(--a)}
.pair{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,22rem),1fr));gap:1.5rem}.pair:has([open]){align-items:start}
.points{list-style:none;margin:0;padding:1.25rem 1rem;display:grid;gap:1rem}.points li{display:grid;grid-template-columns:auto minmax(0,1fr);gap:0 .75rem;line-height:1.4}.points svg{margin-top:.1rem}.points b{display:block;text-wrap:balance}.points span{display:block;color:var(--dim);font-size:.925rem;text-wrap:pretty}
details{margin-top:auto;border-top:1px solid var(--rule)}summary{display:flex;align-items:center;gap:.5rem;min-height:2.75rem;padding:0 1rem;font-size:.925rem;color:var(--dim);cursor:pointer;list-style:none;border-radius:0 0 var(--radius) var(--radius)}summary::-webkit-details-marker{display:none}summary:hover{color:var(--fg);background:color-mix(in oklab,var(--fg) 5%,transparent)}summary svg{margin-left:auto;transition:transform 200ms}[open]>summary svg{transform:rotate(180deg)}
.whole{max-height:min(26rem,50vh);overflow:auto;overscroll-behavior:contain;padding:0 1rem 1rem;border-top:1px solid var(--rule);font-size:.925rem}
.text :is(h2,h3){font-size:1.05rem;line-height:1.3;letter-spacing:0;text-transform:none;color:var(--fg);margin:1.75rem 0 .4rem}.text :is(h2,h3):first-child{margin-top:1rem}.text ul{margin:.5rem 0;padding-left:1.2rem}.text li{margin:.35rem 0}
.text table{width:100%;border-collapse:collapse;margin:.75rem 0}.text :is(th,td){text-align:left;vertical-align:top;padding:.5rem .75rem .5rem 0;border-top:1px solid var(--rule);width:50%}.text th{border-top:0;font-size:.85rem;font-weight:500;color:var(--dim)}.sheet>.text{padding:.25rem 1.25rem 1.5rem}
.foot{display:flex;flex-wrap:wrap;align-items:center;gap:.75rem 1.5rem;margin-top:1.5rem;padding:.9rem 1rem;background:var(--surface);border:1px solid var(--rule);border-radius:var(--radius);box-shadow:var(--shadow)}.foot p{flex:1 1 min(100%,20rem);min-width:0;margin:0;font-size:.925rem;line-height:1.45}
.foot div{display:flex;flex-wrap:wrap;gap:.5rem}.foot form{margin:0}.foot button{min-height:2.75rem;padding:0 1.1rem}.foot button.primary{background:var(--theme);border-color:var(--theme);color:var(--surface);font-weight:550}.foot button.primary:hover{background:color-mix(in oklab,var(--theme) 88%,var(--fg))}.foot button:not(.primary){background:transparent}
@media(min-height:40rem){.foot{position:sticky;bottom:1rem}}
@media(max-width:40rem){.terms .top{margin-bottom:1.5rem}.pair{gap:1rem}.foot{bottom:0;margin:1.5rem -1.25rem -1.5rem;padding:.75rem 1.25rem max(.75rem,env(safe-area-inset-bottom));border-width:1px 0 0;border-radius:0}.foot div,.foot form{flex:1 1 auto}.foot button{width:100%}}@media(prefers-reduced-motion:reduce){summary svg{transition:none}}</style>`;

/** auth: from core.js. isOwner: whoever runs this Hetu isn't asked. page: how Hetu's plain pages look. baseOrigin: Hetu's address, for the links an AI passes on. */
export function makeTerms({
  db,
  trail,
  auth: { isOwner, page, baseOrigin: base = '' },
  details = detailsFrom(),
  version = VERSION,
  changed = CHANGED,
  now = Date.now,
}) {
  db.exec(
    'CREATE TABLE IF NOT EXISTS agreed (email TEXT NOT NULL, version INTEGER NOT NULL, at INTEGER NOT NULL, PRIMARY KEY (email, version));',
  );
  const last = db.prepare('SELECT version, at FROM agreed WHERE email = ? ORDER BY version DESC LIMIT 1'),
    add = db.prepare('INSERT OR IGNORE INTO agreed (email, version, at) VALUES (?, ?, ?)');
  const who = (email) => String(email).toLowerCase(),
    ready = Object.keys(DETAILS).every((k) => String(details[k] ?? '').trim());
  const texts = Object.fromEntries(Object.entries(TEXTS).map(([k, t]) => [k, { ...t, text: filled(t.text, details) }]));
  const short = Object.fromEntries(Object.entries(texts).map(([k, t]) => [k, shortOf(t.text)]));
  const day = new Date(`${DATE}T12:00:00Z`).toLocaleDateString('en-US', { dateStyle: 'long', timeZone: 'UTC' });

  /** Whether this person still has to agree before they go on. */
  const needs = (email) => ready && !!email && !isOwner(email) && (last.get(who(email))?.version ?? 0) < version;
  /** They pressed "I agree" under this version. False when the page they had was of an older one. */
  function agree(email, v) {
    if (!ready || Number(v) !== version) return false;
    if (add.run(who(email), version, now()).changes) trail.tell({ do: 'agreed', who: who(email), version }, 'grant');
    return true;
  }
  /** For the desk: the short summaries, when the texts last changed, and when this person agreed or that they're the owner, who isn't asked. Null while there's nothing to show. */
  const forDesk = (email) =>
    ready
      ? isOwner(email)
        ? { date: DATE, short, agreed: null, owner: true }
        : { date: DATE, short, agreed: last.get(who(email))?.at ?? null }
      : null;
  /** Where a person agrees. */
  const agreeAt = `${base}/agree`;
  const full = (text) => text.replaceAll('](/', `](${base}/`);
  /**
   * For an AI: the points of both texts, or all of one, with their version and date, and how its person stands to them. It only tells, and agrees to nothing.
   * The points leave out the first one on privacy, as the page that asks does: it's for people who haven't signed in.
   */
  function forAgent(email, args) {
    const whole = args?.whole ?? '';
    if (!ready) return { status: 404, message: 'This Hetu has no privacy notice.' };
    if (whole && !Object.hasOwn(texts, whole))
      return { status: 400, message: `whole is one of: ${Object.keys(texts).join(', ')}.` };
    const before = last.get(who(email)),
      waits = needs(email);
    return {
      status: 200,
      version,
      last_changed: DATE,
      ...(changed ? { what_changed: changed } : {}),
      person: isOwner(email)
        ? { runs_this_hetu: true, asked_to_agree: false }
        : {
            agreed_to_this_version: !waits,
            ...(before ? { last_agreed: { version: before.version, on: new Date(before.at).toISOString() } } : {}),
            ...(waits
              ? {
                  next: `They haven’t agreed to this version. They do it themselves, at ${agreeAt}. You can’t do it for them.`,
                }
              : {}),
          },
      ...(whole
        ? { title: texts[whole].title, link: base + texts[whole].path, text: full(texts[whole].text) }
        : {
            texts: Object.entries(texts).map(([k, t]) => ({
              whole: k,
              title: t.title,
              link: base + t.path,
              in_short: short[k].slice(k === 'privacy' ? 1 : 0).map((l) => l.replaceAll('**', '')),
            })),
            about:
              'These are the main points only. Read all of a text, with whole, before you answer something they don’t settle.',
          }),
    };
  }
  const nameOf = (t) => `<h2>${icon(t.icon)}${t.title}</h2>`;
  /** The page of one text, for anyone. */
  const textPage = (name) => {
    const t = texts[name],
      other = texts[name === 'privacy' ? 'agreement' : 'privacy'];
    return page(
      t.title,
      `${CSS}<div class="terms"><header class="top"><a href="/">${MARK}</a><a href="${other.path}">${other.title}</a></header>
<h1>${t.title}</h1><p class="lead">Version ${version}, ${day}</p><article class="sheet ${name}"><div class="text">${htmlOf(t.text)}</div></article></div>`,
      { wide: true },
    );
  };
  /** One text as a card: its points, and all of it folded up under them. The first point on privacy is for people who haven't signed in. */
  function sheet(name) {
    const t = texts[name],
      points = short[name]
        .map((l, i) => [t.points[i], /^\*\*(.+?)\*\* (.+)$/.exec(l)])
        .slice(name === 'privacy' ? 1 : 0);
    return `<section class="sheet ${name}">${nameOf(t)}<ul class="points">${points.map(([sign, [, main, more]]) => `<li>${icon(sign)}<div><b>${esc(main)}</b><span>${esc(more)}</span></div></li>`).join('')}</ul>
<details><summary>${t.whole}${icon('unfold')}</summary><div class="whole text" tabindex="0" role="region" aria-label="${t.title}">${htmlOf(t.text.slice(t.text.indexOf('\n## ')), 'h3')}</div></details></section>`;
  }
  /** The page that asks. rd: where they go afterwards, checked already. */
  function askPage(email, rd) {
    const before = last.get(who(email));
    return page(
      'Before you start',
      `${CSS}<div class="terms ask"><header class="top">${MARK}<p class="who">Signed in as ${esc(email)}</p></header>
<h1>${before ? 'Something changed' : 'Before you start'}</h1><p class="lead">${before ? esc(changed || 'The privacy notice or the user agreement has changed.') : 'What matters most about your data, and about using Hetu.'}</p>
<div class="pair">${sheet('privacy')}${sheet('agreement')}</div>
<div class="foot"><p>By pressing “I agree”, you say that you’re at least ${esc(details.age)}, that you’ve read the privacy notice, and that you accept the user agreement.</p>
<div><form method="post" action="/agree"><input type="hidden" name="version" value="${version}"><input type="hidden" name="rd" value="${esc(rd)}"><button class="primary">I agree</button></form>
<form method="post" action="/logout"><button>Not now, sign out</button></form></div></div></div>`,
      { wide: true },
    );
  }
  /** Who runs this Hetu, in short, as the texts call them. */
  const name = ready ? filled('{name}', details) : '';
  return { source: details.source || '', ready, name, needs, agree, agreeAt, forDesk, forAgent, textPage, askPage };
}
