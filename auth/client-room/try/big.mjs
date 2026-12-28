/* global room */
// How the room holds up with a board as big as Lamplight: after `sh try/up.sh`, `xvfb-run -a node try/big.mjs [folder for the pictures] [board]`
import { createRequire } from 'module';
const { _electron } = createRequire(process.env.PLAYWRIGHT || '/opt/node22/lib/node_modules/')('playwright');
const O = process.argv[2] || '/tmp/hetu-room',
  B = process.argv[3] || 'big';
(await import('fs')).mkdirSync(O, { recursive: true });
const ROOM = new URL('..', import.meta.url).pathname.replace(/\/$/, ''),
  wait = (ms) => new Promise((r) => setTimeout(r, ms)),
  ok = (n, v) => console.log(v ? 'ok  ' : 'FAIL', n, typeof v === 'object' ? JSON.stringify(v) : '');
const a = await _electron.launch({
  executablePath: ROOM + '/node_modules/electron/dist/electron',
  args: [
    ROOM + '/try/main.js',
    `--user-data-dir=${O}/profile-${Date.now()}`,
    '--no-sandbox',
    '--use-angle=swiftshader',
    '--enable-unsafe-swiftshader',
    '--ignore-gpu-blocklist',
    '--url=http://127.0.0.1:8799',
    `--start=/login?rd=${encodeURIComponent('/?board=' + B)}`,
  ],
  cwd: ROOM,
});
const t0 = Date.now(),
  w = await a.firstWindow();
w.on('pageerror', (e) => console.log('ERR', e.message));
w.on('console', (m) => m.type() === 'error' && console.log('  [room]', m.text().slice(0, 300)));
const want = B === 'big' ? 27 : 6;
await w.waitForFunction((n) => globalThis.room?.cards.size >= n, want, { timeout: 60000 }).catch(() => {});
console.log('all cards after', Date.now() - t0, 'ms');
await wait(6000);
await w.keyboard.press('Enter'); // the keys, on a first visit
const page = (js) => a.evaluate((_, js) => globalThis.hetuRoom.page().webContents.executeJavaScript(js), js);
const bars = await page(
  `[...document.querySelectorAll('[data-id^="bar"]')].filter((n) => /stopped|Open it/.test(n.innerText)).length`,
);
ok('every light bar runs', bars === 0);
ok('every card stands in the room', (await w.evaluate(() => room.cards.size)) === want);
ok('the page has its full size', await page('[innerWidth, innerHeight]'));
const speed = async (what) => {
  await a.evaluate(() => {
    const s = globalThis.hetuRoom.seen;
    s.frames = s.sent = s.pixels = 0;
    s.since = Date.now();
  });
  await wait(8000);
  console.log(
    what.padEnd(26),
    await a.evaluate(({ app }) => {
      const s = globalThis.hetuRoom.seen,
        t = (Date.now() - s.since) / 1000;
      return `${(s.frames / t).toFixed(1)} pictures/s, ${(s.sent / t).toFixed(1)} sent, ${((s.pixels * 4) / t / 1e6).toFixed(0)} MB/s, memory ${Math.round(app.getAppMetrics().reduce((m, p) => m + p.memory.workingSetSize, 0) / 1024)} MB`;
    }),
    '| room',
    (await w.evaluate(() => room.ms())).toFixed(0),
    'ms a frame',
  );
};
await w.screenshot({ path: O + `/${B}-1.png` });
await speed('looking ahead');
const id = B === 'big' ? 'slider1' : 'slider1',
  v = `document.querySelector('[data-id="${id}"] input[type=range]').value`,
  r = await page(
    `(()=>{const n=document.querySelector('[data-id="${id}"] input[type=range]'),p=n.closest(".pane").getBoundingClientRect(),r=n.getBoundingClientRect();return [r.x-p.x,r.y-p.y,r.width,r.height]})()`,
  );
await w.evaluate((id) => {
  const p = room.cards.get(id).m.position;
  room.turn(Math.atan2(p.z, p.x), 0);
}, id);
await wait(1500);
await w.screenshot({ path: O + `/${B}-2.png` });
const v0 = await page(v),
  p = await w.evaluate((q) => room.on(...q), [id, r[0] + r[2] * (+v0 > 0.5 ? 0.2 : 0.85), r[1] + r[3] / 2]),
  t1 = Date.now();
await w.mouse.click(...p);
while ((await page(v)) === v0 && Date.now() - t1 < 8000) await wait(20);
ok(`a slider answers a press, after ${Date.now() - t1} ms`, (await page(v)) !== v0);
await speed('looking at the left edge');
await w.evaluate(() => room.turn(Math.PI, 0));
await wait(800);
await speed('back to the board');
await a.close();
