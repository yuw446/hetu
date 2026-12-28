// What someone sees at hetu.home.test before signing in: the River Chart on a real board, with the cards that need no
// server. It's the desk itself (../desk), told by data-open to keep everything in the browser (desk/boards/local.js).
import { FOR_ALL, SERVICES } from '../../desk/custom/services.js';
import { chartSvg } from '../../desk/boards/chart.js';
import { ICON_LINKS } from './icon.js';
import { SHOWN } from '../boards/shown.js';
import { WATCH, WATCH_HASH } from './watch.js';

/** connect-src: the page can reach the AIs a visitor may have a key for (desk/agents/local-ai.js) and nothing else, Hetu's server included, whatever its scripts do.
 *  frame-src: only the sealed pages of the cards on the boards that come with Hetu (boards/shown.js). origin: where this Hetu is. */
export const openCsp = (origin) =>
  `default-src 'none'; script-src 'self' ${WATCH_HASH}; style-src 'self'; img-src 'self' data: blob:; media-src blob:; connect-src ${FOR_ALL.map((s) => `https://${SERVICES[s].host}`).join(' ')}; frame-src ${origin}${SHOWN}; form-action 'none'; base-uri 'none'; frame-ancestors 'none'`;

/** base: where the desk's files are, by version; modules: the scripts to fetch at once (server.js); shown: the address of the script with the boards that come with Hetu (boards/shown.js), '' without them; mac: the address of the page with the Mac app (mac-page.js), '' without one; links: the privacy notice and the agreement have pages (terms.js); source: where Hetu's code can be got, or ''. */
export const openPage = (
  base,
  modules,
  { links = false, shown = '', mac = '', source = '' } = {},
) => `<!doctype html><html lang="en" data-open="${shown}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<title>Hetu 河图</title>${ICON_LINKS}${WATCH}<link rel="stylesheet" href="${base}guide/card.css"><link rel="stylesheet" href="${base}desk.css"><link rel="stylesheet" href="${base}open.css">
${modules.map((f) => `<link rel="modulepreload" href="${base}${f}">`).join('')}<script type="module" src="${base}desk.js"></script></head>
<body><section class="hero" aria-label="Hetu">${chartSvg()}
<p class="hero-say" role="status"><span class="wide">Press some dots, or drag them out, to make a card.</span><span class="narrow">Tap some dots to make a card.</span></p>
<h1>Hetu <span lang="zh">河图</span></h1>
<p class="hero-about">A board for notes, live video, sound and AI. It runs in your browser, and nothing on it is sent to Hetu. AI cards use a key of your own.</p>
<a class="hero-sign" href="/login">Sign in with Google</a>
<p class="hero-invite">For Fran’s apps, by invitation.</p>
${mac ? `<p class="hero-mac"><a href="${mac}">Get Hetu for Mac, without an account</a></p>` : ''}
${links || source ? `<p class="hero-terms">${links ? '<a href="/privacy">Privacy notice</a><a href="/terms">User agreement</a>' : ''}${source ? '<a href="/source">Source code</a>' : ''}</p>` : ''}
<noscript><p class="hero-invite">The board needs JavaScript. Signing in works without it.</p></noscript></section></body></html>`;
