// A chart somebody wrote themselves: code in a custom card that takes numbers and answers with shapes, in <script type="hetu/chart" data-name="petals">.
// Here is what goes into it (askFor), what may come out of it (cleanShapes), and how a card's page draws that (makeCharts). The server reads the code out of a
// card with componentIn, and src/custom/components.js runs it sealed off, for the cards that have charts. Pages, workers and the server share this file.
const NAME = /^[a-z][a-z0-9-]{0,31}$/,
  HETUS = ['chart', 'text-box', 'button'];
export const MAX_VALUES = 2000,
  MAX_SHAPES = 600,
  MAX_NUMBERS = 6000,
  MAX_ANSWER = 200_000,
  FAR = 10_000;
/** Whether someone may give their own chart this name. Those of Hetu's own parts stay Hetu's. */
export const isChartName = (name) => typeof name === 'string' && NAME.test(name) && !HETUS.includes(name);

const TAG = /<script\b([^>]{0,300})>/gi,
  KIND = /\btype\s*=\s*["']?hetu\/chart(?=["'\s]|$)/i;
/** The chart a card's code has in it, { name, code }, or null. Only the first counts, and only with a name it may have. */
export function componentIn(html) {
  const text = String(html);
  for (const m of text.matchAll(TAG)) {
    if (!KIND.test(m[1])) continue;
    const from = m.index + m[0].length,
      end = text.slice(from).search(/<\/script/i),
      name = /\bdata-name\s*=\s*["']?([a-z0-9-]+)/.exec(m[1])?.[1];
    return end > 0 && isChartName(name) ? { name, code: text.slice(from, from + end) } : null;
  }
  return null;
}

const number = (n, low, high, none) =>
  typeof n === 'number' && Number.isFinite(n) ? Math.max(low, Math.min(high, n)) : none;
const STYLE = { kind: 0, line: 2, fill: 0, dots: 0, dot: 6, wide: 70, grid: 0 };
/** What the chart's code is given for one drawing, from what a card asked, or null when there's too much of it. look: the settings of "chart" in the look in use. */
export function askFor(raw, { look = null, dark = false, still = false } = {}) {
  if (!raw || !Array.isArray(raw.values) || raw.values.length > MAX_VALUES) return null;
  const called = Array.isArray(raw.names) ? raw.names : [],
    kept = raw.values.map((v, i) => [Number(v), i]).filter(([v]) => Number.isFinite(v)),
    values = kept.map(([v]) => v);
  const bars = !!raw.bars || look?.kind === 2,
    least = values.reduce((a, b) => Math.min(a, b), values[0] ?? 0),
    most = values.reduce((a, b) => Math.max(a, b), values[0] ?? 1);
  // As Hetu's own chart: from the lowest to the highest number, and bars stand on 0.
  const from = number(raw.from, -1e15, 1e15, bars ? Math.min(0, least) : least),
    to = number(raw.to, -1e15, 1e15, most);
  const marks = (Array.isArray(raw.marks) ? raw.marks : [])
    .slice(0, 20)
    .map((m) => [].concat(m))
    .filter(([n]) => Number.isFinite(n))
    .map(([n, words]) => [n, String(words ?? '').slice(0, 40)]);
  return {
    values,
    names: kept.map(([, i]) => String(called[i] ?? '').slice(0, 40)),
    from,
    to: to > from ? to : from + 1,
    marks,
    bars,
    wide: number(raw.wide, 10, 2000, 200),
    dark: !!dark,
    still: !!still,
    style: { ...STYLE, ...(look || {}) },
  };
}

const TAKES = { M: 2, L: 2, H: 1, V: 1, C: 6, S: 4, Q: 4, T: 2, A: 7, Z: 0 };
/** Shapes as they're sent: a path written as text becomes a list of its commands and numbers. */
export function plainShapes(list) {
  if (!Array.isArray(list)) return list;
  return list.map((s) =>
    typeof s?.d === 'string'
      ? {
          ...s,
          d: (s.d.match(/[a-z]|[+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?/gi) || []).map((x) =>
            /^[a-z]$/i.test(x) ? x : Number(x),
          ),
        }
      : s,
  );
}
const PLACES = {
  path: [],
  circle: ['cx', 'cy', 'r'],
  line: ['x1', 'y1', 'x2', 'y2'],
  rect: ['x', 'y', 'w', 'h'],
  text: ['x', 'y', 'size'],
};
export const INKS = ['accent', 'fg', 'dim', 'rule', 'surface', 'well', 'bad'];
/**
 * What came out, made anew from checked numbers, names of colours and short words: { shapes }, or { why } it can't be drawn. text: JSON.
 */
export function cleanShapes(text) {
  if (typeof text !== 'string' || !text) return { why: 'draw has to return a list of shapes.' };
  if (text.length > MAX_ANSWER) return { why: `The shapes are more than ${MAX_ANSWER} characters as JSON.` };
  let list;
  try {
    list = JSON.parse(text);
  } catch {
    return { why: 'draw has to return a list of shapes.' };
  }
  if (!Array.isArray(list) || !list.length) return { why: 'draw has to return a list with at least one shape.' };
  if (list.length > MAX_SHAPES) return { why: `${MAX_SHAPES} shapes is the most.` };
  let used = 0;
  const ok = (n) => typeof n === 'number' && Number.isFinite(n) && Math.abs(n) <= FAR && ++used <= MAX_NUMBERS,
    shapes = [];
  for (const [i, s] of list.entries()) {
    const no = (what) => ({
      why:
        used > MAX_NUMBERS ? `${MAX_NUMBERS} numbers is the most, in all shapes together.` : `Shape ${i + 1}: ${what}`,
    });
    if (!s || typeof s !== 'object' || !Object.hasOwn(PLACES, s.is))
      return no(`is has to be one of ${Object.keys(PLACES).join(', ')}.`);
    const one = { is: s.is };
    for (const k of PLACES[s.is]) {
      if (!ok(s[k]) || (['r', 'w', 'h', 'size'].includes(k) && s[k] < 0))
        return no(`${k} has to be a number${['r', 'w', 'h', 'size'].includes(k) ? ' from 0' : ''}, up to ${FAR}.`);
      one[k] = s[k];
    }
    if (s.is === 'path') {
      const d = [];
      if (!Array.isArray(s.d) || !/^m$/i.test(s.d[0])) return no('d has to be a path that begins with M.');
      for (let at = 0; at < s.d.length;) {
        const c = s.d[at++],
          takes = typeof c === 'string' && c.length === 1 ? TAKES[c.toUpperCase()] : undefined;
        if (takes === undefined) return no('d has something in it that isn’t a path’s command.');
        const from = at;
        while (at < s.d.length && typeof s.d[at] !== 'string') {
          if (!ok(s.d[at])) return no(`d has a number that’s too large, or isn’t one.`);
          at++;
        }
        const got = s.d.slice(from, at);
        if (takes ? !got.length || got.length % takes : got.length) return no(`${c} in d takes ${takes} numbers.`);
        d.push(c, ...(takes === 7 ? got.map((n, k) => (k % 7 === 3 || k % 7 === 4 ? (n ? 1 : 0) : n)) : got));
      }
      one.d = d;
    }
    if (s.is === 'rect' && s.round !== undefined) one.round = number(s.round, 0, 100, 0);
    if (s.is === 'text') {
      one.says = String(s.says ?? '')
        .replace(/[\p{Cc}\p{Cf}]/gu, '')
        .slice(0, 40);
      one.at = ['start', 'end'].includes(s.at) ? s.at : 'middle';
    }
    for (const k of ['fill', 'line'])
      if (s.is === 'line' && k === 'fill') continue;
      else if (INKS.includes(s[k])) one[k] = s[k];
      else if (s[k] !== undefined && s[k] !== null && s[k] !== 'none' && typeof s[k] !== 'number')
        return no(`${k} has to be one of ${INKS.join(', ')}.`);
    one.width = number(s.width, 0, 50, 1);
    one.see = number(s.see, 0, 1, 1);
    shapes.push(one);
  }
  return { shapes };
}

const NS = 'http://www.w3.org/2000/svg',
  AS = { w: 'width', h: 'height', size: 'font-size' };
/** The shapes as a picture that's 100 high and wide wide. */
export function paintShapes(shapes, wide) {
  const svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('viewBox', `0 0 ${wide} 100`);
  svg.setAttribute('class', 'card-own');
  svg.setAttribute('aria-hidden', 'true');
  for (const s of shapes) {
    const e = document.createElementNS(NS, s.is);
    for (const k of PLACES[s.is]) e.setAttribute(AS[k] || k, s[k]);
    if (s.is === 'path') e.setAttribute('d', s.d.join(' '));
    if (s.round) e.setAttribute('rx', s.round);
    if (s.is === 'text') {
      e.textContent = s.says;
      e.setAttribute('text-anchor', s.at);
    }
    e.style.fill = s.fill ? `var(--${s.fill})` : 'none';
    e.style.stroke = s.line ? `var(--${s.line})` : 'none';
    e.style.strokeWidth = s.width;
    e.style.opacity = s.see;
    svg.append(e);
  }
  return svg;
}

const APART = 33,
  HOLD = 300,
  LATE = 5000; // ms between two drawings of one chart, that its place stays empty the first time, and until nothing is expected any more
/**
 * The charts in a card's page. draw: Hetu's own (kit.js), which stands under the other and is there at once when that fails. send(ask): asks the desk.
 * problem(text): for the chart written in this very card, which is drawn here, so its writer sees what's wrong. now(): { look, dark, still }.
 */
export function makeCharts({ draw, send, problem, now }) {
  const states = new WeakMap(),
    waiting = new Map();
  let on = false,
    count = 0,
    mine,
    sizes = null;
  const wideOf = (box) =>
    box.clientWidth && box.clientHeight ? Math.round((1000 * box.clientWidth) / box.clientHeight) / 10 : 0;
  /** The chart in this card's own code. */
  function own() {
    if (mine !== undefined) return mine;
    const tag = document.querySelector('script[type="hetu/chart"]');
    if (!tag) return document.readyState === 'loading' ? null : (mine = null);
    const name = tag.dataset.name,
      called = `The chart “${String(name || '').slice(0, 32)}”`;
    mine = null;
    if (!isChartName(name)) {
      problem(
        'A chart needs a name of its own: <script type="hetu/chart" data-name="petals">, with small letters, digits and hyphens, and not chart, button or text-box.',
      );
      return null;
    }
    // It has no page where it runs for other cards, so it gets none here either.
    const none = ['window', 'document', 'self', 'globalThis', 'parent', 'top', 'hetu'];
    let fn = null;
    try {
      fn = new Function(...none, `${tag.textContent}\n;return typeof draw === 'function' ? draw : null;`)();
      if (!fn) problem(`${called} needs a function draw({ values, names, from, to, wide, … }).`);
    } catch (e) {
      problem(`${called}: ${e?.message ?? e}`);
    }
    return (mine = {
      name,
      make(ask) {
        if (!fn) return null;
        try {
          const r = cleanShapes(JSON.stringify(plainShapes(fn(ask))));
          if (r.why) problem(`${called}: ${r.why}`);
          return r.shapes || null;
        } catch (e) {
          problem(`${called}: ${e?.message ?? e}`);
          return null;
        }
      },
    });
  }
  const leave = (s) => {
    clearTimeout(s.hold);
    s.box.classList.remove('as-own', 'as-waits');
    s.svg?.remove();
    s.svg = null;
  };
  function show(s, shapes, wide) {
    const svg = paintShapes(shapes, wide);
    clearTimeout(s.hold);
    if (s.svg?.parentNode === s.box) s.svg.replaceWith(svg);
    else s.box.prepend(svg);
    s.svg = svg;
    s.box.classList.remove('as-waits');
    s.box.classList.add('as-own');
  }
  function rawOf(s) {
    const { names, from, to, marks, bars } = s.how,
      under = [...s.box.querySelectorAll(':scope > .card-axis:not(.up)')].map((x) => x.textContent),
      given = Array.isArray(names) ? names : under.length === s.values.length ? under : [];
    return {
      values: s.values.map(Number),
      names: given.map((x) => String(x ?? '').slice(0, 40)),
      from,
      to,
      marks: marks?.map?.((m) => [].concat(m)),
      bars: !!bars,
      wide: s.wide,
    };
  }
  function go(s) {
    s.timer = 0;
    s.wide = wideOf(s.box);
    if (!s.wide || !s.live) return; // one without a size is drawn when it gets one
    const its = s.how.as ? own() : null;
    if (its && its.name === s.how.as) {
      const ask = askFor(rawOf(s), now()),
        shapes = ask && its.make(ask);
      return shapes ? show(s, shapes, s.wide) : leave(s);
    }
    if (!on || s.none) return leave(s);
    if (s.values.length > MAX_VALUES) return leave(s);
    const n = ++count;
    s.asked = n;
    s.at = performance.now();
    waiting.set(n, s);
    if (!s.svg) {
      s.box.classList.add('as-waits');
      clearTimeout(s.hold);
      s.hold = setTimeout(() => s.box.classList.remove('as-waits'), HOLD);
    }
    s.late = setTimeout(() => answer({ n }), LATE);
    try {
      send({ n, ...(s.how.as ? { as: String(s.how.as).slice(0, 40) } : {}), ...rawOf(s) });
    } catch {
      answer({ n });
    }
  }
  /** One drawing on its way at a time. What comes meanwhile is drawn after it, the newest only. */
  function want(s) {
    if (s.asked) {
      s.again = true;
      return;
    }
    if (s.timer) return;
    const wait = APART - (performance.now() - s.at);
    if (wait > 0) s.timer = setTimeout(go, wait, s);
    else go(s);
  }
  function answer(m) {
    const s = waiting.get(m?.n);
    if (!s) return;
    waiting.delete(m.n);
    clearTimeout(s.late);
    s.asked = 0;
    if (!s.live) return;
    if (m.none) s.none = true;
    if (Array.isArray(m.shapes)) show(s, m.shapes, s.wide);
    else if (!m.wait) leave(s);
    if (s.again) {
      s.again = false;
      want(s);
    }
  }
  const known = () => [...document.querySelectorAll('.card-chart')].map((box) => states.get(box)).filter(Boolean);
  return {
    chart(box, values, how = {}) {
      const all = Array.from(values),
        { as, names, ...plain } = how || {};
      draw(box, all, plain);
      let s = states.get(box);
      if (!s) {
        states.set(box, (s = { box, at: -1e9, svg: null }));
        (sizes ||= new ResizeObserver((seen) => {
          for (const { target } of seen) {
            const x = states.get(target),
              wide = wideOf(target);
            if (x?.live && Math.abs(wide - (x.wide || 0)) > wide / 50) want(x);
          }
        })).observe(box);
      }
      if (as !== undefined && s.how?.as !== as) s.none = false;
      s.values = all;
      s.how = how || {};
      s.live = !s.how.own;
      if (!s.live) return leave(s);
      if (on || as) want(s);
      else leave(s);
    },
    answer,
    /** The desk says that charts of someone's own are in use, that others are now, or that none is any more. */
    use(now) {
      on = !!now;
      for (const s of known()) {
        s.none = false;
        if (s.live) want(s);
      }
    },
    /** The look or the scheme changed: the chart of this very card is drawn here, so the desk says nothing. */
    again() {
      for (const s of known()) if (s.live && s.how.as && own()?.name === s.how.as) want(s);
    },
  };
}
