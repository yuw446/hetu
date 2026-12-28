/* global CARDS, CORDS, STARTS, routes, roundPaths, safeLight, safeTouch */
/* Plays a board on its website, in the visitor's own browser. Each custom card has a sealed frame of its own, which reaches the others only through give() here,
   along the cords. CARDS, CORDS and STARTS are written in by ../cards/site-board.js, and routes and roundPaths are the desk's own (desk/cords/route.js).
   Nothing here keeps or sends anything. */
const stage = document.querySelector('main'),
  world = document.getElementById('world'),
  svg = world.querySelector('svg'),
  by = new Map(CARDS.map((c) => [c.id, c])),
  gave = new Map(), // the text and number each outlet gave last
  HEAD = 40,
  GRID = 24,
  LEAST = 0.08,
  MOST = 2,
  LONGEST = 200_000, // characters of a text along a cord, as on the board
  OFTEN = 600; // what one card may send in a second, pictures aside: a card that sends without end doesn't stop the page
let view = { x: 0, y: 0, k: 1 },
  front = 1,
  led = false; // a friend follows its owner (../friends/follow.js): what the cards here give out counts for nothing then, pictures aside
const make = (tag, cls = '', text = '') => {
  const n = document.createElement(tag);
  n.className = cls;
  n.textContent = text;
  return n;
};

// ---------- what goes along the cords ----------
const from = (id, out) => CORDS.filter((c) => c[0] === id && c[1] === out),
  into = (id, name) => CORDS.filter((c) => c[2] === id && c[3] === name),
  post = (c, message, move) => c.wire?.postMessage(message, move ?? []);
/** The texts that arrive at an inlet, left to right as their cards stand. */
const arriving = (id, name) =>
  into(id, name)
    .toSorted((a, b) => by.get(a[0]).x - by.get(b[0]).x)
    .map(([source, out]) => gave.get(`${source} ${out}`))
    .filter((t) => typeof t === 'string' && t.trim());
/** A number as this socket takes or gives it: never past its ends, which are 0 and 1 unless it says so (desk/cards/number-rules.js). */
function within(sockets, name, n) {
  const { from = 0, to = 1 } = sockets.find((x) => x.name === name) || {},
    number = n === null ? null : Math.max(from, Math.min(to, n));
  return { number, ...(n === null || (from === 0 && to === 1) ? {} : { place: (number - from) / (to - from) }) };
}
function tell(id, name) {
  const c = by.get(id),
    [cord] = into(id, name),
    type = cord[4];
  if (type === 'number') {
    const n = gave.get(`${cord[0]} ${cord[1]}`);
    if (n !== undefined) post(c, { in: name, ...within(c.in, name, n) });
  } else if (type === 'text') {
    const parts = arriving(id, name),
      text = parts.join('\n\n');
    if (c.kind === 'note') {
      c.came.textContent = text;
      c.came.hidden = !text;
      say(c);
    } else post(c, { in: name, text, parts: parts.map((t) => ({ title: '', text: t })) });
  } else if (type === 'light') {
    const light = gave.get(`${cord[0]} ${cord[1]}`);
    if (light !== undefined) post(c, { in: name, light });
  }
}
/** A text or number from an outlet, to all it's plugged into. */
function give(id, out, value) {
  const key = `${id} ${out}`;
  if (led || gave.get(key) === value) return;
  gave.set(key, value);
  for (const [, , to, name] of from(id, out)) tell(to, name);
}
const trigger = (id, out) => {
  if (led) return;
  for (const [, , to, name] of from(id, out)) post(by.get(to), { in: name, trigger: true });
};
/** A note gives its own words, then those that came in. */
const say = (c) =>
  give(c.id, 'text', [c.words.value.trim(), c.came.textContent].filter(Boolean).join('\n\n').slice(0, LONGEST));
async function picture(c, out, bitmap) {
  const to = from(c.id, out).filter(([, , id]) => by.get(id).wire);
  for (const [i, [, , id, name]] of to.entries()) {
    const one = i < to.length - 1 ? await createImageBitmap(bitmap) : bitmap;
    post(by.get(id), { in: name, picture: one }, [one]);
  }
  if (!to.length) bitmap.close();
  post(c, { sent: true });
}

// ---------- the cards' frames, by the rules of desk/custom/made-frame.js ----------
const NO = 'A website made with Hetu asks no other service.';
function hear(c, m) {
  if (!m || typeof m !== 'object') return;
  const answer = (n, x) => post(c, { reply: { n: Number(n), ...x } });
  if ('out' in m) c.gave = true;
  if (m.slow) c.slow = true;
  else if (typeof m.problem === 'string') console.error(`${c.name}: ${m.problem}`);
  else if (m.pinch) pinched(c, m.pinch);
  else if (m.ask) answer(m.ask.n, { error: NO });
  else if (m.pictures)
    answer(
      m.pictures.n,
      m.pictures.what === 'get' ? { error: 'That picture isn’t on the website.' } : { value: false },
    );
  else if (m.store)
    answer(
      m.store.n,
      m.store.do === 'set'
        ? { error: 'A website made with Hetu keeps nothing.' }
        : { value: { ask: false, get: null, delete: true }[m.store.do] ?? { used: 0, most: 0, pieces: [] } },
    );
  else if (m.tick) answer(m.tick.n, { value: 'Notes can’t be changed from the website.' });
  else if (m.picture instanceof ImageBitmap) picture(c, m.out, m.picture);
  else if (typeof m.out === 'string') {
    const type = c.out.find((x) => x.name === m.out)?.type, // only an outlet it has here
      now = performance.now();
    if (!(now - c.since < 1000)) Object.assign(c, { since: now, sent: 0 });
    if (++c.sent > OFTEN) return Number.isInteger(m.n) ? answer(m.n, { value: '' }) : undefined;
    if (Number.isInteger(m.n)) {
      if (type === 'trigger') trigger(c.id, m.out);
      answer(m.n, { value: '' });
    } else if (type === 'number')
      give(c.id, m.out, Number.isFinite(m.value) ? within(c.out, m.out, m.value).number : null);
    else if (type === 'text') give(c.id, m.out, String(m.value ?? '').slice(0, LONGEST));
    else if (type === 'light') give(c.id, m.out, safeLight(m.value) ?? undefined);
    else if (type === 'touch' && !led)
      for (const [, , to, name] of from(c.id, m.out))
        post(by.get(to), {
          in: name,
          touch: [safeTouch(m.value)].filter(Boolean).map((x) => ({ ...x, t: Date.now() })),
        });
  }
}
addEventListener('message', ({ source, data, ports }) => {
  const c = CARDS.find((x) => x.frame && x.frame.contentWindow === source);
  if (!c || (c.wire && !c.src) || data?.hetu !== 'hello' || !ports[0]) return;
  c.wire = ports[0];
  c.wire.onmessage = (e) => hear(c, e.data);
  post(c, { start: c.saved });
  const look = getComputedStyle(c.pane);
  post(c, {
    accent: look.getPropertyValue('--accent').trim(),
    theme: look.getPropertyValue('--theme').trim(),
    zooms: true,
    page: { big: false, phone: false },
  });
  for (const x of c.in) tell(c.id, x.name);
  c.joined?.();
  rest();
});

// ---------- the cards ----------
/** Where a socket is, from its card's corner. */
function socketAt(c, side, name) {
  const all = c[side],
    s = all.find((x) => x.name === name),
    i = all.filter((x) => !x.side === !s.side).indexOf(s);
  return s.side
    ? { x: side === 'in' ? 0 : c.w, y: Math.min(HEAD + GRID * (1 + 2 * i), c.h - 8), side: true }
    : { x: GRID * (1 + 2 * i), y: side === 'in' ? 0 : c.h };
}
const setPlace = (c) =>
  Object.assign(c.pane.style, { left: `${c.x}px`, top: `${c.y}px`, width: `${c.w}px`, height: `${c.h}px` });
function drawCords() {
  const list = CORDS.map(([a, out, b, name, type]) => {
    const [f, t] = [by.get(a), by.get(b)],
      p = socketAt(f, 'out', out),
      q = socketAt(t, 'in', name);
    return {
      from: a,
      to: b,
      a: { x: f.x + p.x, y: f.y + p.y },
      b: { ...q, x: t.x + q.x, y: t.y + q.y },
      live: type === 'video',
    };
  });
  const paths = roundPaths(routes(CARDS, list));
  svg.replaceChildren(
    ...paths.map((d, i) => {
      const p = document.createElementNS('http://www.w3.org/2000/svg', 'path');
      p.setAttribute('d', d);
      p.style.stroke = by.get(list[i].from).colour || 'var(--theme)';
      if (list[i].live) p.setAttribute('class', 'live');
      return p;
    }),
  );
}
function open(c) {
  const head = make('h2', '', c.name);
  c.pane = make('section');
  c.pane.setAttribute('aria-label', c.name);
  c.pane.style.setProperty('--line', c.colour || 'var(--theme)');
  if (c.kind === 'made' && c.colour) c.pane.style.setProperty('--accent', c.colour);
  c.pane.append(head);
  if (c.kind === 'made') {
    const [which, middle] = c.page || [];
    c.frame = make('iframe');
    c.frame.title = c.name;
    c.frame.setAttribute('sandbox', 'allow-scripts');
    if (c.src) c.frame.src = c.src;
    else c.frame.srcdoc = STARTS[which][0] + middle + STARTS[which][1];
    c.pane.append(c.frame);
  } else if (c.kind === 'note') {
    c.words = make('textarea');
    c.words.value = c.text;
    c.words.setAttribute('aria-label', c.name);
    c.words.addEventListener('input', () => say(c));
    c.came = make('p', 'came');
    c.came.hidden = true;
    c.pane.append(c.words, c.came);
  } else if (c.kind === 'button') {
    const press = make('button', 'press', c.name);
    press.addEventListener('click', () => trigger(c.id, 'trigger'));
    c.pane.append(press);
  } else if (c.kind === 'slider') {
    const range = make('input');
    Object.assign(range, { type: 'range', min: c.low ?? 0, max: c.high ?? 1, step: c.step ?? 0.01, value: c.value });
    range.setAttribute('aria-label', c.name);
    range.addEventListener('input', () => give(c.id, 'level', Number(range.value)));
    c.pane.append(range);
  }
  for (const side of ['in', 'out'])
    for (const s of c[side]) {
      const dot = make('i', 'socket'),
        at = socketAt(c, side, s.name);
      dot.title = s.label;
      Object.assign(dot.style, { left: `${at.x}px`, top: `${at.y}px` });
      c.pane.append(dot);
    }
  drag(c, head);
  setPlace(c);
  world.append(c.pane);
}
/** Its name moves a card. A press on it that goes nowhere shows the card as large as fits. */
function drag(c, head) {
  let at = null;
  head.addEventListener('pointerdown', (e) => {
    if (e.button || at) return;
    head.setPointerCapture(e.pointerId);
    c.pane.style.zIndex = ++front;
    at = { id: e.pointerId, x: e.clientX, y: e.clientY, from: [c.x, c.y], moved: false };
  });
  head.addEventListener('pointermove', (e) => {
    if (e.pointerId !== at?.id) return;
    const [dx, dy] = [e.clientX - at.x, e.clientY - at.y];
    at.moved ||= Math.hypot(dx, dy) > 5;
    if (!at.moved) return;
    const [x, y] = [dx, dy].map((d, i) => Math.round((at.from[i] + d / view.k) / GRID) * GRID);
    if (x === c.x && y === c.y) return;
    Object.assign(c, { x, y });
    setPlace(c);
    drawCords();
  });
  const end = (e) => {
    if (e.pointerId !== at?.id) return;
    if (!at.moved && e.type === 'pointerup') fit([c], 1.5);
    at = null;
    rest();
  };
  head.addEventListener('pointerup', end);
  head.addEventListener('pointercancel', end);
}

// ---------- moving around ----------
const ofStage = (x, y) => {
  const r = stage.getBoundingClientRect();
  return [x - r.left, y - r.top];
};
function show() {
  world.style.transform = `translate(${view.x}px, ${view.y}px) scale(${view.k})`;
  const g = GRID * view.k * 2 ** Math.max(0, Math.ceil(Math.log2(0.6 / view.k)));
  stage.style.backgroundSize = `${g}px ${g}px`;
  stage.style.backgroundPosition = `${view.x}px ${view.y}px`;
  rest();
}
/** Make it k as large, with the point x, y of the stage where it is. */
function zoomTo(k, x = stage.clientWidth / 2, y = stage.clientHeight / 2) {
  const now = Math.min(MOST, Math.max(LEAST, k)),
    r = now / view.k;
  view = { k: now, x: x - (x - view.x) * r, y: y - (y - view.y) * r };
  show();
}
const move = (dx, dy) => {
  view.x += dx;
  view.y += dy;
  show();
};
function fit(cards, most = 1) {
  const x = Math.min(...cards.map((c) => c.x)),
    y = Math.min(...cards.map((c) => c.y)),
    w = Math.max(...cards.map((c) => c.x + c.w)) - x,
    h = Math.max(...cards.map((c) => c.y + c.h)) - y,
    edge = stage.clientWidth < 720 ? 12 : 32,
    k = Math.max(LEAST, Math.min((stage.clientWidth - 2 * edge) / w, (stage.clientHeight - 2 * edge - 48) / h, most));
  view = { k, x: (stage.clientWidth - w * k) / 2 - x * k, y: (stage.clientHeight - 48 - h * k) / 2 - y * k };
  show();
}
/** Cards out of sight rest. Browsers stop drawing in a frame nobody sees, so one whose work goes on to a card in sight is asked for each next picture
 *  (made-frame.js, nudged): once it gave something since the last time, or else four times a second, so a slow phone never gets behind. */
let resting = 0,
  pacing = 0;
function rest() {
  clearTimeout(resting);
  resting = setTimeout(() => {
    const [w, h] = [stage.clientWidth, stage.clientHeight],
      seen = CARDS.filter((c) => {
        const [x, y] = [c.x * view.k + view.x, c.y * view.k + view.y];
        return x < w && y < h && x + c.w * view.k > 0 && y + c.h * view.k > 0;
      }).map((c) => c.id),
      needed = new Set(seen);
    for (const id of needed) for (const c of CORDS) if (c[2] === id) needed.add(c[0]); // a Set takes in what's added on the way
    for (const c of CARDS) {
      const rests = !seen.includes(c.id);
      c.asked = rests && needed.has(c.id);
      if (!c.wire || c.rests === rests) continue;
      c.rests = rests;
      post(c, { rest: rests });
    }
    if (CARDS.some((c) => c.wire && c.asked)) pacing ||= setInterval(pace, 33);
    else pacing = clearInterval(pacing) || 0;
  }, 150);
}
function pace() {
  const now = performance.now();
  if (document.hidden) return;
  for (const c of CARDS) {
    if (!c.wire || !c.asked || (!c.gave && now - c.askedAt < 250)) continue;
    c.askedAt = now;
    c.gave = false;
    if (c.slow) post(c, { beat: true });
    post(c, { frame: true });
  }
}

const fingers = new Map();
stage.addEventListener('pointerdown', (e) => {
  if (e.target.closest('section') || (e.pointerType === 'mouse' && e.button > 1)) return;
  if (e.button === 1) e.preventDefault();
  stage.setPointerCapture(e.pointerId);
  fingers.set(e.pointerId, ofStage(e.clientX, e.clientY));
});
const middle = (list) => [0, 1].map((i) => list.reduce((n, p) => n + p[i], 0) / list.length),
  apart = ([a, b]) => (b ? Math.hypot(a[0] - b[0], a[1] - b[1]) : 0);
stage.addEventListener('pointermove', (e) => {
  if (!fingers.has(e.pointerId)) return;
  const two = () => [...fingers.values()].slice(0, 2),
    was = two(),
    [x, y] = middle(was);
  fingers.set(e.pointerId, ofStage(e.clientX, e.clientY));
  const now = two(),
    [nx, ny] = middle(now);
  view.x += nx - x;
  view.y += ny - y;
  if (apart(was) && apart(now)) zoomTo((view.k * apart(now)) / apart(was), nx, ny);
  else show();
});
for (const end of ['pointerup', 'pointercancel'])
  stage.addEventListener(end, (e) => {
    fingers.delete(e.pointerId);
  });
const wheeled = ([mode, dx, dy], shift) => {
  const unit = mode === 1 ? 16 : mode === 2 ? stage.clientHeight : 1;
  if (shift && !dx) move(-dy * unit, 0);
  else move(-dx * unit, -dy * unit);
};
stage.addEventListener(
  'wheel',
  (e) => {
    if (e.target.closest('textarea, .came') && !e.ctrlKey && !e.metaKey) return;
    e.preventDefault();
    if (e.ctrlKey || e.metaKey) zoomTo(view.k * Math.exp(-e.deltaY * 0.01), ...ofStage(e.clientX, e.clientY));
    else wheeled([e.deltaMode, e.deltaX, e.deltaY], e.shiftKey);
  },
  { passive: false },
);
/** Two fingers, or the wheel, over a card: its frame says so, since the page can't see it. mid: where, in the card's own pixels. */
function pinched(c, { at, by: times, mid, two, turn, shift }) {
  const r = c.frame.getBoundingClientRect(),
    [x, y] = ofStage(r.left, r.top),
    here = mid && [x + mid[0] * view.k, y + mid[1] * view.k];
  if (at === 'turn') zoomTo(view.k * times, ...here);
  else if (at === 'wheel') wheeled(turn, shift);
  else if (at === 'end') c.pinch = null;
  else {
    const now = { apart: apart(two), mid: middle(two) }; // on the screen, so that the card's own moving doesn't count
    if (at === 'move' && c.pinch) {
      view.x += now.mid[0] - c.pinch.mid[0];
      view.y += now.mid[1] - c.pinch.mid[1];
      if (now.apart && c.pinch.apart) zoomTo((view.k * now.apart) / c.pinch.apart, ...here);
      else show();
    }
    c.pinch = now;
  }
}
stage.addEventListener('keydown', (e) => {
  if (e.target !== stage || e.ctrlKey || e.metaKey || e.altKey) return;
  const go = { ArrowLeft: [80, 0], ArrowRight: [-80, 0], ArrowUp: [0, 80], ArrowDown: [0, -80] }[e.key];
  if (go) move(...go);
  else if (e.key === '+' || e.key === '=') zoomTo(view.k * 1.25);
  else if (e.key === '-') zoomTo(view.k * 0.8);
  else if (e.key === '0') fit(CARDS);
  else return;
  e.preventDefault();
});
// The browser scrolls to what gets the keyboard. The board goes there instead.
stage.addEventListener('scroll', () => {
  const [x, y] = [stage.scrollLeft, stage.scrollTop];
  if (!x && !y) return;
  stage.scrollTo(0, 0);
  move(-x, -y);
});
for (const b of document.querySelectorAll('[data-by]'))
  b.addEventListener('click', () => zoomTo(view.k * Number(b.dataset.by)));
document.getElementById('all').addEventListener('click', () => fit(CARDS));
document.getElementById('again').addEventListener('click', () => location.reload());

for (const c of CARDS) open(c);
for (const c of CARDS) {
  if (c.kind === 'note') say(c);
  if (c.kind === 'slider') give(c.id, 'level', c.value);
}
drawCords();
fit(CARDS);
// Where the whole board would be too small to see, it starts at the card that all the others lead to.
if (view.k < 0.3) {
  const ends = CARDS.filter((c) => c.in.length && !c.out.length),
    last = ends.toSorted((a, b) => b.w * b.h - a.w * a.h)[0] || CARDS.at(-1);
  fit([last], 1);
}
let width = innerWidth;
addEventListener('resize', () => {
  if (innerWidth !== width) fit(CARDS); // not for a phone's keyboard or address bar
  width = innerWidth;
});
