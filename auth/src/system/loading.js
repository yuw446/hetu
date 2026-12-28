// The loading screen: the first thing the desk's page shows, before any of its files arrive. It's part of the page
// itself, styles included, so it shows on a slow connection, and stays, with a way to try again, when a file never comes.
// desk/desk.js takes it away once the board is drawn.
import crypto from 'node:crypto';
import { NUMBERS } from '../../desk/boards/chart.js';

// The River Chart (河图) that Hetu is named after: one to ten in dots, five in the middle. Odd
// numbers are the white dots and even ones the black: on the light page odd is hollow, and on the dark page even is.
const dots = ({ n, dots }) =>
  dots.map(([x, y]) => `<circle class="${n % 2 ? 'odd' : 'even'}" cx="${x}" cy="${y}" r="2.8"/>`).join('');
const CHART = `<svg viewBox="-66 -66 132 132" aria-hidden="true">${[0, 1, 2]
  .map(
    (r) =>
      `<g class="ring r${r}">${NUMBERS.filter((x) => x.ring === r)
        .map(dots)
        .join('')}</g>`,
  )
  .join('')}</svg>`;

// The chart and the name are in the middle of the screen, between two rows of the same height. What there is to say when it
// takes long has its place in the lower one from the start, so it moves nothing when it shows.
const STALLED = '8s'; // how long before it says so
const CSS = `:root{color-scheme:light dark}:root[data-scheme=light]{color-scheme:light}:root[data-scheme=dark]{color-scheme:dark}
#loading{--bg:light-dark(#fbfaf8,#12110e);--fg:light-dark(#16150f,#ecebe4);--dim:light-dark(#6b6a62,#8e8c82);--accent:light-dark(#d8590f,#ff8a3d);position:fixed;inset:0;z-index:200;display:grid;grid-template-rows:1fr auto auto 1fr;justify-content:center;justify-items:center;padding:1.5rem;text-align:center;background:var(--bg);color:var(--fg);font:1rem/1.5 ui-sans-serif,system-ui,-apple-system,"Helvetica Neue",sans-serif;transition:opacity 160ms ease}
html{background:light-dark(#fbfaf8,#12110e)}
#loading.done{opacity:0;pointer-events:none}
#loading svg{grid-row:2;width:9rem;height:9rem;fill:none;stroke:none}
#loading .even{fill:light-dark(var(--fg),transparent);stroke:light-dark(transparent,var(--dim));stroke-width:1.2}#loading .odd{fill:light-dark(transparent,var(--fg));stroke:light-dark(var(--dim),transparent);stroke-width:1.2}
#loading .ring{animation:loading-ring 2.4s ease-in-out infinite}#loading .r1{animation-delay:.3s}#loading .r2{animation-delay:.6s}
#loading h1{grid-row:3;margin:1.5rem 0 0;font-size:1.5rem;line-height:1.25;letter-spacing:-.01em}#loading h1 span{margin-left:.35em;font-weight:400;font-size:.8em;color:var(--dim)}
#loading .foot{grid-row:4;padding-top:.75rem;max-width:20rem;overflow-wrap:anywhere;text-wrap:balance}
#loading p{margin:0 0 .75rem;color:var(--dim)}
#loading .stalled{visibility:hidden;animation:loading-say 0s ${STALLED} forwards}#loading.failed .stalled{visibility:visible;animation:none}
#loading.again .stalled{visibility:visible;animation:none}#loading.again .stalled a{visibility:hidden}
#loading.failed .ring{animation:none;opacity:.45}
#loading .stalled a{display:inline-flex;align-items:center;min-height:2.75rem;padding:0 1.1rem;border-radius:.5rem;background:var(--fg);color:var(--bg);font-weight:600;text-decoration:none}
#loading a:focus-visible{outline:2px solid var(--accent);outline-offset:2px}
@media(max-height:30rem){#loading{padding-block:.5rem}#loading svg{width:5rem;height:5rem}#loading h1{margin-top:.75rem}}
@keyframes loading-ring{0%,100%{opacity:.25}40%{opacity:1}}
@keyframes loading-say{to{visibility:visible}}
@media(prefers-reduced-motion:reduce){#loading{transition:none}#loading .ring{animation:none}}`;

/** For the page's Content-Security-Policy, which allows no other style written into the page. */
export const LOADING_STYLE_HASH = `'sha256-${crypto.createHash('sha256').update(CSS).digest('base64')}'`;
export const LOADING_STYLE = `<style>${CSS}</style>`;
export const LOADING = `<div id="loading">${CHART}<h1>Hetu<span lang="zh">河图</span></h1><div class="foot">
<noscript><p>The desk needs JavaScript. <a href="/account">Your apps and people</a> work without it.</p></noscript>
<div class="stalled"><p role="status">This is taking longer than it should.</p><a href="/">Try again</a></div></div></div>`;
