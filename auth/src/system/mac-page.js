// The Mac app for someone without an account: the page that offers it (/mac), and its file. The open board links here (open.js).
// It has limits of its own (open-update.js), apart from those of the updates: however many fetch it here, the apps still get their fixes.
import { ICONS } from '../../desk/shared/icons.js';
import { CSS, MARK } from '../people/terms.js';
import { makeOpenUpdate } from './open-update.js';

export const MAC = '/mac',
  FILE = '/mac/Hetu-Client.dmg';

const icon = (name) => `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${ICONS[name]}"/></svg>`,
  esc = (s) => String(s).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const POINTS = [
    ['laptop', 'Your boards stay on your Mac', 'You need no account, and they open without internet.'],
    ['spark', 'AI cards ask a model on your Mac', 'Get one with Ollama or LM Studio. A paid AI needs an account.'],
    [
      'board',
      'You can bring your board from here',
      'In its menu, press Save a copy to a file. In the app’s Settings, open that file under Copies.',
    ],
  ],
  // Apple's own way for an app it hasn't checked: https://support.apple.com/en-us/102445
  STEPS = [
    'Open the file and drag Hetu Client to Applications.',
    'Open Hetu Client. Apple hasn’t checked this app, so your Mac stops it the first time.',
    'If you trust it, open System Settings, then Privacy &amp; Security. Scroll down and press Open Anyway.',
    'In the app’s Settings window, press Use it on this Mac.',
  ];
const OWN = `<style>.sheet.mac{--a:#5f7d95;max-width:34rem;margin:0 auto}.terms:has(.mac){max-width:34rem;margin:0 auto}
.get{padding:1rem;border-top:1px solid var(--rule);text-align:center}.get a{display:inline-flex;align-items:center;justify-content:center;gap:.5rem;min-height:2.75rem;padding:0 1.25rem;border-radius:var(--radius);background:var(--theme);color:var(--surface);font-weight:600;text-decoration:none}.get a:hover{background:color-mix(in oklab,var(--theme) 88%,var(--fg))}
.get p{margin:.6rem 0 0;color:var(--dim);font-size:.925rem;text-wrap:balance}.get .warn{margin:0 0 .9rem;color:var(--danger)}
.steps{margin:0;padding:1.25rem 1rem 1.25rem 2.5rem;border-top:1px solid var(--rule);display:grid;gap:.6rem;line-height:1.45}.steps li::marker{color:var(--dim)}
.get .there{display:none;color:var(--fg)}@media(hover:none) and (pointer:coarse){.get .there{display:block}}@media(max-width:40rem){.get a{width:100%}}</style>`;

/** The version in a signed text (client-files/sign.js). */
const versionIn = (text) => text.split('\n')[2];

/** page: how Hetu's plain pages look (people/core.js). */
export function makeMacPage({ page, app = makeOpenUpdate() }) {
  /** Whether there's an app for everyone. Without one nothing links here. */
  const ready = () => !!app.about();
  /** problem: why the file wasn't sent. */
  const show = (problem = '') =>
    page(
      'Hetu for Mac',
      `${CSS}${OWN}<div class="terms"><header class="top"><a href="/">${MARK}</a></header>
<h1>Hetu for Mac</h1><p class="lead">Boards of your own, without an account.</p>
<section class="sheet mac"><ul class="points">${POINTS.map(([sign, main, more]) => `<li>${icon(sign)}<div><b>${main}</b><span>${more}</span></div></li>`).join('')}</ul>
<div class="get">${problem ? `<p class="warn" role="alert">${esc(problem)}</p>` : ''}<a href="${FILE}">${icon('download')}Download for Mac</a>
<p>Version ${esc(versionIn(app.about().text))}. For a Mac with an Apple chip and macOS 13 or later.</p><p class="there">Open this page on your Mac to get it.</p></div>
<ol class="steps">${STEPS.map((s) => `<li>${s}</li>`).join('')}</ol></section></div>`,
      { wide: true },
    );
  /** Send the file, or answer { status, page } with why not. */
  function send(ip, res) {
    const no = app.send(ip, res, 'Hetu-Client.dmg');
    return no && { status: no.status, page: show(no.error) };
  }
  return { ready, show, send };
}
