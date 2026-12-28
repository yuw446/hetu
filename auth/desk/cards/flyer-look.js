// What an Invite page looks like: the one place for both the page that guests open (src/cards/flyers.js) and the picture of it on the card
// (flyer.js), so what goes online is what was shown. A page is { look, title, words, when, where, bring, reply }, all plain text, and
// maybe a picture. There are no scripts in it, and nothing on it comes from anywhere but Hetu.

export const LOOKS = [
  ['comic', 'Comic'],
  ['stripes', 'Stripes'],
  ['pond', 'Pond'],
  ['hologram', 'Hologram'],
];
/** The most characters of each part. */
export const FIELDS = { title: 80, words: 600, when: 80, where: 120, bring: 120, reply: 200 };
export const MAX_GUESTS = 200,
  MAX_GUEST = 60; // guests of one page, and characters of a name
/** Text as a page may hold it, cut between two characters: no control characters, and none that turn the direction of what follows. */
export const plain = (s, most) =>
  String(s ?? '')
    .replace(/\r\n?/g, '\n')
    .replace(/[\u0000-\u0009\u000b-\u001f\u007f\u202a-\u202e\u2066-\u2069]/g, '')
    .slice(0, most)
    .replace(/[\ud800-\udbff]$/, '')
    .toWellFormed();
/** A guest's name, on one line. */
export const nameOf = (s) => plain(typeof s === 'string' ? s.replace(/\s+/g, ' ') : '', MAX_GUEST).trim();
/** Each guest once, as { key, name }. The key stays the same when the name changes, if they came as rows. */
const once = (all) => {
  const seen = new Set();
  return all.filter((g) => g.name && !seen.has(g.key) && seen.add(g.key)).slice(0, MAX_GUESTS);
};
/** Names typed one to a line. */
export const typedGuests = (text) =>
  once(
    String(text ?? '')
      .split('\n')
      .map((l) => ({ key: `name:${nameOf(l).toLowerCase()}`, name: nameOf(l) })),
  );
/** The rows of a Records card, as they come by a cord: the column Name or Guest, or else the first with text in it. Nothing else of a row is read. */
export function rowGuests(text) {
  let rows;
  try {
    rows = JSON.parse(text);
  } catch {
    rows = null;
  }
  if (!Array.isArray(rows)) return typedGuests(text);
  const columns =
    rows.length && rows[0] && typeof rows[0] === 'object' ? Object.keys(rows[0]).filter((k) => k !== 'id') : [];
  const column =
    columns.find((k) => /^(name|guest)$/i.test(k.trim())) ?? columns.find((k) => typeof rows[0][k] === 'string');
  return once(
    rows
      .filter((r) => typeof r?.id === 'string')
      .map((r) => ({ key: `row:${r.id.slice(0, 40)}`, name: nameOf(r[column]) })),
  );
}
export const FONTS = { shrikhand: ['Shrikhand', '400'], outfit: ['Outfit', '400 800'] };
export const fontAt = (file) => `/i/fonts/${file}.woff2`;
/** An address for answers: one, and nothing in it that could add to the mail (a comma, a question mark, a line break). */
export const isMail = (s) => /^[A-Za-z0-9._+'-]{1,64}@[A-Za-z0-9-]+(\.[A-Za-z0-9-]+)+$/.test(s);
/** The guests with their addresses as rows, for the cards after this one. A row's id is that of the row the guest came from. */
export const rowsOut = (guests) =>
  guests.map((g) => ({
    id: g.key.startsWith('row:') ? g.key.slice(4) : g.key || 'everyone',
    Name: g.name,
    Link: g.link,
  }));
const mailto = (to, subject) =>
  `mailto:${encodeURIComponent(to).replace('%40', '@')}?subject=${encodeURIComponent(subject)}`;

// A string of pearls that hangs across the label, for Stripes.
const NECKLACE = (() => {
  const wide = 430,
    y = (x) => (x < 0 || x > wide ? 8 : 84 - 76 * ((2 * x) / wide - 1) ** 2),
    pearls = [];
  for (let x = -6; x < wide + 6; x += 15.2 / Math.hypot(1, (y(x + 0.5) - y(x)) / 0.5))
    pearls.push(['circle', { cx: x.toFixed(1), cy: y(x).toFixed(1), r: '7.5', fill: 'url(#pearl)' }]);
  const stop = (offset, color) => ['stop', { offset, 'stop-color': color }];
  return [
    'svg',
    { class: 'pearls', viewBox: '0 0 430 100', 'aria-hidden': 'true' },
    [
      'defs',
      {},
      [
        'radialGradient',
        { id: 'pearl', cx: '.35', cy: '.3', r: '.8' },
        stop('0', '#fff'),
        stop('.5', '#f1e8de'),
        stop('1', '#9b8c7f'),
      ],
    ],
    ...pearls,
  ];
})();
const DRAWN = new Set(['svg', 'defs', 'radialGradient', 'stop', 'circle']);
/** The page as nested lists: [tag, attributes, ...what's in it]. guest: the name of whoever it's for, or ''. picture: its address, or ''. */
export function outline({ look, title, words, when, where, bring, reply }, { guest = '', picture = '' } = {}) {
  const name = title.trim() || 'You’re invited',
    fact = (k, v) => (v.trim() ? ['div', { class: 'fact' }, ['dt', {}, k], ['dd', {}, v.trim()]] : null);
  const facts = [fact('When', when), fact('Where', where), fact('Bring', bring)].filter(Boolean);
  return [
    'main',
    { class: `flyer ${LOOKS.some(([k]) => k === look) ? look : LOOKS[0][0]}${picture ? '' : ' bare'}` },
    picture ? ['div', { class: 'art' }, ['img', { src: picture, alt: '' }]] : null,
    [
      'div',
      { class: 'say' },
      guest ? ['h1', {}, ['span', { class: 'who' }, `${guest},`], name] : ['h1', {}, name],
      look === 'stripes' ? NECKLACE : null,
      words.trim() ? ['p', {}, words.trim()] : null,
      facts.length ? ['dl', {}, ...facts] : null,
      isMail(reply.trim())
        ? [
            'div',
            { class: 'answer' },
            [
              'a',
              { class: 'yes', href: mailto(reply.trim(), `${name}: ${guest ? `${guest} is` : 'I’m'} coming`) },
              'I’m coming',
            ],
            [
              'a',
              { class: 'no', href: mailto(reply.trim(), `${name}: ${guest || 'I'} can’t make it`) },
              'I can’t make it',
            ],
          ]
        : null,
    ].filter(Boolean),
  ].filter(Boolean);
}
const safe = (s) => String(s).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
/** The same as HTML, for the server. Every text and every attribute is escaped. */
export const toHtml = (n) =>
  typeof n === 'string'
    ? safe(n)
    : `<${n[0]}${Object.entries(n[1])
        .map(([k, v]) => ` ${k}="${safe(v)}"`)
        .join('')}>${n[0] === 'img' ? '' : `${n.slice(2).map(toHtml).join('')}</${n[0]}>`}`;
/** And as elements, for the card. */
export function toNode(n, doc = document) {
  if (typeof n === 'string') return doc.createTextNode(n);
  const e = DRAWN.has(n[0]) ? doc.createElementNS('http://www.w3.org/2000/svg', n[0]) : doc.createElement(n[0]);
  for (const [k, v] of Object.entries(n[1])) e.setAttribute(k, v);
  e.append(...n.slice(2).map((x) => toNode(x, doc)));
  return e;
}

// It measures by its own width (cqi), so the picture of it on a card is laid out as on a phone.
export const CSS = `
.flyer, .flyer * { box-sizing: border-box; }
.flyer { margin: 0; min-height: 100%; display: grid; align-content: center; font: 500 18px/1.45 Outfit, system-ui, sans-serif; overflow-wrap: anywhere; }
.flyer :is(h1, p, dl, dd) { margin: 0; } .flyer p { white-space: pre-line; } .flyer h1 { text-wrap: balance; } .flyer .who { display: block; }
.flyer img { display: block; width: 100%; height: auto; } .flyer dt { font-weight: 500; } .flyer dd { font-weight: 700; font-size: 22px; line-height: 1.2; text-wrap: balance; }
.flyer a:focus-visible { outline: 3px solid currentColor; outline-offset: 3px; }
.flyer .answer { display: grid; justify-items: center; gap: 4px; } .flyer .yes { display: block; text-decoration: none; text-align: center; font-weight: 700; font-size: 21px; } .flyer .no { padding: 10px; color: inherit; }

.stripes { color: #141a33; padding: 18px 18px 22px; justify-items: center; gap: 20px; background: repeating-linear-gradient(#141a33 0 26px, #fff 26px 36px); }
.stripes .art { width: min(62cqi, 330px); rotate: -4deg; } .stripes .art img { border: 7px solid #fff; border-radius: 22px; box-shadow: 0 5px 14px rgb(0 0 0 / .45); background: #fff; }
.stripes .say { position: relative; width: 100%; max-width: 440px; background: #fff; border-radius: 16px; box-shadow: 0 0 0 3px #141a33; outline: 2px dashed #b9bccb; outline-offset: -10px; padding: 96px 26px 20px; display: grid; gap: 14px; text-align: center; }
.stripes .pearls { position: absolute; left: -18px; top: -10px; width: calc(100% + 36px); filter: drop-shadow(0 3px 3px rgb(20 26 51 / .35)); }
.stripes h1 { font: 400 clamp(30px, 12.6cqi, 50px)/1.02 Shrikhand, Georgia, serif; color: #c91a26; rotate: -4deg; margin-bottom: 8px; }
.stripes dl { display: grid; gap: 10px; } .stripes .yes { width: 100%; padding: 13px; border-radius: 99px; background: #c91a26; color: #fff; } .stripes .answer { width: 100%; }

.pond { color: #e9f3ee; padding: 26px 22px 34px; justify-items: center; gap: 22px; text-align: center; background: #06302f radial-gradient(circle at 50% 38%, #127a70, #0a4b49 55%, #06302f); }
.pond .art { position: relative; width: min(76cqi, 400px); } .pond .art img { aspect-ratio: 1; object-fit: cover; border-radius: 50%; box-shadow: 0 0 60px rgb(255 190 90 / .35); }
.pond .art::before, .pond .art::after { content: ""; position: absolute; inset: 0; border: 1.5px solid rgb(233 243 238 / .4); border-radius: 50%; animation: flyer-wave 9s ease-out infinite; } .pond .art::after { animation-delay: -4.5s; }
.pond .say { display: grid; justify-items: center; gap: 16px; max-width: 34ch; } .pond h1 { font: 400 clamp(32px, 11cqi, 52px)/1.05 Shrikhand, Georgia, serif; color: #ffe2a0; }
.pond dl { display: grid; gap: 10px; } .pond dt { color: #bcd9d2; } .pond .yes { padding: 13px 32px; border-radius: 99px; background: #ffe2a0; color: #3a1a00; box-shadow: 0 0 34px rgb(255 200 90 / .4); }

.hologram { position: relative; isolation: isolate; color: #d9efff; padding: 24px 22px 34px; justify-items: center; gap: 20px; text-align: center; background: #07060f radial-gradient(ellipse 90% 60% at 50% 34%, #2a1650, #110b26 58%, #07060f); }
.hologram::after { content: ""; position: absolute; inset: 0; z-index: 1; pointer-events: none; background: repeating-linear-gradient(rgb(4 4 14 / .3) 0 1px, transparent 1px 4px); }
.hologram .art { position: relative; width: min(82cqi, 430px); padding-bottom: 34px; } .hologram .art img { aspect-ratio: 1; object-fit: cover; -webkit-mask: radial-gradient(closest-side, #000 66%, transparent); mask: radial-gradient(closest-side, #000 66%, transparent); }
.hologram .art::before { content: ""; position: absolute; left: 14%; right: 14%; bottom: 6px; height: 44px; border-radius: 50%; border: 2px solid #6fe3ff; background: radial-gradient(closest-side, rgb(111 227 255 / .55), rgb(255 110 214 / .14)); box-shadow: 0 0 34px rgb(111 227 255 / .5), inset 0 0 18px rgb(255 110 214 / .5); }
.hologram .art::after { content: ""; position: absolute; left: 14%; right: 14%; bottom: 6px; height: 44px; border-radius: 50%; border: 1.5px solid #ff7bd8; animation: flyer-wave 9s ease-out infinite; }
.hologram .say { display: grid; justify-items: center; gap: 16px; max-width: 34ch; } .hologram h1 { font: 800 clamp(30px, 11.4cqi, 54px)/1 Outfit, system-ui, sans-serif; letter-spacing: -.02em; color: #f3fbff; text-shadow: -2px 0 rgb(75 220 255 / .85), 2px 0 rgb(255 84 200 / .85), 0 0 26px rgb(150 130 255 / .75); } .hologram .who { color: #a9efff; }
.hologram dl { display: grid; gap: 10px; } .hologram dt { color: #ff9be2; } .hologram dd { color: #f3fbff; }
.hologram .answer { position: relative; z-index: 2; } .hologram .yes { padding: 12px 32px; border-radius: 8px; border: 2px solid #6fe3ff; background: rgb(111 227 255 / .16); color: #eafaff; box-shadow: 0 0 26px rgb(111 227 255 / .4), inset 0 0 16px rgb(255 110 214 / .3); }

.comic { color: #14211f; padding: 14px 14px 20px; gap: 12px; background: #f6efe0 radial-gradient(circle, rgb(15 95 103 / .2) 2px, transparent 2.4px) 0 0 / 16px 16px; }
.comic .art { border: 4px solid #14211f; background: #0f5f67; } .comic .say { display: grid; gap: 12px; }
.comic h1 { justify-self: start; margin: -46px 0 0 12px; z-index: 1; padding: 8px 14px; border: 3px solid #14211f; background: #c9430f; color: #fff; font: 800 clamp(26px, 8.4cqi, 42px)/1.05 Outfit, system-ui, sans-serif; box-shadow: 5px 5px 0 rgb(20 33 31 / .35); } .comic.bare h1 { margin: 0; } .comic .who { font-size: 1.3em; line-height: 1; color: #ffe9b0; }
.comic :is(p, .fact) { border: 4px solid #14211f; padding: 12px 14px; background: #f6efe0; } .comic dl { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(9rem, 100%), 1fr)); gap: 12px; }
.comic .fact:first-child { background: #ffd05a; } .comic .fact:nth-child(3) { grid-column: 1 / -1; background: #0f5f67; color: #f6efe0; }
.comic :is(.art, h1, p, .fact, .yes) { animation: flyer-in .5s cubic-bezier(.2, 1.3, .4, 1) backwards; } .comic p { animation-delay: .1s; } .comic .fact { animation-delay: .2s; } .comic .fact + .fact { animation-delay: .3s; } .comic .yes { animation-delay: .45s; }
.comic .answer { justify-items: stretch; text-align: center; } .comic .yes { padding: 13px; border: 4px solid #14211f; background: #c9430f; color: #fff; box-shadow: 6px 6px 0 #14211f; margin: 0 6px 6px 0; }

@keyframes flyer-wave { from { scale: 1; opacity: .9; } to { scale: 1.35; opacity: 0; } }
@keyframes flyer-in { from { translate: 0 36px; opacity: 0; } }
@container (min-width: 760px) {
  .flyer:not(.bare) { grid-template-columns: minmax(0, 1fr) minmax(0, 1fr); align-items: center; }
  .stripes:not(.bare) { justify-content: center; grid-template-columns: minmax(0, 480px) minmax(0, 430px); } .stripes:not(.bare) { gap: 40px; } .stripes .art { width: 100%; }
  .hologram:not(.bare) { gap: 60px; justify-content: center; grid-template-columns: minmax(0, 460px) minmax(0, 420px); } .hologram:not(.bare) .say { justify-items: start; text-align: left; } .hologram:not(.bare) .answer { justify-items: start; } .hologram:not(.bare) .no { padding-left: 0; } .hologram .art { width: 100%; }
  .pond:not(.bare) { gap: 60px; justify-content: center; grid-template-columns: minmax(0, 440px) minmax(0, 420px); } .pond:not(.bare) .say { justify-items: start; text-align: left; } .pond .art { width: 100%; }
  .comic { justify-content: center; } .comic:not(.bare) { grid-template-columns: minmax(0, 620px) minmax(0, 420px); } .comic:not(.bare) h1 { margin: 0; } .comic.bare { grid-template-columns: minmax(0, 620px); }
}
@media (prefers-reduced-motion: reduce) { .flyer *, .flyer *::before, .flyer *::after { animation: none !important; } }
`;
