// What an address for websites shows while no page is online there: the address itself on an empty board, and a way on to Hetu. It never says whether there
// was a page before, or whose Hetu this is. It has no script, and goes out as "not found", with the headers of the websites (src/cards/site.js).
import { NUMBERS } from '../../desk/boards/chart.js';
import { escaped } from './text.js';

const CHART = `<svg viewBox="-66 -66 132 132" aria-hidden="true">${NUMBERS.map(
  ({ n, dots }) =>
    `<g class="${n % 2 ? 'odd' : 'even'}">${dots.map(([x, y]) => `<circle cx="${x}" cy="${y}" r="2.8"/>`).join('')}</g>`,
).join('')}</svg>`;

/** name: the part of the address in front of host, checked. host: Hetu's own address; without it nothing links there. hint: also say how a page gets here. */
export function parkingPage({ name, host = '', hint = false }) {
  const n = escaped(name),
    h = escaped(host),
    size = (1.25 / Math.max(name.length, 7)).toFixed(3), // of the width there is, so that most names stay on one line
    about = '<b>Hetu <span lang="zh">河图</span></b>, a personal operating interface';
  return `<!doctype html>
<html lang="en">
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex">
<title>${n}${h && `.${h}`}: nothing here yet</title>
<style>
  :root { color-scheme: light dark; --bg: #fbfaf8; --fg: #16150f; --dim: #6b6a62; --dot: #16150f24; }
  @media (prefers-color-scheme: dark) { :root { --bg: #12110e; --fg: #ecebe4; --dim: #a09e94; --dot: #ecebe41f; } }
  * { box-sizing: border-box; margin: 0; }
  body { min-height: 100vh; min-height: 100dvh; display: grid; grid-template-rows: 1fr auto; gap: 24px; padding: 24px; background: var(--bg) radial-gradient(var(--dot) 1px, transparent 1.5px) center / 24px 24px; color: var(--fg); font: 16px/1.5 Inter, system-ui, sans-serif; text-align: center; overflow-wrap: anywhere; }
  main, footer { background: var(--bg); box-shadow: 0 0 16px 16px var(--bg); } /* the board's dots stay clear of the words */
  main { place-self: center; width: min(100%, 36rem); }
  svg { display: block; width: min(48vw, 34vh, 260px); margin: 0 auto 40px; overflow: visible; stroke: var(--fg); stroke-width: 1.1; } .odd { fill: none; } .even { fill: var(--fg); }
  h1 { font-size: clamp(1.75rem, calc(min(100vw, 36rem) * ${size}), 5rem); line-height: 1.05; letter-spacing: -0.03em; font-weight: 650; }
  h1 span { display: block; margin-top: 0.5rem; font-size: 1.125rem; line-height: 1.4; letter-spacing: 0; font-weight: 400; color: var(--dim); }
  .said { margin-top: 2rem; font-size: 1.25rem; } .hint { margin-top: 0.5rem; color: var(--dim); text-wrap: balance; } b { font-weight: 600; color: var(--fg); }
  footer { place-self: center; font-size: 0.9375rem; color: var(--dim); } a { display: inline-block; padding: 11px 0; color: inherit; text-decoration: none; } a:hover b { text-decoration: underline; text-underline-offset: 3px; } a:focus-visible { outline: 2px solid var(--fg); outline-offset: 2px; border-radius: 6px; }
</style>
<main>${CHART}<h1>${n}${h && `<span>.${h}</span>`}</h1>
<p class="said">Nothing is here yet.</p>${hint ? `\n<p class="hint">Is this your Hetu? Open a card’s menu there, choose <b>Put on a website…</b> and type <b>${n}</b>.</p>` : ''}</main>
<footer>${h ? `<a href="https://${h}/">${about}</a>` : about}</footer>
</html>
`;
}
