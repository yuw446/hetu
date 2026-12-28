/* global room */
// The whole way round, on a test copy of Hetu: after `sh try/up.sh`, `xvfb-run -a node try/try.mjs [folder for the pictures]`
import { createRequire } from 'module';
const { _electron } = createRequire(process.env.PLAYWRIGHT || '/opt/node22/lib/node_modules/')('playwright');
const O = process.argv[2] || '/tmp/hetu-room';
(await import('fs')).mkdirSync(O, { recursive: true });
const ROOM = new URL('..', import.meta.url).pathname.replace(/\/$/, '');
const ok = (n, v) => console.log(v ? 'ok  ' : 'FAIL', n, typeof v === 'object' ? JSON.stringify(v) : ''),
  wait = (ms) => new Promise((r) => setTimeout(r, ms)),
  U = 'http://127.0.0.1:8799',
  saved = async () => {
    const l = await fetch(U + '/login?rd=/', { redirect: 'manual' }),
      c = l.headers
        .getSetCookie()
        .map((x) => x.split(';')[0])
        .join('; ');
    return (await (await fetch(U + '/desk/api/state', { headers: { cookie: c } })).json()).boards.find(
      (b) => b.id === 'room',
    ).layout;
  };
const a = await _electron.launch({
  executablePath: ROOM + '/node_modules/electron/dist/electron',
  args: [
    ROOM + '/try/main.js',
    `--user-data-dir=${O}/profile-${Date.now()}`,
    '--no-sandbox',
    '--use-angle=swiftshader',
    '--enable-unsafe-swiftshader',
    '--ignore-gpu-blocklist',
    `--url=${U}`,
    `--start=/login?rd=${encodeURIComponent('/?board=room')}`,
  ],
  cwd: ROOM,
});
a.process().stderr.on('data', (d) => {
  const s = String(d);
  if (/rror/.test(s) && !/dbus|gpu|vaapi/i.test(s)) console.log('  ', s.slice(0, 300));
});
const was = await saved(),
  w = await a.firstWindow();
w.on('pageerror', (e) => console.log('ERR', e.message));
w.on('console', (m) => ['error', 'warning'].includes(m.type()) && console.log('  [room]', m.text().slice(0, 300)));
await w.waitForFunction(() => globalThis.room?.cards.size >= 6, null, { timeout: 40000 }).catch(() => {});
await wait(4000);
ok('cards in the room', await w.evaluate(() => [...room.cards.values()].map((k) => k.title)));
await w.keyboard.press('Enter'); // the keys, on a first visit
await w.screenshot({ path: O + '/1.png' });
const at = (id, x, y) => w.evaluate((q) => room.on(...q), [id, x, y]),
  inPage = (js) =>
    a.evaluate(({ BrowserWindow }, js) => globalThis.hetuRoom.page().webContents.executeJavaScript(js), js);
// a press on a custom card, inside its sealed frame
const box = await w.evaluate(() => {
  const k = room.cards.get('slider1');
  return [k.w, k.h];
});
let s = await at('slider1', box[0] * 0.25, box[1] * 0.55),
  e = await at('slider1', box[0] * 0.8, box[1] * 0.55);
const v0 = await inPage('document.querySelector(\'[data-id="slider1"] input[type=range]\')?.value');
const r = await inPage(
  '(()=>{const n=document.querySelector(\'[data-id="slider1"] input[type=range]\'),p=n.closest(".pane").getBoundingClientRect(),r=n.getBoundingClientRect();return [r.x-p.x,r.y-p.y,r.width,r.height]})()',
);
e = await at('slider1', r[0] + r[2] * (+v0 > 0.5 ? 0.2 : 0.85), r[1] + r[3] / 2);
await w.mouse.click(...e);
await wait(900);
const v1 = await inPage('document.querySelector(\'[data-id="slider1"] input[type=range]\')?.value');
ok('a slider pressed in 3D moves on the page', v0 !== v1 && [v0, v1]);
const n = await inPage(
  '(()=>{const n=document.querySelector(\'[data-id="ai1"] textarea\'),p=n.closest(".pane").getBoundingClientRect(),r=n.getBoundingClientRect();return [r.x-p.x,r.y-p.y,r.width,r.height]})()',
);
const before = await inPage('document.querySelector(\'[data-id="ai1"] textarea\').value');
await w.keyboard.press('Escape');
await w.mouse.click(...(await at('ai1', n[0] + n[2] / 2, n[1] + n[3] / 2)));
await wait(500);
await w.keyboard.type('Written in the room', { delay: 40 });
await wait(1500);
ok(
  'typing',
  (await inPage('document.querySelector(\'[data-id="ai1"] textarea\').value')) === before + 'Written in the room',
);
await w.keyboard.press('Escape');
const lit = await inPage('new Promise((r)=>{const n=document.querySelector(\'[data-id="scope1"]\');r(n.innerText)})');
console.log('scope:', lit.replace(/\s+/g, ' ').slice(0, 80));
await w.mouse.click(...(await at('bar1', 80, 12)));
await wait(1200);
await w.screenshot({ path: O + '/2.png' });
await w.keyboard.press('Escape');
await wait(900);
await w.mouse.click(...(await at('ai1', 60, 14)));
await wait(1200);
await w.screenshot({ path: O + '/3.png' });
const now = await saved();
ok(
  'the person’s view of the board is left alone',
  JSON.stringify(now.camera) === JSON.stringify(was.camera) && now.camera,
);
ok(
  'cards kept their places',
  now.panes.every((p) => {
    const q = was.panes.find((x) => x.id === p.id);
    return q.x === p.x && q.y === p.y;
  }),
);
console.log(
  await a.evaluate(() => {
    const s = globalThis.hetuRoom.seen,
      t = (Date.now() - s.since) / 1000;
    return `page ${s.big.join('×')}, ${(s.frames / t).toFixed(1)} pictures a second, ${(s.pixels / s.frames / 1e6).toFixed(2)} Mpx each`;
  }),
  '| room',
  (await w.evaluate(() => room.ms())).toFixed(0),
  'ms a frame',
);
await a.close();
