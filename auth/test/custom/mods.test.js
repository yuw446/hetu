import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  cleanMarks,
  cleanCursor,
  makeTrail,
  AT_ONCE,
  MOST,
  NEAR,
  BIG,
  LONG,
  FAR,
  CURSOR,
} from '../../desk/custom/marks.js';
import { keptMods, makeMods, ASKS } from '../../desk/custom/mods.js';
import { PAGES } from '../../src/system/docs.js';
import { framePage } from '../../src/custom/made.js';

const here = [{ x: 100, y: 100, px: 0, py: 100 }],
  mark = (m) => ({ x: 50, y: 100, colors: ['#ff0000'], ...m });
test('a mark is small, short and near where the pointer went', () => {
  const [m] = cleanMarks([mark({ size: 900, life: 1e9, vx: -1e9, fall: Infinity, step: 0, shrink: 'yes' })], here);
  assert.deepEqual(m, {
    x: 50,
    y: 100,
    size: BIG,
    colors: ['#ff0000'],
    life: LONG,
    vx: -200,
    vy: 0,
    fall: 0,
    step: 1,
    shrink: false,
  });
  assert.equal(cleanMarks([mark({ y: 100 + NEAR + 1 })], here).length, 0, 'too far from the line it took');
  assert.equal(cleanMarks([mark()], []).length, 0, 'nowhere without a pointer');
  assert.equal(cleanMarks(Array(500).fill(mark()), here).length, AT_ONCE);
  for (const bad of [
    null,
    'x',
    {},
    mark({ x: '5' }),
    mark({ x: NaN }),
    mark({ colors: ['red'] }),
    mark({ colors: ['url(#a)'] }),
    mark({ colors: [{}] }),
  ])
    assert.deepEqual(cleanMarks([bad], here), []);
  assert.deepEqual(cleanMarks('marks', here), []);
});
test('a cursor fits its size and points with something that’s seen', () => {
  const c = (more) =>
    cleanCursor({ arrow: { picture: Array(20).fill('#'.repeat(20)), colors: { '#': '#112233' }, at: [0, 0], ...more } })
      .arrow;
  assert.equal(c({ pixel: 4 }).w, CURSOR);
  assert.equal(c({ pixel: 4 }).h, CURSOR);
  assert.equal(c({}).w, 20);
  assert.equal(c({ at: [25, 0] }), undefined);
  assert.equal(c({ at: [-1, 0] }), undefined);
  assert.equal(c({ colors: { '#': 'url(x)' } }), undefined);
  assert.equal(c({ picture: ['#'] }), undefined, 'too small to find');
  assert.equal(c({ colors: JSON.parse('{"__proto__":"#112233"}') }), undefined);
  assert.deepEqual(cleanCursor({ text: { picture: ['####'] } }), {});
  assert.deepEqual(cleanCursor(null), {});
});
test('a cursor’s point is at its main shape, not a dot far away from it', () => {
  const c = (gap) =>
    cleanCursor({
      arrow: {
        picture: [`#${'.'.repeat(gap)}${'#'.repeat(8)}`, ...Array(4).fill(`.${'.'.repeat(gap)}${'#'.repeat(8)}`)],
        colors: { '#': '#112233' },
        at: [0, 0],
      },
    }).arrow;
  assert.ok(c(0));
  assert.ok(c(1));
  assert.equal(c(2), undefined);
  assert.equal(c(20), undefined);
});
test('no mark is drawn where Hetu asks, also when the question comes up under marks that are there', () => {
  globalThis.innerWidth = 300;
  globalThis.innerHeight = 200;
  let asked = [],
    shut = [];
  const rects = [],
    trail = makeTrail(
      { hidden: true, getContext: () => ({ clearRect() {}, fillRect: (...a) => rects.push(a) }) },
      { now: () => 0, frame: (f) => asked.push(f), avoid: () => shut },
    ),
    step = () => {
      rects.length = 0;
      const all = asked;
      asked = [];
      all.forEach((f) => f());
    };
  trail.add(cleanMarks([mark({ size: 4 }), mark({ x: 80, size: 4 })], here));
  step();
  assert.equal(rects.length, 2);
  shut = [{ left: 51, top: 90, right: 70, bottom: 110 }];
  step();
  assert.deepEqual(rects, [[80, 100, 4, 4]], 'one that only touches it goes too');
});
test('marks end, and then nothing is drawn or asked for', () => {
  globalThis.innerWidth = 300;
  globalThis.innerHeight = 200;
  let t = 0,
    asked = [];
  const rects = [],
    canvas = { hidden: true, getContext: () => ({ clearRect() {}, fillRect: (...a) => rects.push(a) }) };
  const trail = makeTrail(canvas, { now: () => t, frame: (fn) => asked.push(fn) }),
    step = () => {
      const all = asked;
      asked = [];
      all.forEach((f) => f());
    };
  for (let i = 0; i < 20; i++) trail.add(cleanMarks(Array(AT_ONCE).fill(mark({ vx: 200, life: LONG })), here));
  assert.equal(trail.size, MOST);
  assert.equal(asked.length, 1);
  step();
  assert.equal(canvas.hidden, false);
  assert.equal(rects.length, MOST);
  t = (FAR / 200) * 1000 + 50;
  step();
  step();
  assert.equal(trail.size, 0, 'gone far enough');
  assert.equal(asked.length, 0);
  assert.equal(canvas.hidden, true);
});
test('what’s kept in the browser is read with care, and says when one hung', () => {
  const disk = new Map(),
    at = () => ({
      getItem: (k) => disk.get(k) ?? null,
      setItem: (k, v) => disk.set(k, v),
      removeItem: (k) => disk.delete(k),
    }),
    m = { made: 'a', version: 2, name: 'A', card: 'p1' };
  disk.set('hetu-mods', '{');
  assert.deepEqual(keptMods(at).now, { off: false, list: [] });
  disk.set('hetu-mods', JSON.stringify({ off: 0, list: [m, m, m, m, { made: 5 }, null] }));
  assert.equal(keptMods(at).now.list.length, 3);
  const k = keptMods(at);
  k.busy(true);
  assert.equal(keptMods(at).hung(), true);
  k.busy(false);
  assert.equal(keptMods(at).hung(), false);
  k.set({ off: true, list: [m] });
  assert.deepEqual(keptMods(at).now, { off: true, list: [m] });
  assert.deepEqual(
    keptMods(() => {
      throw new Error('shut');
    }).now.list,
    [],
  );
});
test('the docs say the same limits, and only cards written for Hetu get the drawing', () => {
  const p = PAGES.find((x) => x.id === 'mods');
  for (const s of [
    `at most ${NEAR} px`,
    `1 to ${BIG} px`,
    `up to ${LONG} ms`,
    `ends ${FAR} px`,
    `${AT_ONCE} marks in one answer, and ${MOST} at a time`,
    `${CURSOR} px wide`,
  ])
    assert.ok(p.text.includes(s), s);
  assert.equal(p.examples[0].name, 'Pixel trail');
  assert.match(framePage('x', 'part'), /const MARKS = \(\(\) =>/);
  assert.match(framePage('x', 'page'), /const MARKS = null/);
});

/** makeMods on a page that's hardly there, with one mod in use whose code is the test. */
async function stand({ dev = true } = {}) {
  const on = {},
    drawn = [],
    frames = [],
    said = [];
  let clock = 0,
    hers = true,
    code = 1;
  const asks = [];
  const node = (tag, props = {}) => ({
    tag,
    ...props,
    contentWindow: {},
    style: {},
    append() {},
    remove() {},
    closest: () => null,
    clientWidth: 100,
    clientHeight: 100,
    getBoundingClientRect: () => ({ left: 0, top: 0, width: 100, height: 100 }),
    getContext: () => ({ clearRect() {}, fillRect: (...a) => drawn.push(a) }),
  });
  const disk = new Map([
      ['hetu-mods', JSON.stringify({ off: false, list: [{ made: 'm', version: 1, name: 'M', card: 'c' }] })],
    ]),
    made = [];
  const listen = (t, f) => (on[t] ||= []).push(f),
    old = {};
  const put = (k, v) => {
    old[k] = Object.getOwnPropertyDescriptor(globalThis, k);
    Object.defineProperty(globalThis, k, { value: v, configurable: true, writable: true });
  };
  put('localStorage', {
    getItem: (k) => disk.get(k) ?? null,
    setItem: (k, v) => disk.set(k, v),
    removeItem: (k) => disk.delete(k),
  });
  put('document', {
    body: { append() {} },
    documentElement: { addEventListener() {} },
    addEventListener: listen,
    querySelector: () => null,
    querySelectorAll: (q) => (q === ASKS ? asks : []),
    styleSheets: [],
  });
  put('addEventListener', listen);
  put('performance', { now: () => clock });
  put('requestAnimationFrame', (f) => frames.push(f));
  put('innerWidth', 300);
  put('innerHeight', 200);
  const timers = [],
    later = setTimeout;
  put('setTimeout', (f, ms) => {
    const t = later(f, ms);
    timers.push(t);
    return t;
  });
  put(
    'fetch',
    async (u) =>
      new Response(
        JSON.stringify(
          String(u).includes('/cards/')
            ? {}
            : { version: code, edition: 'e', ...(String(u).includes('since=1') ? { hers } : {}) },
        ),
      ),
  );
  const media = { matches: false, addEventListener() {} };
  const mods = makeMods(
    {
      el: (tag, props) => {
        const n = node(tag, props);
        made.push(n);
        return n;
      },
      iconButton: () => null,
    },
    {
      safe: false,
      dev: () => dev,
      still: media,
      dark: media,
      flash: (x) => said.push(x),
      changed() {},
      heal() {},
      sealed: () => true,
      ownId: (x) => x,
      addStarter: null,
    },
  );
  const quiet = () => new Promise((go) => setTimeout(go, 10)),
    fire = (t, e) => {
      for (const f of on[t] || [])
        f({ isPrimary: true, clientX: 50, clientY: 50, pointerType: 'mouse', buttons: 0, target: node('div'), ...e });
    };
  const frame = () => {
    drawn.length = 0;
    for (const f of frames.splice(0)) f();
    return drawn.length;
  };
  let hidden = false;
  Object.defineProperty(document, 'hidden', { get: () => hidden });
  mods.begin();
  await quiet();
  const heard = [],
    port = { postMessage: (m) => heard.push(m), close() {} },
    card = made.find((n) => n.tag === 'iframe');
  if (card)
    for (const f of on.message)
      f({ origin: 'null', data: { hetu: 'hello' }, ports: [port], source: card.contentWindow });
  const say = (data) => port.onmessage?.({ data });
  say({ alive: 'up' });
  return {
    said,
    ran: () => made.filter((n) => n.tag === 'iframe').length,
    turn(yes) {
      dev = yes;
      mods.again();
    },
    mods,
    node,
    fire,
    frame,
    say,
    asks,
    quiet,
    moves: () => heard.filter((m) => m.moves).length,
    marks: () => say({ marks: [{ x: 50, y: 50, color: '#ff0000', life: LONG }] }),
    pass: (ms) => {
      clock += ms;
    },
    kept: () => JSON.parse(disk.get('hetu-mods')).list[0],
    note: () => disk.has('hetu-mods-busy'),
    hide(yes) {
      hidden = yes;
      fire('visibilitychange');
    },
    newer(n, by) {
      code = n;
      hers = by;
      return mods.version('m', n);
    },
    end() {
      timers.forEach(clearTimeout);
      for (const [k, d] of Object.entries(old))
        if (d) Object.defineProperty(globalThis, k, d);
        else delete globalThis[k];
    },
  };
}
test('marks are taken once for each move, and soon after it', async () => {
  const s = await stand();
  try {
    s.marks();
    assert.equal(s.frame(), 0, 'nothing before the pointer moved');
    s.fire('pointermove');
    s.frame();
    assert.equal(s.moves(), 1);
    s.marks();
    assert.equal(s.frame(), 1);
    s.marks();
    assert.equal(s.frame(), 1, 'a second answer isn’t taken');
    s.pass(LONG + 1);
    s.frame();
    s.fire('pointermove', { clientX: 60 });
    s.frame();
    s.pass(400);
    s.marks();
    assert.equal(s.frame(), 0, 'too late');
  } finally {
    s.end();
  }
});
test('a press where Hetu asks takes the marks away, and a card can’t say then that the pointer is in it', async () => {
  const s = await stand();
  try {
    const asks = { ...s.node('div'), isConnected: true, closest: (q) => (q === ASKS ? {} : null) },
      card = s.node('iframe'),
      lie = { at: [40, 40], kind: 'mouse' };
    s.fire('pointermove');
    s.frame();
    s.marks();
    assert.equal(s.frame(), 1);
    s.fire('pointerdown', { target: asks });
    assert.equal(s.frame(), 0);
    const was = s.moves();
    s.mods.fromCard(card, lie);
    s.mods.fromCard(card, { ...lie, press: true });
    s.frame();
    assert.equal(s.moves(), was, 'it’s on the question');
    s.fire('pointerover', { target: s.node('div') });
    s.mods.fromCard(card, lie);
    s.frame();
    assert.equal(s.moves(), was + 1, 'Chrome doesn’t say that it went on into the card');
    s.fire('pointerover', { target: asks });
    s.fire('pointerout', { relatedTarget: null });
    s.mods.fromCard(card, { ...lie, at: [70, 70] });
    s.frame();
    assert.equal(s.moves(), was + 2, 'a finger lifted from the question, then in the card');
    s.fire('pointerover', { target: { ...asks, isConnected: false } });
    s.mods.fromCard(card, { ...lie, at: [20, 70] });
    s.frame();
    assert.equal(s.moves(), was + 3, 'the question is gone');
  } finally {
    s.end();
  }
});
test('new code goes on by itself only if all of it since is the person’s own', async () => {
  const s = await stand();
  try {
    await s.newer(2, false);
    assert.equal(s.kept().version, 1);
    await s.newer(3, true);
    assert.equal(s.kept().version, 3);
    await s.newer(2, true);
    assert.equal(s.kept().version, 3, 'an older one waits');
  } finally {
    s.end();
  }
});
test('a note says that a mod may be stuck, and stays when the page goes away while one is', async () => {
  const s = await stand();
  try {
    assert.equal(s.note(), true, 'until it has answered a move');
    s.hide(true);
    assert.equal(s.note(), false);
    s.hide(false);
    assert.equal(s.note(), true);
    s.fire('pointermove');
    s.frame();
    s.marks();
    s.fire('pagehide');
    assert.equal(s.note(), false, 'a page that’s closed as usual');
    s.fire('pageshow');
    s.fire('pointerdown');
    s.pass(3000);
    s.hide(true);
    s.fire('pagehide');
    assert.equal(s.note(), true, 'it never answered');
    s.hide(false);
    s.marks();
    s.fire('pagehide');
    assert.equal(s.note(), false, 'it was only slow');
  } finally {
    s.end();
  }
});

test('mods rest without developer mode, whoever has some in use is told once, and turning it off stops them at once', async () => {
  const w = await stand({ dev: false });
  try {
    assert.equal(w.ran(), 0);
    assert.equal(w.mods.over(), null);
    assert.equal(w.said.length, 1);
    assert.match(w.said[0], /Developer mode/);
    w.mods.begin();
    assert.equal(w.said.length, 1, 'said once');
    assert.equal(w.mods.row({ made: 'm', version: 1 })[0].disabled, true);
    assert.ok(w.kept(), 'it stays in the list');
    assert.equal(w.mods.use, undefined, 'nothing else puts one to use');
    w.turn(true);
    await w.quiet();
    assert.equal(w.ran(), 1, 'back as it was');
  } finally {
    w.end();
  }
  const x = await stand();
  try {
    x.fire('pointermove');
    x.frame();
    assert.equal(x.moves(), 1);
    x.turn(false);
    assert.equal(x.mods.over(), null);
    x.fire('pointermove', { clientX: 70 });
    x.frame();
    assert.equal(x.moves(), 1, 'told nothing any more');
  } finally {
    x.end();
  }
});
