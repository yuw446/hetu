// A desk with a light bar and two dials, whose cards are shown to friends (friends.test.js, pointers.test.js). SHOTS=folder makes pictures.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { DETAILS } from '../src/people/terms.js';
import { openDesk } from './open.js';
import { until } from './use.js';

const BAR = `<main class="card-root"><div class="card-look"><p id="n">none</p><canvas id="c" width="200" height="60"></canvas></div>
<div class="card-rows"><button id="more" class="card-go">Warmer</button></div></main><script>
  const at = (id) => document.getElementById(id), x = at('c').getContext('2d');
  let warm = 0, level = 0;
  const draw = () => { at('n').textContent = level.toFixed(2) + ' warm ' + warm; x.fillStyle = 'hsl(' + (40 - warm * 10) + ' 90% ' + Math.round(level * 60) + '%)'; x.fillRect(0, 0, 200, 60); };
  hetu.on('level', (n) => { level = n ?? 0; draw(); });
  at('more').onclick = () => { warm++; hetu.save({ warm }); draw(); };
  hetu.ready.then((s) => { warm = s?.warm || 0; draw(); });
</script>`;

/** Emails go into a file instead of out. */
const CATCHES = (file) =>
  `--import data:text/javascript,${encodeURIComponent(`import fs from 'node:fs';const f=globalThis.fetch;globalThis.fetch=async(u,o)=>{if(!String(u).includes('smtp2go'))return f(u,o);const b=JSON.parse(o.body);fs.appendFileSync(${JSON.stringify(file)},JSON.stringify({to:b.to[0],subject:b.subject,text:b.text_body})+'\\n');return new Response(JSON.stringify({data:{succeeded:1,email_id:'x'}}),{status:200,headers:{'content-type':'application/json'}});};`)}`;

export async function setUp(t, open = openDesk) {
  let mails;
  const desk = await open(
    t,
    [
      [
        'b',
        'Room',
        {
          panes: [
            { id: 'from', app: 'slider', name: 'Fade', value: 0.7, x: 0, y: 0, w: 288, h: 168 },
            { id: 'hush', app: 'slider', name: 'Hidden dial', value: 0.31, x: 0, y: 600, w: 288, h: 168 },
          ],
          cables: [],
        },
      ],
      [
        'c',
        'Sketches',
        { panes: [{ id: 'other', app: 'slider', name: 'Dim', value: 0.5, x: 0, y: 0, w: 288, h: 168 }], cables: [] },
      ],
    ],
    {
      ai: true,
      passkey: true,
      scale: 2,
      env: (base, dir) => {
        mails = path.join(dir, 'mails.jsonl');
        return {
          FRIENDS_HOST: `${base}/friends`,
          SITES_HOST: 'hetu.example.com',
          SMTP2GO_API_KEY: 'api-0123456789abcdef',
          NODE_OPTIONS: CATCHES(mails),
          ...Object.fromEntries(Object.values(DETAILS).map((name) => [name, 'x'])), // so there's a privacy notice
        };
      },
    },
  );
  const make = async (name, code, inlets, cords, at) => {
    const r = await desk.agent('artifact_make', { board: 'b', name, about: name, code, inlets, cords, ...at });
    assert.ok(r.card, JSON.stringify(r));
    return r.card;
  };
  const bar = await make(
    'Light bar',
    BAR,
    [{ name: 'level', type: 'number', label: 'Level' }],
    [{ from: 'from', out: 'level', to: 'this', in: 'level' }],
  );
  const got = () =>
    fs.existsSync(mails)
      ? fs
          .readFileSync(mails, 'utf8')
          .trim()
          .split('\n')
          .map((x) => JSON.parse(x))
      : [];
  const mail = async (n) => {
    await until('the email', got, (x) => x.length >= n);
    return got()[n - 1];
  };
  const shot = async (page, name) => {
    if (!process.env.SHOTS) return;
    await page.waitForTimeout(500);
    await page.screenshot({ path: `${process.env.SHOTS}/${name}.png` });
  };
  const visit = async (link, options = {}) => {
    const p = await (
      await desk.browser.newContext({ viewport: { width: 1100, height: 800 }, deviceScaleFactor: 2, ...options })
    ).newPage();
    p.setDefaultTimeout(8000);
    p.on('pageerror', (e) => desk.errors.push(`friend: ${e.stack || e}`));
    p.on(
      'console',
      (m) => m.type() === 'error' && !/status of 403/.test(m.text()) && desk.errors.push(`friend: ${m.text()}`),
    );
    await p.goto(link);
    return p;
  };
  return { ...desk, make, bar, mail, got, shot, visit };
}
export const passes = (page) =>
  page
    .locator('dialog.sure')
    .getByRole('button', { name: /Touch ID|passkey|Windows Hello|Face ID/ })
    .click();

/** The page a friend gets of these cards, as its owner's preview. */
export async function previewOf({ page, visit }, cards, options) {
  const link = await page.evaluate(
    async (what) => {
      const r = await fetch('/desk/api/friends/preview', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ what }),
      });
      return (await r.json()).link;
    },
    { board: 'b', cards, by: 'Fran' },
  );
  await page.locator('.show-pill', { hasText: 'Show mine' }).click({ timeout: 15_000 });
  await page.locator('.show-pill', { hasText: 'Preview' }).waitFor();
  return visit(link, options);
}
