// Modes: what they're doing today. A mode lays a few settings over their own, in this browser only, and takes none away: in Everyday they're as they chose them.
//
// Each setting that a mode can hold is a switch in here, and Play mode and X-ray are two of them. A mode only turns what they could turn by hand: it lets no agent, card or
// site do more, answers no question for them and starts nothing that costs. Developer mode it can only turn off: what's kept in a browser may
// not switch on what cards can do to Hetu. Only their press changes it: no tool, card, Desk action or board file reaches this. Safe mode beats every mode.
// Whoever shows such a setting asks modes.on(key, their own choice), and hear() tells when to look again.

/** key → its name, and what it does. own: their own choice is in Settings, so a mode may also leave it as it is there. less: a mode can only turn it off. */
export const SWITCHES = {
  play: {
    name: 'Play mode',
    about: 'Every board is held as in Play mode, so nothing on it changes by mistake. Edit opens one board.',
  },
  xray: {
    name: 'X-ray',
    about: 'X-ray opens on every board you go to. It asks an AI nothing until you do.',
  },
  goOn: {
    name: 'One board keeps running',
    about:
      'The board you turn this mode on from keeps running when you leave it, and no other does. Another board’s menu can choose that one instead.',
  },
  keeps: {
    name: 'Cards run out of view',
    about: 'Custom cards keep drawing while they’re scrolled away or folded, where they’d rest.',
  },
  boardLoad: {
    own: true,
    name: 'Performance',
    about: '“Performance on the board”: frames a second, load and memory, in a small window you can move.',
  },
  apart: {
    own: true,
    name: 'Performance mode',
    about:
      'Custom cards in four processes, so a heavy one doesn’t slow the others. It counts from the next time the page loads.',
  },
  lessMotion: { own: true, name: 'Less Motion', about: 'Cards and windows fade in place of growing and shrinking.' },
  marks: { own: true, name: 'Icons in sockets', about: 'Each socket shows the icon of what it carries.' },
  dev: {
    own: true,
    less: true,
    name: 'Developer mode',
    about:
      'A mode can turn it off, but not on: that’s done under Developer, for all your browsers. The page loads again.',
  },
};
export const MODES = {
  everyday: { name: 'Everyday', icon: 'home', says: 'Your settings as they are', sets: {} },
  building: {
    name: 'Building',
    icon: 'code',
    says: 'Performance and icons in sockets, with Developer mode if it’s on',
    sets: { boardLoad: true, marks: true },
    wants: 'dev', // where that's off, turning this mode on opens its page in Settings
  },
  playing: {
    name: 'Playing',
    icon: 'smile',
    says: 'Every board in Play mode, no developer tools',
    sets: { play: true, dev: false, boardLoad: false },
  },
  heavy: {
    name: 'Heavy work',
    icon: 'gauge',
    says: 'This board keeps running, others rest',
    sets: { goOn: true, keeps: true, lessMotion: true, boardLoad: true, apart: true },
  },
};
const plain = (x) => !!x && typeof x === 'object' && !Array.isArray(x);

export const NO_DEV = 'hetu_no_dev';
const inPage = (text) => {
  if (typeof document !== 'undefined') document.cookie = text;
};

/** disk: where it's kept. cookie(text): sets one. */
export function makeModes(disk = () => localStorage, cookie = inPage) {
  let key = '', // whose, or '' where there are no modes: without an account, and in a copy on a computer
    at = { mode: 'everyday', board: '', open: [], own: {} },
    late = false; // developer mode came back in another tab: here it waits until the page loads again
  const ears = [];
  const read = () => {
    let x = null;
    try {
      x = key && JSON.parse(disk().getItem(key));
    } catch {}
    if (!plain(x)) x = {};
    return {
      mode: Object.hasOwn(MODES, x.mode) ? x.mode : 'everyday',
      board: typeof x.board === 'string' ? x.board : '',
      open: Array.isArray(x.open) ? x.open : [],
      own: plain(x.own) ? x.own : {},
    };
  };
  const tell = () => {
    for (const f of ears) f();
  };
  const keep = (next) => {
    at = { ...at, ...next };
    try {
      disk().setItem(key, JSON.stringify(at));
    } catch {} // it holds until the page is closed
    mark();
    tell();
  };
  /** What a mode sets, with what they changed about it. A switch it leaves as it is isn't in it. */
  const setsOf = (mode) => {
    const mine = plain(at.own[mode]) ? at.own[mode] : {},
      all = {};
    if (mode === 'everyday') return all;
    for (const k of Object.keys(SWITCHES)) {
      const v = Object.hasOwn(mine, k) ? mine[k] : MODES[mode].sets[k];
      if (typeof v === 'boolean' && !(v && SWITCHES[k].less)) all[k] = v;
    }
    return all;
  };
  const holds = (k) => !!key && Object.hasOwn(setsOf(at.mode), k);
  const on = (k, own = false) => (k === 'dev' && late ? false : holds(k) ? setsOf(at.mode)[k] : !!own);
  /** The page is asked for with it, so the server leaves out what only developer mode opens (devFor in src/system/web.js). */
  const mark = () =>
    cookie(`${NO_DEV}=${holds('dev') ? 1 : 0}; path=/; SameSite=Lax; max-age=${holds('dev') ? 31536000 : 0}`);
  return {
    begin(email) {
      key = email ? `hetu-mode:${email}` : '';
      late = false;
      at = read();
      mark();
    },
    any: () => !!key,
    now: () => at.mode,
    setsOf,
    holds,
    on,
    hear: (f) => ears.push(f),
    /** Turn one on. board: the open one, which goes on in Heavy work. */
    choose: (mode, board = '') => key && Object.hasOwn(MODES, mode) && keep({ mode, board, open: [] }),
    /** Change what a mode sets. value: true, false, or null to leave it as it is in Settings. */
    change(k, value, mode = at.mode) {
      if (!key || mode === 'everyday' || !Object.hasOwn(SWITCHES, k)) return;
      const mine = { ...at.own[mode] };
      if (value === (MODES[mode].sets[k] ?? null)) delete mine[k];
      else mine[k] = value;
      keep({ own: { ...at.own, [mode]: mine } });
    },
    changed: (mode) => Object.keys(at.own[mode] || {}).length > 0,
    usual: (mode) => keep({ own: { ...at.own, [mode]: {} } }),
    /** The boards they opened for editing while every board is in play mode. */
    isOpen: (id) => at.open.includes(id),
    open: (id, yes = true) => keep({ open: [...at.open.filter((x) => x !== id), ...(yes ? [id] : [])] }),
    /** The one board that goes on. */
    board: () => at.board,
    runs: (id) => keep({ board: id }),
    /** Something was kept in another tab. */
    heard(e) {
      if (!key || e.key !== key) return;
      const off = late || holds('dev');
      at = read();
      late = off && !holds('dev');
      tell();
    },
  };
}
export const modes = makeModes();
