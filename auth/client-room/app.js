// One hidden page holds the whole board, as in any browser. Its picture is cut into cards that stand in a 3D room, and a press on a card goes
// back to the same spot on the page. So cords and what each card may do stay Hetu's own. The page is signed in with a pass of this program's
// own (signin.js), and whatever asks something is shown whole before it can be pressed (page.cjs).
import { app, BrowserWindow, ipcMain, Menu, nativeTheme, net, safeStorage, session, shell } from 'electron';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { makeInside } from './inside.js';
import { signIn } from './signin.js';

const here = import.meta.dirname,
  REST = 600,
  PRESS = 1000,
  FRONT = '?front';

/** hetu: its address. The rest is for the tests: at, the first page; dots, device pixels; tools, whether developer tools open; open(url), instead of the browser. */
export function start({ hetu, at = '/', dots: scale = 1, tools = false, open = (u) => shell.openExternal(u) }) {
  const HETU = new URL(hetu),
    mine = (u) => {
      try {
        return new URL(u).origin === HETU.origin;
      } catch {
        return false;
      }
    },
    prefs = {
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
      webviewTag: false,
      backgroundThrottling: false,
      devTools: tools,
    };
  let page = null,
    sealed = null,
    room = null,
    size = [1600, 1000],
    ses,
    pass = null,
    giveUp = null,
    pressed = 0,
    boards = [];
  const seen = { frames: 0, sent: 0, pixels: 0, big: [0, 0], since: Date.now(), opened: [], presses: 0 };
  const tell = (what, ...x) => {
      if (room && !room.isDestroyed()) room.webContents.send(what, ...x);
    },
    toPage = (what, ...x) => {
      if (page && !page.isDestroyed()) page.webContents.send(what, ...x);
    };

  // ---------- the pass, kept with the system's own keychain ----------
  const FILE = path.join(app.getPath('userData'), 'pass');
  const canKeep = () =>
    safeStorage.isEncryptionAvailable() &&
    !(process.platform === 'linux' && safeStorage.getSelectedStorageBackend() === 'basic_text');
  const keep = (x) => {
    if (canKeep()) {
      fs.mkdirSync(path.dirname(FILE), { recursive: true });
      fs.writeFileSync(FILE, safeStorage.encryptString(JSON.stringify(x)), { mode: 0o600 });
    }
  }; // where nothing keeps it safe, it lasts until the program closes
  const kept = () => {
    try {
      return canKeep() ? JSON.parse(safeStorage.decryptString(fs.readFileSync(FILE))) : null;
    } catch {
      return null;
    }
  };
  const forget = () => {
    pass = null;
    fs.rmSync(FILE, { force: true });
  };
  const post = async (url, body) => {
    const r = await net.fetch(url, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
      redirect: 'error',
      credentials: 'omit',
    });
    return { status: r.status, body: await r.json().catch(() => ({})) };
  };

  // ---------- the page's picture ----------
  // It can be 50 MB, so only what changed on the cards you can see goes to the room, and the next part only once the last one is drawn. What a
  // card out of view missed is kept in `owed`, and is cut from the newest picture when you turn to it.
  const places = new Map(),
    owed = new Map(),
    waits = new Map();
  let latest = null,
    view = new Set(),
    busy = false,
    dots = 1,
    front = null; // waits: what asks → { n, pictures }, until it's in a picture
  const spot = (c) => {
      const x = Math.round(c.x * dots),
        y = Math.round(c.y * dots);
      return { x, y, r: x + Math.ceil(c.w * dots), b: y + Math.ceil(c.h * dots) };
    },
    ALL = { x: 0, y: 0, r: 1e6, b: 1e6 };
  function owe(c, d) {
    const s = spot(c),
      o = owed.get(c.id),
      x = Math.max(s.x, d.x),
      y = Math.max(s.y, d.y),
      r = Math.min(s.r, d.r),
      b = Math.min(s.b, d.b);
    if (r <= x || b <= y) return;
    owed.set(
      c.id,
      o ? { x: Math.min(o.x, x), y: Math.min(o.y, y), r: Math.max(o.r, r), b: Math.max(o.b, b) } : { x, y, r, b },
    );
  }
  const under = (c) =>
    !!front &&
    c.id !== FRONT &&
    (front.modal || (c.x < front.x + front.w && c.x + c.w > front.x && c.y < front.y + front.h && c.y + c.h > front.y)); // a question lies over it, so it keeps its last picture
  function send() {
    if (busy || !latest || !room || room.isDestroyed()) return;
    const all = latest.getSize(),
      parts = [];
    for (const [id, o] of owed) {
      const c = places.get(id);
      if (!c) {
        owed.delete(id);
        continue;
      }
      const s = spot(c),
        w = waits.get(id);
      if (
        (id !== FRONT && !view.has(id)) ||
        under(c) ||
        s.r > all.width ||
        s.b > all.height ||
        (id === FRONT && w?.pictures < 2)
      )
        continue;
      const x = Math.max(o.x, s.x),
        y = Math.max(o.y, s.y),
        width = Math.min(o.r, s.r) - x,
        height = Math.min(o.b, s.b) - y;
      owed.delete(id);
      if (width < 1 || height < 1) continue;
      seen.pixels += width * height;
      const part = {
        id,
        x: x - s.x,
        y: y - s.y,
        width,
        height,
        w: s.r - s.x,
        h: s.b - s.y,
        bits: latest.crop({ x, y, width, height }).toBitmap(),
      };
      if (w && w.pictures >= 2) {
        part.n = w.n;
        waits.delete(id);
      }
      parts.push(part);
    }
    if (parts.length) {
      busy = true;
      seen.sent++;
      tell('paint', parts);
    }
  }

  // ---------- the hidden page ----------
  function openPage(where = at) {
    closePage();
    tell('door', { at: 'opening' });
    page = new BrowserWindow({
      show: false,
      width: size[0],
      height: size[1],
      enableLargerThanScreen: true,
      webPreferences: {
        ...prefs,
        offscreen: true,
        session: ses,
        preload: path.join(here, 'page.cjs'),
        disableDialogs: true,
      },
    });
    const w = page.webContents,
      its = page;
    sealed = makeInside(w);
    w.setFrameRate(30);
    w.setAudioMuted(false);
    // The page stays in Hetu, also when Hetu itself sends it on. A link opens in the browser, but only right after a real press, and one for each.
    const stay = (e, u) => {
      if (!mine(u)) {
        e.preventDefault();
        if (page === its) lost('Hetu asks for something in your browser first. Open it there, then try again.');
      }
    };
    w.on('will-navigate', (e, u) => {
      if (!mine(u)) e.preventDefault();
    });
    w.on('will-redirect', (e, u, _, main) => {
      if (main !== false) stay(e, u);
    });
    w.setWindowOpenHandler(({ url }) => {
      if (/^https:\/\//.test(url) && Date.now() - pressed < PRESS) {
        pressed = 0;
        seen.opened.push(url);
        open(url);
      }
      return { action: 'deny' };
    });
    w.on('did-fail-load', (_, code, __, ___, main) => {
      if (main && code !== -3 && page === its) lost('Hetu can’t be reached.');
    });
    w.on('did-navigate', (_, u) => {
      if (page === its && mine(u) && new URL(u).pathname !== '/')
        lost('Hetu asks for something in your browser first. Open it there, then try again.');
    });
    w.on('paint', (_, dirty, image) => {
      latest = image;
      const all = image.getSize();
      seen.frames++;
      seen.big = [all.width, all.height];
      dots = all.width / size[0];
      const d = { x: dirty.x, y: dirty.y, r: dirty.x + dirty.width, b: dirty.y + dirty.height };
      for (const c of places.values()) owe(c, d);
      // What asks is cut from the second whole picture made after the page told of it, so it's certainly in there.
      let more = false;
      for (const [id, x] of waits) {
        if (dirty.width >= all.width && dirty.height >= all.height) x.pictures++;
        if (x.pictures < 2) more = true;
        else if (places.has(id)) owe(places.get(id), ALL);
      }
      if (more)
        setTimeout(() => {
          if (page === its && !its.isDestroyed()) w.invalidate();
        }, 30);
      send();
    });
    // The cords are drawn in the room, so the sockets that stick out of the cards aren't needed, nor the corner that sizes them.
    w.on('dom-ready', () => {
      if (mine(w.getURL())) w.insertCSS('.pane > :is(.port, .port-row, .grip) { visibility: hidden !important; }');
    });
    page.loadURL(new URL(where, HETU).href).catch(() => {});
  }
  function closePage() {
    const p = page;
    page = null;
    held = null;
    sealed?.close();
    sealed = null;
    if (p && !p.isDestroyed()) p.destroy();
    places.clear();
    owed.clear();
    waits.clear();
    latest = null;
    busy = false;
    front = null;
    view = new Set();
    pressed = 0;
    tell('clear');
  }

  // ---------- signed in, or not ----------
  const lost = (says) => {
    closePage();
    tell('door', { at: 'lost', says });
  };
  const out = (says = '') => {
    closePage();
    boards = [];
    menu();
    ses.clearStorageData().catch(() => {});
    tell('door', { at: 'out', says });
  };
  const cookie = () =>
    ses.cookies.set({
      url: HETU.href,
      name: pass.cookie,
      value: pass.pass,
      path: '/',
      httpOnly: true,
      secure: HETU.protocol === 'https:',
      sameSite: 'lax',
    }); // no date, so it's only in memory
  /** Whether Hetu still knows the pass: true, false, or null when it can't be reached. */
  const known = async () => {
    try {
      const r = await ses.fetch(new URL('/desk/api/apps', HETU).href, { cache: 'no-store', redirect: 'error' });
      return r.status === 401 ? false : r.ok ? true : null;
    } catch {
      return null;
    }
  };
  async function enter() {
    if (!pass) return out();
    tell('door', { at: 'opening' });
    await cookie();
    const ok = await known();
    if (ok) return openPage();
    if (ok === false) {
      forget();
      return out('Hetu Room was signed out. Sign in again.');
    }
    lost('Hetu can’t be reached.');
  }
  let checking = false;
  async function refused() {
    if (checking || !pass) return;
    checking = true;
    try {
      if ((await known()) === false) {
        forget();
        out('Hetu Room was signed out. Sign in again.');
      }
    } finally {
      checking = false;
    }
  }
  async function goIn() {
    if (giveUp || pass) return;
    tell('door', { at: 'waiting' });
    giveUp = () => {};
    const r = await signIn({
      base: HETU.origin,
      open: async (u) => open(u),
      post,
      system:
        process.platform === 'darwin'
          ? `macOS ${process.getSystemVersion()}`
          : `${os.type()} ${process.getSystemVersion()}`,
      version: app.getVersion(),
      started: (close) => {
        giveUp = close;
      },
    }).catch(() => ({ error: 'That didn’t work. Try again.' }));
    giveUp = null;
    if (!room || room.isDestroyed()) return;
    if (!r.pass)
      return out(
        r.error || (r.late ? 'That took too long. Try again.' : r.no ? 'You chose Cancel in the browser.' : ''),
      );
    pass = r;
    keep(r);
    room.show();
    app.focus({ steal: true });
    await enter();
  }
  /** On the server first. When that can't be reached the pass still counts there, and it says so. */
  async function goOut() {
    if (!pass) return;
    let ended = false;
    try {
      ended = (await post(new URL('/app/out', HETU).href, { pass: pass.pass })).status === 200;
    } catch {
      /* said below */
    }
    forget();
    out(
      ended
        ? 'You’re signed out.'
        : 'This computer forgot its sign-in, but Hetu couldn’t be reached, so Hetu still counts it. Remove it on Hetu: Settings, Computers, Signed-in apps.',
    );
  }
  function menu() {
    Menu.setApplicationMenu(
      Menu.buildFromTemplate([
        {
          label: 'Hetu Room',
          submenu: [
            { label: 'Sign Out', enabled: !!pass, click: goOut },
            { type: 'separator' },
            ...(process.platform === 'darwin' ? [{ role: 'hide' }, { type: 'separator' }] : []),
            { role: 'quit' },
          ],
        },
        {
          label: 'Boards',
          submenu: boards.length
            ? boards.map((b) => ({
                label: b.name || 'Untitled',
                click: () => {
                  if (pass || at !== '/') openPage(`/?board=${encodeURIComponent(b.id)}`);
                },
              }))
            : [{ label: 'None yet', enabled: false }],
        },
        { label: 'Window', submenu: [{ role: 'minimize' }, { role: 'togglefullscreen' }] },
      ]),
    );
  }

  // ---------- starting ----------
  app.commandLine.appendSwitch('disable-component-update'); // it asks nobody but Hetu for anything
  app.commandLine.appendSwitch('force-device-scale-factor', String(scale));
  app.whenReady().then(() => {
    nativeTheme.themeSource = 'dark';
    menu();
    ses = session.fromPartition('hetu'); // not "persist:", so nothing of the page is written to the disk
    // On Linux it would fetch a spelling dictionary from Google. macOS has its own.
    for (const x of [ses, session.defaultSession]) x.setSpellCheckerLanguages([]);
    ses.setPermissionRequestHandler((_, what, done) => done(false));
    ses.setPermissionCheckHandler(() => false);
    ses.setDevicePermissionHandler(() => false);
    ses.on('will-download', (e) => e.preventDefault());
    ses.webRequest.onCompleted({ urls: [`${HETU.origin}/desk/api/*`] }, (d) => {
      if (d.statusCode === 401) refused();
    });
    room = new BrowserWindow({
      width: 1280,
      height: 800,
      title: 'Hetu Room',
      backgroundColor: '#0b0a08',
      webPreferences: {
        ...prefs,
        preload: path.join(here, 'room.cjs'),
        additionalArguments: tools ? ['--hetu-tries'] : [],
      },
    });
    room.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
    room.webContents.on('will-navigate', (e) => e.preventDefault());
    room.webContents.session.setPermissionRequestHandler((_, what, done) => done(false));
    room.webContents.session.setPermissionCheckHandler(() => false);
    room.on('closed', () => app.quit());
    room.webContents.once('did-finish-load', () => {
      if (at !== '/') return openPage();
      pass = kept();
      menu();
      enter();
    });
    room.loadFile(path.join(here, 'room.html'));
  });

  // ---------- from the page ----------
  const fromPage = (e) => !!page && e.sender === page.webContents && e.senderFrame === page.webContents.mainFrame,
    fromRoom = (e) => !!room && e.sender === room.webContents;
  ipcMain.on('board', (e, b) => {
    if (!fromPage(e)) return;
    const w = Math.min(6000, Math.max(800, Math.round(b.w))),
      h = Math.min(6000, Math.max(600, Math.round(b.h)));
    if (w !== size[0] || h !== size[1]) {
      size = [w, h];
      page.setContentSize(w, h);
    }
    tell('door', { at: 'in' });
    tell('board', b);
    if (JSON.stringify(b.boards) !== JSON.stringify(boards)) {
      boards = b.boards;
      menu();
    }
    const was = new Map(places),
      f = places.get(FRONT);
    places.clear();
    if (f) places.set(FRONT, f);
    for (const c of b.cards) {
      places.set(c.id, c);
      const o = was.get(c.id);
      if (!o || ['x', 'y', 'w', 'h'].some((k) => o[k] !== c[k])) {
        owed.delete(c.id);
        owe(c, ALL);
      }
    }
    send();
  });
  ipcMain.on('into', (e, m) => {
    if (fromPage(e)) sealed.send(m);
  });
  let inUse = false; // whether the page takes itself for the one in use. Electron's own isFocused() is always false for a hidden one
  ipcMain.on('typing', (e, n, answers, has) => {
    if (!fromPage(e)) return;
    inUse = has === true;
    sealed.types(n);
    if (answers) typeOn();
  });
  // The room asks the desk for its boards, a card's menu and so on (desk/boards/in-room.js), and the page answers. A question goes first.
  const asked = new Map();
  let turn = 0;
  const askPage = (what, ...args) =>
    new Promise((done) => {
      if (!page) return done(null);
      const n = ++turn,
        end = (x) => {
          clearTimeout(late);
          asked.delete(n);
          done(x ?? null);
        },
        late = setTimeout(end, 10000);
      asked.set(n, end);
      toPage('ask', n, what, args);
    });
  ipcMain.on('told', (e, n, x) => {
    if (fromPage(e)) asked.get(n)?.(x);
  });
  ipcMain.handle('ask', async (e, what, ...args) => {
    if (!fromRoom(e) || !['look', 'kinds', 'open', 'step', 'add', 'menu', 'choose', 'stream'].includes(what))
      return null;
    if (front && what !== 'look') return null;
    if (what === 'add' || what === 'choose') pressed = Date.now(); // it was a press, so a link that it opens may open
    const says = await askPage(what, ...args);
    if (what === 'open' && says === null && boards.some((b) => b.id === args[0])) {
      openPage(`/?board=${encodeURIComponent(args[0])}`); // an older Hetu, which doesn't know the room
      return true;
    }
    return says;
  });
  // What asks: { front: { n, x, y, w, h, modal, fits } | null, cards: { id: { n, asks: [{ x, y, w, h, whole }] } } }. A new n has to be shown again.
  const last = new Map();
  ipcMain.on('asks', (e, a) => {
    if (!fromPage(e)) return;
    const now = new Map([
      ...Object.entries(a.cards).map(([id, x]) => [id, x.n]),
      ...(a.front ? [[FRONT, a.front.n]] : []),
    ]);
    const was = front;
    front = a.front;
    if (front) places.set(FRONT, { id: FRONT, ...front });
    else {
      places.delete(FRONT);
      owed.delete(FRONT);
    }
    if (was && (!front || was.n !== front.n)) for (const c of places.values()) if (c.id !== FRONT) owe(c, ALL);
    for (const id of last.keys())
      if (!now.has(id)) {
        last.delete(id);
        waits.delete(id);
      }
    tell('asks', a);
    for (const [id, n] of now)
      if (last.get(id) !== n) {
        last.set(id, n);
        waits.set(id, { n, pictures: 0 });
        page.webContents.invalidate();
      }
    send();
  });

  // ---------- from the room ----------
  ipcMain.on('drawn', (e) => {
    if (fromRoom(e)) {
      busy = false;
      send();
    }
  });
  ipcMain.on('view', (e, ids) => {
    if (fromRoom(e) && Array.isArray(ids)) {
      view = new Set(ids);
      send();
    }
  });
  ipcMain.on('door', (e, what) => {
    if (!fromRoom(e)) return;
    if (what === 'in') goIn();
    else if (what === 'cancel') giveUp?.();
    else if (what === 'again') at === '/' ? enter() : openPage();
    else if (what === 'browser') open(HETU.href);
  });
  // It's whole in front of the person now, so a press may reach it after a rest. Put down again, it may not.
  const rests = new Map(),
    rested = new Map(); // what asks → since when it may be answered
  ipcMain.on('shown', (e, id, n) => {
    if (!fromRoom(e)) return;
    clearTimeout(rests.get(id));
    rested.delete(id);
    toPage('cleared', id, 0);
    if (n && last.get(id) === n)
      rests.set(
        id,
        setTimeout(() => {
          if (last.get(id) !== n) return;
          rested.set(id, Date.now());
          toPage('cleared', id, n);
        }, REST),
      );
  });
  ipcMain.on('bring', (e, id) => {
    if (fromRoom(e)) toPage('bring', id);
  });
  // What's typed right after a press waits until the page has said which card has the keyboard now, so that no letter goes to the last one.
  // A key from before a question could be answered never answers it, however long the page took: it's dropped.
  let held = null,
    late = 0;
  function typeOn() {
    clearTimeout(late);
    const all = held || [],
      since = Math.max(0, ...[...rested].filter(([id]) => last.has(id)).map(([, t]) => t));
    held = null;
    for (const p of all) if (p.at > since) type(p);
  }
  function type(p) {
    if (!page) return;
    const w = page.webContents;
    if (p.key === 'Return' || p.key === ' ') pressed = Date.now();
    if (!front && sealed.key({ ...p, key: p.name })) return; // a question in front has the keyboard, whatever card had it
    w.focus();
    w.sendInputEvent({ type: 'keyDown', keyCode: p.key, modifiers: p.modifiers });
    if (p.key.length === 1) w.sendInputEvent({ type: 'char', keyCode: p.key, modifiers: p.modifiers });
    w.sendInputEvent({ type: 'keyUp', keyCode: p.key, modifiers: p.modifiers });
  }
  const inside = (p, q) => p.x >= q.x && p.y >= q.y && p.x < q.x + q.w && p.y < q.y + q.h;
  let down = false;
  ipcMain.on('press', (e, p) => {
    if (!fromRoom(e) || !page) return;
    const w = page.webContents;
    if (p.type === 'key') {
      if (held) held.push({ ...p, at: Date.now() });
      else type(p);
      return;
    }
    if (!['mouseMove', 'mouseDown', 'mouseUp', 'mouseWheel'].includes(p.type)) return;
    // Where a question lies over a card on the page, the card's own picture doesn't show it. So a press reaches a question only on its own sheet, and a card only beside it.
    const its = places.get(p.id);
    if (
      p.type === 'mouseUp'
        ? !down
        : !its || !inside(p, its) || (front && p.id !== FRONT && (front.modal || inside(p, front)))
    )
      return;
    if (p.type === 'mouseDown') {
      if (!inUse) w.focus(); // or no frame in it could take the keyboard. Given again, it could take it from the field that was just pressed
      down = true;
      held ||= [];
      clearTimeout(late);
      late = setTimeout(() => {
        held = null; // the page answers every press, unless it's stuck, and then what was typed is dropped
      }, 10000);
      seen.presses++;
    }
    if (p.type === 'mouseUp') {
      down = false;
    }
    if (p.type !== 'mouseMove' && p.type !== 'mouseWheel') pressed = Date.now();
    w.sendInputEvent({
      type: p.type,
      x: Math.round(p.x),
      y: Math.round(p.y),
      button: 'left',
      clickCount: p.count || 1,
      deltaX: p.dx || 0,
      deltaY: p.dy || 0,
      modifiers: p.held ? ['leftButtonDown'] : [],
    });
  });
  app.on('window-all-closed', () => app.quit());
  return { seen, page: () => page, room: () => room, signOut: goOut, lose: () => page && lost('') }; // for try/main.js; the program itself hands it to nobody
}
