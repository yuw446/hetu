/* global room, hetu */
// Signing in, questions, links and signing out, on a test copy: after `sh try/up.sh`, `xvfb-run -a node try/signin.mjs [folder for the pictures]`
// The browser is played by fetch with a cookie jar, and the test copy signs in without Google.
import { createRequire } from 'module';
import { spawnSync } from 'child_process';
import fs from 'fs';
const { _electron } = createRequire(process.env.PLAYWRIGHT || '/opt/node22/lib/node_modules/')('playwright'),
  O = process.argv[2] || '/tmp/hetu-room',
  U = 'http://127.0.0.1:8799',
  ROOM = new URL('..', import.meta.url).pathname.replace(/\/$/, ''),
  E = ROOM + '/node_modules/electron/dist/electron';
fs.mkdirSync(O, { recursive: true });
const ok = (n, v) => {
    if (!v) process.exitCode = 1;
    console.log(v ? 'ok  ' : 'FAIL', n);
  },
  wait = (ms) => new Promise((r) => setTimeout(r, ms));
for (const x of [
  '--remote-debugging-port=9333',
  '--user-data-dir=/tmp/other',
  '--proxy-server=evil:1',
  '--url=https://evil.example',
  'https://evil.example',
]) {
  const r = spawnSync(E, [ROOM, x, '--no-sandbox'], { timeout: 20000 });
  ok(
    `the program ends when started with ${x}`,
    r.status === 2 && String(r.stderr).includes(`start with ${x.split('=')[0]}.`),
  );
}

const jar = new Map(),
  browse = async (url, o = {}) => {
    for (let i = 0; i < 9; i++) {
      const r = await fetch(new URL(url, U), {
        redirect: 'manual',
        ...o,
        headers: {
          ...o.headers,
          ...(url.startsWith('http://127.0.0.1:8799') || url.startsWith('/')
            ? { cookie: [...jar].map((x) => x.join('=')).join('; ') }
            : {}),
        },
      });
      for (const c of r.headers.getSetCookie()) {
        const [k, ...v] = c.split(';')[0].split('=');
        jar.set(k, v.join('='));
      }
      if (![302, 303].includes(r.status)) return { status: r.status, text: await r.text() };
      url = r.headers.get('location');
      o = {};
    }
  };
const profile = `${O}/profile-${Date.now()}`,
  a = await _electron.launch({
    executablePath: E,
    args: [
      ROOM + '/try/main.js',
      `--user-data-dir=${profile}`,
      '--no-sandbox',
      '--use-angle=swiftshader',
      '--enable-unsafe-swiftshader',
      '--ignore-gpu-blocklist',
      `--url=${U}`,
    ],
    cwd: ROOM,
  });
const w = await a.firstWindow();
w.on('pageerror', (e) => console.log('ERR', e.message));
w.on(
  'console',
  (m) =>
    ['error', 'warning'].includes(m.type()) &&
    !/GPU stall|GL Driver/.test(m.text()) &&
    console.log('  [room]', m.text().slice(0, 300)),
);
const main = (f, x) => a.evaluate(f, x),
  inPage = (js) => main((_, js) => globalThis.hetuRoom.page().webContents.executeJavaScript(js), js),
  door = () =>
    w.evaluate(() => (document.getElementById('door').hidden ? 'in' : document.getElementById('door').dataset.at)),
  note = () => w.evaluate(() => document.getElementById('door').innerText);
const until = async (f, ms = 25000) => {
  for (const t = Date.now(); Date.now() - t < ms; await wait(100)) if (await f().catch(() => false)) return true;
  return false;
};
async function into() {
  await w.click('#door button');
  await until(async () => (await main(() => globalThis.hetuRoom.asked.length)) > 0);
  const url = await main(() => globalThis.hetuRoom.asked.pop()),
    q = new URL(url).searchParams;
  const p = await browse(url),
    id = p.text.match(/name="id" value="([\w-]{43})"/)?.[1];
  return {
    url,
    q,
    page: p.text,
    allow: (yes = '1') =>
      browse('/app/allow', {
        method: 'POST',
        headers: { origin: U, 'content-type': 'application/x-www-form-urlencoded' },
        body: `id=${id}&allow=${yes}`,
      }),
  };
}
ok('it asks to sign in first', await until(async () => (await door()) === 'out'));
await w.screenshot({ path: O + '/door.png' });
let s = await into();
ok('Hetu’s own page asks for a yes', /Let Hetu Room open your desk/.test(s.page));
fs.writeFileSync(O + '/allow.html', s.page);
await w.screenshot({ path: O + '/door-waiting.png' });
const nothing = async (p, o) => {
    try {
      await fetch(`http://127.0.0.1:${s.q.get('port')}${p}`, o);
      return false;
    } catch {
      return true;
    }
  },
  st = s.q.get('state'),
  c43 = 'a'.repeat(43);
ok(
  'another state, path or method gets no answer',
  (
    await Promise.all([
      nothing(`/back?code=${c43}&state=${c43}`),
      nothing(`/back?code=${c43}`),
      nothing(`/?code=${c43}&state=${st}`),
      nothing(`/back?code=${c43}&state=${st}`, { method: 'POST' }),
    ])
  ).every(Boolean) && (await door()) === 'waiting',
);
let r = await s.allow('0');
ok(
  'Cancel in the browser opens nothing',
  /wasn’t let in/.test(r.text) && (await until(async () => (await door()) === 'out')),
);
s = await into();
r = await s.allow();
ok('the browser says to go back', /You can go back to Hetu Room/.test(r.text));
const pick = async () => {
  await until(() =>
    main(({ Menu }) => {
      const b = Menu.getApplicationMenu().items[1].submenu.items.find((i) => i.label === 'Small Lamplight');
      if (b) b.click();
      return !!b;
    }),
  );
  return until(
    async () =>
      (await door()) === 'in' &&
      (await w.evaluate(() => room.cards.has('scope1') && [...room.cards.values()].every((k) => k.m.visible))),
  );
};
ok('and the board picked in the menu opens', await pick());
await wait(3000);
const cookies = await main(({ session }) => session.fromPartition('hetu').cookies.get({}));
ok(
  'its cookie is only in memory, and no script can read it',
  cookies.length >= 1 &&
    cookies.every((c) => c.name !== 'hetu_app' || (c.session && c.httpOnly && c.sameSite === 'lax')) &&
    cookies.some((c) => c.name === 'hetu_app') &&
    !(await inPage('document.cookie')).includes('hetu_app'),
);
const pass = cookies.find((c) => c.name === 'hetu_app').value,
  files = (d) =>
    fs
      .readdirSync(d, { withFileTypes: true })
      .flatMap((f) => (f.isDirectory() ? files(`${d}/${f.name}`) : f.isFile() ? [`${d}/${f.name}`] : []));
ok('and the pass isn’t readable on the disk', !files(profile).some((f) => fs.readFileSync(f).includes(pass)));

// The keys show on a first visit, and a press or Enter puts them away.
ok('the keys show on the first visit', await w.evaluate(() => room.reach.slabs.keys.m.visible));
await w.keyboard.press('Enter');

// ---------- questions ----------
const at = (id, x, y) => w.evaluate((q) => room.on(...q), [id, x, y]),
  hits = () => inPage('window.hits'),
  spotOf = (sel, from) =>
    inPage(
      `(()=>{const n=document.querySelector('${sel}'),p=${from ? `document.querySelector('${from}').getBoundingClientRect()` : '{x:0,y:0}'},r=n.getBoundingClientRect();return [r.x-p.x+r.width/2,r.y-p.y+r.height/2]})()`,
    );
await inPage(
  `window.hits=0; { const d=document.createElement('div'); d.dataset.asks=''; d.id='q1'; d.style.cssText='position:absolute;left:12px;bottom:12px;right:12px;padding:8px;background:#333;z-index:9'; d.innerHTML='<p style="margin:0">Send this to a friend?</p><button type="button">Send it</button>'; d.querySelector('button').onclick=()=>{window.hits++}; document.querySelector('[data-id="scope1"]').append(d); } 0`,
);
await wait(400);
const b1 = await spotOf('#q1 button', '[data-id="scope1"]');
await w.mouse.click(...(await at('scope1', ...b1)));
await wait(150);
ok(
  'a press on a question in a card far off only brings the card',
  (await hits()) === 0 && (await w.evaluate(() => room.hand?.id)) === 'scope1',
);
const raw = (x, y) =>
  main(
    (_, p) => {
      const c = globalThis.hetuRoom.page().webContents;
      for (const type of ['mouseDown', 'mouseUp'])
        c.sendInputEvent({ type, x: Math.round(p[0]), y: Math.round(p[1]), button: 'left', clickCount: 1 });
    },
    [x, y],
  );
await raw(...(await spotOf('#q1 button')));
await wait(150);
ok('a press that gets to the page before it was shown is stopped there', (await hits()) === 0);
await wait(2500);
await w.screenshot({ path: O + '/question-card.png' });
await w.mouse.click(...(await at('scope1', ...b1)));
await wait(300);
ok('shown whole and rested, it can be pressed', (await hits()) === 1);
await inPage(`document.querySelector('#q1 button').textContent='Send it to all'`);
await raw(...(await spotOf('#q1 button')));
await wait(100);
ok('changed, it has to be seen again', (await hits()) === 1);
await inPage(`document.querySelector('#q1').remove()`);
await w.keyboard.press('Escape');
await w.keyboard.press('Escape');
await wait(800);
await inPage(
  `{ const d=document.createElement('dialog'); d.id='q2'; d.innerHTML='<h2>Delete this board?</h2><p>It goes for good.</p><button type="button">Delete</button>'; d.querySelector('button').onclick=()=>{window.hits+=10;d.close();d.remove()}; document.body.append(d); d.showModal(); } 0`,
);
await raw(...(await spotOf('#q2 button')));
await main(() => {
  const c = globalThis.hetuRoom.page().webContents;
  for (const type of ['keyDown', 'char', 'keyUp'])
    c.sendInputEvent({ type, keyCode: type === 'char' ? '\r' : 'Return' });
});
await wait(100);
ok('a dialog hears no press and no Enter before it was shown', (await hits()) === 1);
ok('it comes to the front', await until(() => w.evaluate(() => !!room.front?.m.visible && room.front.told > 0)));
await wait(1000);
await w.screenshot({ path: O + '/question.png' });
const under = await inPage(
  `(()=>{const q=document.querySelector('#q2 button').getBoundingClientRect(),c=[...document.querySelectorAll('.pane[data-id]')].find((n)=>{const r=n.getBoundingClientRect();return q.x+9>r.x&&q.x+9<r.right&&q.y+9>r.y&&q.y+9<r.bottom});return c?{id:c.dataset.id,x:q.x+9,y:q.y+9}:{id:'scope1',x:q.x+9,y:q.y+9}})()`,
);
await w.evaluate((p) => {
  for (const type of ['mouseDown', 'mouseUp']) hetu.press({ type, ...p });
}, under);
await wait(200);
ok('a press meant for a card under it doesn’t reach it', (await hits()) === 1);
const o2 = await spotOf('#q2 button', '#q2');
await w.mouse.click(...(await at('?front', ...o2)));
await wait(400);
ok(
  'on its own sheet it can be answered, and it goes',
  (await hits()) === 11 && (await until(() => w.evaluate(() => !room.front))),
);

// A press on the question's words, which the guard stops, and then Space, while its button has the keyboard. The key is from before the question could
// be answered, so it never answers it: not by itself, and not after the page was busy meanwhile.
for (const [busy, name] of [
  [0, 'a key typed before a question has rested never presses its button'],
  [1500, 'nor when the page was too busy to hear it until later'],
]) {
  await inPage(
    `{ const d=document.createElement('dialog'); d.id='q3'; d.innerHTML='<h2>Delete that board?</h2><p>It goes for good.</p><button type="button">Delete</button>'; d.querySelector('button').onclick=()=>{window.hits+=100}; document.body.append(d); d.showModal(); } 0`,
  );
  await until(() => w.evaluate(() => !!room.front?.m.visible && room.front.told > 0));
  const [x, y] = await spotOf('#q3 h2');
  if (busy) await inPage(`setTimeout(()=>{for(const t=performance.now();performance.now()-t<${busy};);},0); 0`);
  await w.evaluate(
    (p) => {
      for (const type of ['mouseDown', 'mouseUp']) hetu.press({ type, id: '?front', ...p });
      hetu.press({ type: 'key', key: ' ', name: ' ', modifiers: [] });
    },
    { x, y },
  );
  await wait(busy ? 3000 : 11000); // longer than the program holds a key
  ok(name, (await hits()) === 11);
  await inPage(`document.querySelector('#q3').remove(); window.hits=11; 0`);
  await until(() => w.evaluate(() => !room.front));
}

// ---------- links ----------
await wait(1200);
await inPage(`window.open('https://example.com/a'); 0`);
await wait(300);
ok('nothing opens the browser by itself', (await main(() => globalThis.hetuRoom.asked.length)) === 0);
await w.mouse.click(...(await at('scope1', 150, 90)));
await inPage(`window.open('https://example.com/b'); window.open('https://example.com/c'); 0`);
await wait(300);
ok(
  'right after a press one link does',
  JSON.stringify(await main(() => globalThis.hetuRoom.asked.splice(0))) === '["https://example.com/b"]',
);
ok(
  'no camera, clipboard or place',
  JSON.stringify(
    await inPage(
      `Promise.all(['camera','microphone','geolocation','clipboard-read'].map((name)=>navigator.permissions.query({name}).then((x)=>x.state)))`,
    ),
  ) === '["denied","denied","denied","denied"]',
);

// ---------- the end ----------
const apps = async () => JSON.parse((await browse('/desk/api/apps')).text).apps,
  mine = (await apps())[0],
  n = (await apps()).length - 1;
await browse(`/desk/api/apps/${mine.id}`, { method: 'DELETE', headers: { origin: U } });
await inPage(`fetch('/desk/api/state').catch(()=>0); 0`).catch(() => {});
ok(
  'removed in Settings, its pictures go and it asks to sign in',
  (await until(async () => (await door()) === 'out' && (await w.evaluate(() => room.cards.size)) === 0)) &&
    /signed out/.test(await note()),
);
await w.screenshot({ path: O + '/door-removed.png' });
s = await into();
await s.allow();
await until(async () => (await door()) === 'in');
await main(() => globalThis.hetuRoom.signOut());
ok('signing out ends the pass on Hetu', (await apps()).length === n && /You’re signed out/.test(await note()));
s = await into();
await s.allow();
await until(async () => (await door()) === 'in');
await main(({ session }) => session.defaultSession.webRequest.onBeforeRequest((_, done) => done({ cancel: true })));
await main(() => globalThis.hetuRoom.signOut());
ok(
  'without a connection it says that Hetu still counts it',
  /Hetu still counts it/.test(await note()) && (await apps()).length === n + 1,
);
await a.close();
