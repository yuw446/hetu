/* global room, hetu */
// What you reach in the room, on a board like Lamplight: sealed cards, the wheel, the panel, a card's menu, back and undo. After `sh try/up.sh`:
// `xvfb-run -a node try/panel.mjs [folder for the pictures]`
import { createRequire } from 'module';
import fs from 'fs';
const { _electron } = createRequire(process.env.PLAYWRIGHT || '/opt/node22/lib/node_modules/')('playwright');
const O = process.argv[2] || '/tmp/hetu-panel';
fs.mkdirSync(O, { recursive: true });
const ROOM = new URL('..', import.meta.url).pathname.replace(/\/$/, '');
let failed = 0;
const ok = (n, v) => {
    if (!v) failed++;
    console.log(v ? 'ok  ' : 'FAIL', n);
  },
  wait = (ms) => new Promise((r) => setTimeout(r, ms));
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
    `--start=/login?rd=${encodeURIComponent('/?board=glow')}`,
  ],
  cwd: ROOM,
});
const w = await a.firstWindow();
w.on('pageerror', (e) => ok(`no error in the room: ${e.message}`, false));
const see = (f, x) => w.evaluate(f, x),
  until = async (f, x) => {
    for (let i = 0; i < 60; i++) {
      if (await see(f, x)) return true;
      await wait(150);
    }
    return false;
  },
  inPage = (js) => a.evaluate((_, js) => globalThis.hetuRoom.page().webContents.executeJavaScript(js), js),
  /** In the sealed frame of a card. The program lists frames in another order than the page, so each is told whose it is. */
  inCard = async (id, js) => {
    const all = (what) =>
      a.evaluate(
        (_, what) =>
          Promise.all(
            globalThis.hetuRoom
              .page()
              .webContents.mainFrame.frames.map((f) =>
                Promise.race([f.executeJavaScript(what), new Promise((r) => setTimeout(r, 2000))]),
              ),
          ), // one that's being replaced never answers
        what,
      );
    let n = -1;
    for (let i = 0; i < 50 && n < 0; i++) {
      await all(
        `window.whose===undefined&&(window.whose='',addEventListener('message',(e)=>{if(e.data?.whose)window.whose=e.data.whose}));0`,
      );
      await inPage(
        `for(const f of document.querySelectorAll('.pane[data-id] iframe'))f.contentWindow.postMessage({whose:f.closest('.pane').dataset.id},'*');0`,
      );
      n = (await all('window.whose')).indexOf(id);
      if (n < 0) await wait(100);
    }
    return a.evaluate(
      (_, [n, js]) => globalThis.hetuRoom.page().webContents.mainFrame.frames[n].executeJavaScript(js),
      [n, js],
    );
  },
  at = (id, x, y) => see((q) => room.on(...q), [id, x, y]),
  still = () =>
    inPage(
      `JSON.stringify([...document.querySelectorAll('.pane[data-id]')].map((n)=>{const r=n.getBoundingClientRect();return [r.x,r.y,r.width].map(Math.round)}))`,
    ),
  /** Until no card flies any more: without a graphics card the room draws a few times a second. */
  settled = async () => {
    for (let was = '', i = 0; i < 40; i++) {
      const now = await see(() =>
        JSON.stringify([...room.cards.values()].map((k) => k.m.position.toArray().map((v) => v.toFixed(3)))),
      );
      if (now === was) return;
      was = now;
      await wait(600);
    }
  },
  keys = async (...all) => {
    for (const k of all) await w.keyboard.press(k);
  };

ok('the board is laid out', await until(() => globalThis.room?.cards.size === 17));
await wait(2500);
ok('the keys show on the first visit', await see(() => room.reach.slabs.keys.m.visible));
await keys('Enter');
ok('and go', await see(() => !room.reach.slabs.keys.m.visible));
await wait(400);

// ---------- a sealed card ----------
const CARD = 'layout';
await inCard(
  CARD,
  `window.seen=[];for(const t of ['pointerdown','pointermove','pointerup','click','keydown'])addEventListener(t,(e)=>seen.push([t,e.isTrusted]),true);
   { const i=document.createElement('input'); i.id='words'; i.style.cssText='position:fixed;left:20px;top:20px;width:200px;height:30px;z-index:9'; document.body.append(i); } 1`,
);
await settled(); // a card that still flies isn't where it was looked up
const off = await inPage(
  `(()=>{const f=document.querySelector('[data-id="${CARD}"] iframe'),r=f.getBoundingClientRect(),p=f.closest('.pane').getBoundingClientRect();return [r.x-p.x,r.y-p.y]})()`,
);
const from = await at(CARD, off[0] + 300, off[1] + 200);
await w.mouse.move(...from);
await w.mouse.down();
await w.mouse.move(from[0] + 12, from[1], { steps: 3 });
await w.mouse.up();
let seen = [];
for (let i = 0; i < 40 && !seen.some((x) => x[0] === 'pointerup'); i++) {
  await wait(150);
  seen = await inCard(CARD, 'window.seen');
}
ok(
  'a press and a drag get into a sealed card',
  ['pointerdown', 'pointermove', 'pointerup'].every((t) => seen.some((x) => x[0] === t && x[1])),
);
await w.mouse.click(...(await at(CARD, off[0] + 100, off[1] + 35)));
await w.keyboard.type('Hi there', { delay: 20 });
await keys('Backspace');
let words = '';
for (let i = 0; i < 20 && words !== 'Hi ther'; i++) {
  await wait(150);
  words = await inCard(CARD, `document.getElementById('words').value`);
}
ok(`and so do words: ${words}`, words === 'Hi ther');
await keys('Escape', 'Escape');

// ---------- the wheel ----------
const was = await still();
for (const [id, x, y] of [
  ['shape', 60, 100],
  [CARD, 300, 300],
]) {
  await w.mouse.move(...(await at(id, x, y)));
  for (let i = 0; i < 4; i++) await w.mouse.wheel(0, 200);
}
await wait(700);
ok('a wheel over a card leaves the board where it is', (await still()) === was);

// ---------- cords ----------
await w.mouse.move(5, 5);
ok('no cords show', await until(() => room.cords.every((c) => !c.o?.visible)));
await keys('c');
ok('C shows them all', await until(() => room.cords.length > 10 && room.cords.every((c) => c.o?.visible)));
await keys('c');

// ---------- the panel ----------
await keys('Space');
ok(
  'Space calls the panel, with the boards',
  await until(() => room.reach.s.counts.boards >= 4 && room.reach.s.counts.add > 20),
);
await w.screenshot({ path: O + '/boards.png' });
await w.keyboard.type('slider');
await wait(300);
await keys('Tab', 'Tab');
await wait(300);
await w.screenshot({ path: O + '/add.png' });
await keys('Enter');
ok('a card found by name is added', await until(() => room.cards.size === 18));
await wait(900);
ok('and comes to your hand', await see(() => room.hand?.title === 'Slider'));
await keys('Escape');
await wait(500);
await keys('Control+z');
ok('undo takes it off again', await until(() => room.cards.size === 17));

await settled();
await w.mouse.click(...(await at('lamplight-room', 300, 300)), { button: 'right' });
ok('a right click opens the card’s own menu', await until(() => room.reach.slabs.menu.m.visible));
await wait(300);
await w.screenshot({ path: O + '/menu.png' });
const items = await see(() => room.reach.m.items.map((i) => i.label));
ok('with what the desk’s has', items.includes('Duplicate') && items.includes('Settings'));
ok('but not what makes no sense here', !items.includes('Fill the window'));
await keys('Escape');

await keys('Space');
await w.keyboard.type('small');
await wait(300);
await keys('Enter');
ok('another board opens', await until(() => room.cards.has('slider1') && room.cards.size === 6));
await wait(800);
await keys('Control+[');
ok('and back goes to the one before', await until(() => room.cards.size === 17));

// ---------- what feeds a card, and what it feeds ----------
await settled();
const faded = () => inPage(`[...document.querySelectorAll('.pane.away[data-id]')].map((n)=>n.dataset.id)`),
  hold = (id) => see((id) => room.take(room.cards.get(id)), id),
  tap = (does) =>
    see((does) => {
      const s = room.reach.slabs.stream;
      return s.m.visible && (room.reach.press(does), true);
    }, does);
await hold('presence');
ok(
  'a card in your hand shows what it feeds',
  await until(() => room.reach.stream()?.down.length === 4 && room.reach.slabs.stream.m.visible),
);
ok(
  'its cords show in the colours of their sides',
  await until(() => room.cords.filter((c) => c.o?.visible).length === room.reach.stream().cords.length),
);
ok('and the rest fades back', (await faded()).includes('note') || (await faded()).length > 5);
await wait(900);
await w.screenshot({ path: O + '/stream.png' });
await tap('way:down');
ok(
  'with several to go to, a list asks which',
  await until(() => room.reach.slabs.menu.m.visible && room.reach.m.items.length === 4),
);
await wait(300);
await w.screenshot({ path: O + '/stream-list.png' });
await keys('ArrowDown', 'Enter');
ok(
  'the one chosen comes to your hand',
  await until(() => room.hand && room.hand.id !== 'presence' && room.reach.stream()?.up.includes('presence')),
);
await wait(900);
await w.screenshot({ path: O + '/stream-next.png' });
await tap('whole');
ok('the whole chain can be shown', await until(() => room.reach.stream()?.whole));
await keys('Escape');
await until(() => !room.reach.stream());
await wait(400);
ok('let go, nothing is faded', (await faded()).length === 0);

// ---------- a window that opens beside a card ----------
await see(async () => {
  const at = await hetu.ask('menu', 'todo'),
    more = at.find((i) => i.label === 'More'),
    how = (await hetu.ask('menu', 'todo', more.way)).find((i) => i.label === 'How to use it');
  await hetu.ask('choose', 'todo', how.way, how.label);
});
ok(
  'a window beside the last card comes to the front, whole',
  await until(() => room.front?.fits && room.front.told > 0),
);
await wait(900); // rested, so that keys reach it
await keys('Escape');
ok('and Esc closes it', await until(() => !room.front));

// ---------- a question comes first ----------
await wait(1500);
await keys('Space');
await wait(300);
await inPage(
  `{ const d=document.createElement('dialog'); d.id='q'; d.innerHTML='<h2>Delete this board?</h2><button type="button">Delete</button>'; document.body.append(d); d.showModal(); } 0`,
);
ok('a question closes the panel', await until(() => !!room.front?.m.visible && !room.reach.slabs.panel.m.visible));
await keys('Space');
await wait(300);
ok('and it doesn’t open over one', await see(() => !room.reach.slabs.panel.m.visible));
await a.close();
process.exitCode = failed ? 1 : 0;
