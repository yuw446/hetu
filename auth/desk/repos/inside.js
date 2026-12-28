// What a part of a repository is made of, over the board: its files, then one file's functions, then one function's steps, and the
// real code at the end. One goes in by a card's button and out by the trail, as with a board on a board, and nothing is kept as a
// board. It only shows: the server says what's there and where each card goes (repo-inside.js, laid() in map.js), as plain text.
import { fit, READS } from '../boards/camera.js';
import { routes, bends, roundPath, portSlots, portWidth } from '../cords/route.js';
import { cordsBox, strands } from '../cords/strands.js';
import { broughtIn, makeRoam } from '../boards/roam.js';
import { scrollsIn } from '../boards/wheel.js';
import { colourCss } from '../cards/dress.js';
import { openCode } from './repo-code.js';
import { addButton, rangeOf } from '../custom/code.js';
import { faceOf } from './repo.js';

const NS = 'http://www.w3.org/2000/svg',
  LEAST = 0.2,
  MARGIN = 56;
const WHAT = {
  files: ['files', 'A cord goes from a file to one it uses.'],
  functions: ['functions', 'A cord goes from a function to one it calls. Green ones are asked for from outside.'],
  steps: ['steps, in order', 'A cord goes from a step to one that works on what it made.'],
};
/** The order to read cards in when they're in one column: the steps as they happen, others as they lie, row by row. */
export const inRows = (what, parts) =>
  what === 'steps' ? [...parts] : [...parts].sort((a, b) => a.y - b.y || a.x - b.x);
/** What the button into a card says. */
export const wayIn = (into, what) =>
  into.page !== undefined
    ? 'Show these'
    : into.fn !== undefined
      ? 'Show its steps'
      : what === 'files' && into.files.length > 3
        ? 'Show these files'
        : 'Look inside';

/**
 * helpers: the desk's. top: { part, from, name, ask(want), load(file) }, as partView gives it, and accent, the part's own colour.
 * For X-ray (xray.js) also pick(p): they point at a part, picked(key) → whether they do, and level(want, view): a level shows, with view: { part(key), mark(key → number), reveal(key), redraw(), asked() }, add(range): code that's highlighted goes into the question, asked() → the stretches that are in it. phone(): whether cards go in one column. closed(): it's shut.
 * Answers { root, close(), redraw() }; the desk puts root on the page.
 */
/** Where a piece of code that's shown on a card is in its file: [from, to], or null. The card shows it without the space before its lines, so space doesn't count. line: where the card's code starts. */
export function placeOf(full, piece, line = 1) {
  const bare = piece.replace(/\s+/g, '');
  if (!bare) return null;
  const start = full
      .split('\n')
      .slice(0, line - 1)
      .join('\n').length,
    at = [];
  let all = '';
  for (let i = start; i < full.length; i++)
    if (!/\s/.test(full[i])) {
      all += full[i];
      at.push(i);
    }
  const i = all.indexOf(bare);
  return i < 0 ? null : [at[i], at[i + bare.length - 1] + 1];
}
export function openInside(helpers, top, { phone, closed }) {
  const { el, fill, iconButton, icon } = helpers;
  const way = [{ name: top.part.name, want: {} }]; // the levels gone into: { name, want, got?, cam?, from? }, from being the card that was opened
  let code = null,
    turn = 0,
    drawn = null,
    marked = new Map();

  const trail = el('nav', { class: 'trail', 'aria-label': 'What you’re looking into' });
  const world = el('div', { class: 'inside-world' }),
    stage = el('div', { class: 'inside-stage' }, world),
    said = el('div', { class: 'inside-said', role: 'status' });
  const now = () => way.at(-1),
    can = () => !phone() && !!now().got;
  const roam = makeRoam(helpers, {
    stage,
    world,
    can,
    whole,
    least: LEAST,
    // Words in a card can be selected with the mouse, and scrolled with a finger where there's more of them.
    takes: (e) =>
      !e.target.closest('button, a') &&
      !(e.pointerType === 'mouse' ? e.target.closest('.pane-body') : scrollsIn(e.target, stage, { x: true, y: true })),
    shown: (cam) => {
      now().cam = cam;
      placeAdds();
    },
  });
  const { bar: zoom, see } = roam;
  const root = el(
    'section',
    { class: 'inside', 'aria-label': `Inside ${top.part.name}`, tabindex: '-1', style: { '--accent': top.accent } },
    stage,
    said,
    trail,
    zoom,
  );
  /** Draw this level again as it stands, with the keys where they were. */
  function redraw() {
    if (!now().got) return;
    const a = document.activeElement,
      key = world.contains(a) && a.closest('[data-key]')?.dataset.key,
      act = a?.dataset?.act,
      down = stage.scrollTop;
    draw();
    stage.scrollTop = down;
    if (key && act)
      world.querySelector(`[data-key="${CSS.escape(key)}"] [data-act="${act}"]`)?.focus({ preventScroll: true });
  }
  const view = {
    part: (key) => now().got?.parts.find((p) => p.key === key),
    mark: (m) => {
      marked = m;
      redraw();
    },
    reveal: (key) => reveal(key),
    redraw,
    asked: () => code?.mark(),
  };

  // ---------- where one looks ----------
  const rooms = () => [...now().got.parts, ...now().got.groups];
  /** All of it, or, when it would be too small to read, the start of it. */
  function whole() {
    const all = rooms(),
      w = stage.clientWidth,
      h = stage.clientHeight - 48,
      c = fit(all, w, h, MARGIN, READS),
      x0 = Math.min(...all.map((r) => r.x)),
      y0 = Math.min(...all.map((r) => r.y));
    return { ...c, x: Math.max(c.x, MARGIN - x0 * c.scale), y: Math.max(c.y, MARGIN - y0 * c.scale) + 48 };
  }
  /** Move no more than it takes to have a card in view. */
  function reveal(key) {
    const c = now().got.parts.find((p) => p.key === key);
    if (!c || phone()) return;
    see(broughtIn(roam.cam(), c, stage.clientWidth, stage.clientHeight, { top: 72 }));
  }

  // ---------- one level ----------
  function draw() {
    const { got } = now(),
      flat = phone();
    drawn = flat;
    root.classList.toggle('flat', flat);
    zoom.hidden = flat;
    const nodes = new Map(got.parts.map((p) => [p.key, card(p, got)]));
    const frames = flat
      ? []
      : got.groups.map((g) =>
          el(
            'div',
            {
              class: 'inside-group',
              style: { left: `${g.x}px`, top: `${g.y}px`, width: `${g.w}px`, height: `${g.h}px` },
            },
            el('b', {}, g.name),
          ),
        );
    const [count, about] = WHAT[got.what] || ['', ''];
    fill(
      world,
      el('p', { class: 'inside-about' }, `${got.parts.length} ${count}. ${flat ? '' : about}`),
      ...frames,
      flat ? null : cords(got, nodes),
      ...inRows(got.what, got.parts).map((p) => nodes.get(p.key)),
    );
    if (flat) {
      world.style.transform = '';
      stage.scrollTop = now().down || 0;
    } else see(now().cam || whole());
  }
  function card(p, got) {
    const face = faceOf(helpers);
    face.show(p, got);
    if (p.snip) {
      const pre = el('pre', { class: 'inside-snip', tabindex: '0', 'aria-label': 'Its code' }, p.snip);
      if (p.says) face.front.append(pre);
      else fill(face.front, pre);
    }
    const go = p.into ? iconButton('enter', wayIn(p.into, got.what), () => enter(p), { 'data-act': 'inside' }) : null;
    const read = p.file
      ? iconButton('code', p.line > 1 ? `Open its code, at line ${p.line}` : 'Open its code', () => show(p))
      : null;
    const on = top.picked?.(p.key),
      aim = top.pick
        ? iconButton('aim', on ? 'Stop pointing at it' : 'Point at it', () => top.pick(p), {
            'aria-pressed': String(!!on),
            'data-act': 'point',
          })
        : null,
      n = marked.get(p.key);
    const accent = p.colour ? colourCss(p.colour) : top.accent;
    return el(
      'section',
      {
        class: `pane${on ? ' xray-on' : ''}${marked.size && !n ? ' away' : ''}`,
        'data-key': p.key,
        'aria-label': p.name,
        style: {
          '--accent': accent,
          ...(phone() ? {} : { left: `${p.x}px`, top: `${p.y}px`, width: `${p.w}px`, height: `${p.h}px` }),
        },
        onpointerenter: () => light(p.key),
        onpointerleave: () => light(null),
        onfocusin: () => light(p.key),
        onfocusout: () => light(null),
      },
      el(
        'header',
        { class: 'pane-bar', ondblclick: () => p.into && enter(p) },
        el('span', { class: 'badge' }, icon(p.icon || 'code')),
        n ? el('b', { class: 'xray-n' }, String(n)) : null,
        el('span', { class: 'title', title: p.name }, p.name),
      ),
      el(
        'div',
        { class: 'pane-body' },
        el(
          'div',
          { class: 'card-root' },
          el('div', { class: 'card-swap' }, face.front, face.back),
          el(
            'div',
            { class: 'card-bar' },
            face.turn,
            aim,
            read,
            go,
            el('span', { class: 'card-said', title: p.size }, p.size),
          ),
        ),
      ),
    );
  }
  function cords(got, nodes) {
    const at = new Map(got.parts.map((p) => [p.key, p])),
      ends = { from: new Map(), to: new Map() };
    for (const c of got.cords) for (const e of ['from', 'to']) ends[e].set(c[e], (ends[e].get(c[e]) || 0) + 1);
    const spot = (n) => portSlots([n]).at[0];
    for (const [e, side] of [
      ['from', 'out'],
      ['to', 'in'],
    ])
      for (const [key, n] of ends[e])
        nodes.get(key).append(
          el('span', {
            class: `port ${side}`,
            'aria-hidden': 'true',
            style: { '--c': `${spot(n)}px`, '--w': `${portWidth(n)}px` },
          }),
        );
    const list = got.cords.map(({ from, to }) => {
      const f = at.get(from),
        t = at.get(to);
      return {
        from,
        to,
        wide: 2,
        a: { x: f.x + spot(ends.from.get(from)), y: f.y + f.h },
        b: { x: t.x + spot(ends.to.get(to)), y: t.y },
      };
    });
    const ways = routes(got.parts, list),
      round = bends(ways),
      look = strands(ways, list, [], round),
      box = cordsBox(ways);
    const svg = document.createElementNS(NS, 'svg');
    svg.setAttribute('class', 'cords');
    svg.setAttribute('aria-hidden', 'true');
    svg.setAttribute('viewBox', `${box.x} ${box.y} ${box.w} ${box.h}`);
    Object.assign(svg.style, { left: `${box.x}px`, top: `${box.y}px`, width: `${box.w}px`, height: `${box.h}px` });
    list.forEach((c, i) => {
      const line = document.createElementNS(NS, 'path');
      line.setAttribute('class', 'cord-line');
      line.setAttribute('d', roundPath(ways[i], round[i]));
      line.style.setProperty('--wide', `${look[i].width}px`);
      if (look[i].clip) {
        const left = document.createElementNS(NS, 'clipPath'),
          shape = document.createElementNS(NS, 'path');
        left.id = `inside-left-${i}`;
        shape.setAttribute('d', look[i].clip);
        left.append(shape);
        svg.append(left);
        line.setAttribute('clip-path', `url(#${left.id})`);
      }
      line.dataset.from = c.from;
      line.dataset.to = c.to;
      svg.append(line);
    });
    return svg;
  }
  /** The cords of the card that's pointed at stand out. */
  function light(key) {
    for (const l of world.querySelectorAll('.cord-line'))
      l.classList.toggle('lit', key !== null && (l.dataset.from === key || l.dataset.to === key));
  }

  // ---------- in and out ----------
  function showTrail() {
    const last = way.length - 1;
    fill(
      trail,
      el('button', { type: 'button', title: `Back to ${top.name}`, onclick: close }, top.name),
      icon('unfold'),
      ...way.flatMap((l, i) =>
        i === last
          ? [el('b', { 'aria-current': 'location', title: l.name }, l.name)]
          : [
              el('button', { type: 'button', title: `Back to ${l.name}`, onclick: () => out(i) }, l.name),
              icon('unfold'),
            ],
      ),
      iconButton('close', 'Back to the board', close),
    );
  }
  async function open() {
    const mine = ++turn,
      level = now();
    showTrail();
    shut();
    if (!level.got) {
      fill(world);
      fill(said, el('p', {}, 'Reading the code…'));
      zoom.hidden = true;
      const r = await top.ask(level.want).catch(() => ({ error: 'That didn’t work. Try again in a moment.' }));
      if (mine !== turn) return;
      if (!r.ok) {
        const file = level.want.files?.[0];
        const read = file && r.status === 422; // asking again won't help
        return fill(
          said,
          el(
            'div',
            { class: 'card-root' },
            el(
              'div',
              { class: 'card-off' },
              el('p', { role: 'alert' }, r.error || 'That didn’t work. Try again in a moment.'),
              el(
                'button',
                {
                  class: 'card-go',
                  type: 'button',
                  onclick: () => (read ? show({ name: level.name, file, line: 1 }) : open()),
                },
                read ? 'Open its code' : 'Try again',
              ),
            ),
          ),
        );
      }
      level.got = r;
    }
    fill(said);
    marked = new Map();
    top.level?.(level.want, view);
    draw();
    world.classList.remove('came');
    void world.offsetWidth;
    world.classList.add('came');
  }
  function enter(p) {
    now().down = stage.scrollTop;
    way.push({ name: p.name.replace(/^\d+\. /, ''), want: p.into, from: p.key });
    open().then(() => root.focus({ preventScroll: true }));
  }
  /** Back to level i, on the card that was opened there. */
  function out(i) {
    const { from } = way[i + 1];
    way.length = i + 1;
    open().then(() =>
      world.querySelector(`[data-key="${CSS.escape(from)}"] [data-act="inside"]`)?.focus({ preventScroll: true }),
    );
  }

  // ---------- the code itself ----------
  function show(p) {
    shut();
    const code_ = top.part.code.find((x) => x.file === p.file);
    if (!code_) return;
    code = openCode(helpers, {
      part: { name: p.name, code: [code_], line: p.line },
      from: top.from,
      load: top.load,
      add: top.add,
      asked: top.asked,
      put: (r) => {
        r.classList.add('inside-code');
        root.append(r);
        root.classList.add('reading');
      },
      closed: () => {
        code = null;
        root.classList.remove('reading');
        world.querySelector(`[data-key="${CSS.escape(p.key || '')}"]`)?.classList.remove('read');
      },
    });
    world.querySelector(`[data-key="${CSS.escape(p.key || '')}"]`)?.classList.add('read');
    if (p.key) reveal(p.key);
  }
  function shut() {
    code?.close();
  }

  // ---------- code that's highlighted on a card ----------
  const snipOf = (n) => (n?.nodeType === 1 ? n : n?.parentElement)?.closest('.inside-snip');
  /** What's selected of the code on one card. A selection that runs on past it, as three quick presses make, is cut off at its end. */
  function held() {
    const s = getSelection();
    if (!s?.rangeCount || s.isCollapsed) return null;
    const r = s.getRangeAt(0).cloneRange(),
      pre = snipOf(r.startContainer);
    if (!pre || !world.contains(pre)) return null;
    if (!pre.contains(r.endContainer)) r.setEnd(pre, pre.childNodes.length);
    return r.toString().trim() ? { pre, text: r.toString(), box: r.getBoundingClientRect() } : null;
  }
  const adds = top.add
    ? addButton(helpers, async () => {
        const h = held(),
          p = h && now().got?.parts.find((x) => x.key === h.pre.closest('[data-key]').dataset.key);
        if (!p) return;
        getSelection().removeAllRanges();
        placeAdds();
        const got = await top.load(p.file);
        if (shutNow) return;
        if (!got.ok) return show(p); // which says what's wrong
        const full = got.text.replace(/\r\n?/g, '\n'),
          upTo = (n) => full.split('\n').slice(0, n).join('\n').length;
        top.add(rangeOf(full, ...(placeOf(full, h.text, p.line) || [upTo(p.line - 1), upTo(p.to || p.line)]))); // all of the part's lines, where the card shows them otherwise
      })
    : null;
  /** Its button goes under it, inside what shows of the level. */
  function placeAdds() {
    if (!adds) return;
    const h = held();
    adds.hidden = !h;
    if (!h) return;
    const r = root.getBoundingClientRect(),
      s = stage.getBoundingClientRect(),
      w = adds.offsetWidth,
      tall = adds.offsetHeight,
      under = h.box.bottom + 6;
    if (h.box.bottom < s.top || h.box.top > s.bottom) {
      adds.hidden = true;
      return;
    }
    adds.style.left = `${Math.max(s.left + 4, Math.min(h.box.right - w, s.right - w - 4)) - r.left}px`;
    adds.style.top = `${(under + tall <= s.bottom ? under : Math.max(s.top + 4, h.box.top - tall - 6)) - r.top}px`;
  }
  if (adds) {
    root.append(adds);
    document.addEventListener('selectionchange', placeAdds);
    stage.addEventListener('scroll', placeAdds, true);
  }

  // ---------- hands and keys ----------
  // The board's own keys stay out of it while it's covered: it would add cards, or move, unseen.
  function key(e) {
    if (
      document.querySelector('dialog[open], .ctx:not(.fading)') ||
      e.target.closest?.('input, textarea, select, .xray, .editor, .bar, .menu, .panel, .spend')
    )
      return;
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      if (code) shut();
      else if (way.length > 1) out(way.length - 2);
      else close();
      return;
    }
    if (e.metaKey || e.ctrlKey || e.altKey) {
      if (/^[gz]$/i.test(e.key)) e.stopPropagation();
      return;
    }
    if (['Tab', 'Enter', ' ', 'Shift'].includes(e.key) || e.key.startsWith('Arrow') || e.key.startsWith('Page')) return;
    e.stopPropagation();
    roam.key(e);
  }
  document.addEventListener('keydown', key, true);
  const resized = () => {
    if (now().got && phone() !== drawn) draw();
  };
  addEventListener('resize', resized);

  let shutNow = false;
  function close() {
    if (shutNow) return;
    shutNow = true;
    turn++;
    roam.stop();
    shut();
    document.removeEventListener('keydown', key, true);
    document.removeEventListener('selectionchange', placeAdds);
    removeEventListener('resize', resized);
    root.remove();
    closed();
  }
  open();
  return { root, close };
}
