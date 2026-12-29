// The parts of the kit (guide/) that need code as well as styles. The desk's own cards import them, and src/custom/made.js puts them
// into the cards written for Hetu, where hetu.chart is drawChart.
const chartNS = 'http://www.w3.org/2000/svg';

/**
 * Shows a text that changes many times a second, like a figure that follows a wave. It changes the words that are there. Putting new ones in their place
 * (textContent) makes Chrome work out the styles of the whole desk again, each time.
 */
export function setText(node, text) {
  const words = node.firstChild;
  if (words?.nodeType !== 3 || words.nextSibling) {
    if (node.textContent !== text) node.textContent = text;
  } else if (words.data !== text) words.data = text;
}

/** A line in a <div class="card-chart">. It's 100 high and wide wide, and stretches with the box. Answers the path: give it a d. */
export function chartLine(box, wide = 100) {
  const had = box.querySelector(':scope > svg > .card-line');
  if (had) return had;
  const svg = document.createElementNS(chartNS, 'svg');
  svg.setAttribute('viewBox', `0 0 ${wide} 100`);
  svg.setAttribute('preserveAspectRatio', 'none');
  svg.setAttribute('aria-hidden', 'true');
  const [marks, line] = ['card-marks', 'card-line'].map((name) => {
    const path = document.createElementNS(chartNS, 'path');
    path.setAttribute('class', name);
    svg.append(path);
    return path;
  });
  box.prepend(svg);
  return line;
}

/**
 * Lines behind what a card-chart draws, and what they stand for: up, levels from 0 at the bottom to 1, and across, places from 0
 * at the left to 1. Each is [where, its words, if any]. Call it again when they change.
 */
export function chartAxes(box, { up = [], across = [] }) {
  chartLine(box);
  const wide = box.querySelector(':scope > svg').viewBox.baseVal.width,
    at = (n) => +n.toFixed(2);
  box
    .querySelector('.card-marks')
    .setAttribute(
      'd',
      up.map(([y]) => `M0 ${at(100 - 100 * y)}H${wide}`).join('') +
        across.map(([x]) => `M${at(x * wide)} 0V100`).join(''),
    );
  for (const old of box.querySelectorAll(':scope > .card-axis')) old.remove();
  const word = (side, how, n, text) => {
    if (!text) return;
    const s = document.createElement('span');
    s.className = `card-axis${side}`;
    s.style[how] = `${at(100 * n)}%`;
    s.setAttribute('aria-hidden', 'true');
    s.textContent = text;
    box.append(s);
  };
  for (const [y, text] of up) word(' up', 'top', 1 - y, text);
  for (const [x, text] of across) word('', 'left', x, text);
}

// The look in use can have a chart of its own (looks.js, "chart"): these numbers, or null for Hetu's. What was drawn is kept, to draw it again in another one.
let worn = null;
const drawn = new WeakMap(),
  dotted = new WeakMap();
/** Draw every chart, now and from now on, in this look. */
export function wearChart(look) {
  if (JSON.stringify(look) === JSON.stringify(worn)) return;
  worn = look;
  for (const box of document.querySelectorAll('.card-chart')) if (drawn.has(box)) drawChart(box, ...drawn.get(box));
}
/** A line through these points that bends, but never over the highest or under the lowest place there is. */
const bent = (at) =>
  at
    .map(([x, y], i) => {
      if (!i) return `M${x} ${y}`;
      const [px, py] = at[i - 1],
        a = at[i - 2] || at[i - 1],
        b = at[i + 1] || at[i],
        held = (v) => Math.max(0, Math.min(100, v)).toFixed(2);
      return `C${(px + (x - a[0]) / 6).toFixed(2)} ${held(py + (y - a[1]) / 6)} ${(x - (b[0] - px) / 6).toFixed(2)} ${held(y - (b[1] - py) / 6)} ${x} ${y}`;
    })
    .join('');

/**
 * Draws numbers in a <div class="card-chart">, and again each time it's called. from and to: the bottom and the top, or left
 * out, the lowest and the highest number. marks: numbers with a thin line across, each alone or as [number, its words]. bars: bars,
 * not a line. dot: a dot on the last one. own: in Hetu's own look, whatever is in use.
 */
export function drawChart(box, values, { from, to, marks = [], bars = false, dot = false, own = false } = {}) {
  drawn.set(box, [Array.from(values), { from, to, marks, bars, dot, own }]);
  const look = own ? {} : worn || {},
    meant = bars;
  bars ||= look.kind === 2;
  const all = Array.from(values, Number).filter(Number.isFinite),
    pick = (given, best, none) => (Number.isFinite(given) ? given : all.reduce((a, b) => best(a, b), all[0] ?? none));
  // Bars stand on nothing, so their bottom is 0 unless the card says otherwise.
  const low = pick(bars ? (from ?? Math.min(0, pick(undefined, Math.min, 0))) : from, Math.min, 0),
    high = pick(to, Math.max, 1),
    span = high - low;
  const y = (n) => (100 - 100 * (span ? Math.max(0, Math.min(1, (n - low) / span)) : 0.5)).toFixed(2),
    last = all.length - 1;
  const line = chartLine(box),
    wide = 100 / Math.max(1, all.length),
    x = (i) => (last ? (100 * i) / last : 50).toFixed(2);
  box.classList.toggle('bars', bars);
  const named = marks.map((m) => [].concat(m));
  box.querySelector('.card-marks').setAttribute('d', named.map(([n]) => `M0 ${y(n)}H100`).join(''));
  for (const old of box.querySelectorAll(':scope > .card-axis.up')) old.remove();
  for (const [n, words] of named)
    if (words) {
      const s = document.createElement('span');
      s.className = 'card-axis up';
      s.style.top = `${y(n)}%`;
      s.textContent = words;
      box.append(s);
    }
  const share = (look.wide ?? 70) / 100,
    at = all.map((n, i) => [Number(x(i)), Number(y(n))]),
    stands = y(Math.max(low, 0));
  line.setAttribute(
    'd',
    bars
      ? all
          .map(
            (n, i) =>
              `M${(wide * (i + (1 - share) / 2)).toFixed(2)} ${stands}V${y(n)}h${(wide * share).toFixed(2)}V${stands}z`,
          )
          .join('')
      : !last || last < 0
        ? ''
        : look.kind === 1
          ? bent(at)
          : all.map((n, i) => `${i ? 'L' : 'M'}${x(i)} ${y(n)}`).join(''),
  );
  line.style.strokeWidth = look.line && !bars ? `${look.line}px` : '';
  // Below the line, and lines across, as the look says.
  const filled = !bars && last > 0 && look.fill ? line.getAttribute('d') + `V100H${x(0)}z` : '';
  let under = box.querySelector('.card-under');
  if (filled && !under) {
    under = document.createElementNS(chartNS, 'path');
    under.setAttribute('class', 'card-under');
    line.before(under);
  }
  if (filled) {
    under.setAttribute('d', filled);
    under.style.opacity = look.fill / 100;
  } else under?.remove();
  if (look.grid) {
    const marks = box.querySelector('.card-marks');
    marks.setAttribute(
      'd',
      marks.getAttribute('d') +
        Array.from({ length: look.grid }, (_, i) => `M0 ${((100 * (i + 1)) / (look.grid + 1)).toFixed(2)}H100`).join(
          '',
        ),
    );
  }
  // Dots: as the card asks for them, on every number, or none. A card that wanted bars gets none on them.
  const which =
      bars || meant || !all.length
        ? []
        : look.dots === 1
          ? all.map((_, i) => i)
          : look.dots === 2 || !dot
            ? []
            : [last],
    size = look.dot,
    dots = (dotted.get(box) || []).filter((d) => d.parentNode === box);
  for (const extra of dots.splice(which.length)) extra.remove();
  which.forEach((i, k) => {
    let d = dots[k];
    if (!d) {
      d = document.createElement('span');
      d.className = 'card-dot';
      box.append(d);
    }
    d.style.left = `${x(i)}%`;
    d.style.top = `${y(all[i])}%`;
    dots[k] = d;
    d.style.width = d.style.height = size ? `${size}px` : '';
    d.style.margin = size ? `${-size / 2}px 0 0 ${-size / 2}px` : '';
  });
  dotted.set(box, dots);
}

// ---------- a slider with a scale ----------
const SNAP = 7,
  TWICE = 350,
  AWAY = 48; // px a finger is held at a point, ms between two presses that put it back, and px off the slider for fine steps
/** Where a number lies on a scale from low to high, 0 to 1, and back. how: 'linear'; 'log', the same way for each doubling, for pitch and time; or a power, which gives the loud end more room when it's over 1. */
export function scaleOf(low, high, how = 'linear') {
  const k = typeof how === 'number' && how > 0 ? how : 1,
    log = how === 'log' && low > 0,
    held = (n) => Math.max(0, Math.min(1, n));
  return {
    at: (v) =>
      held(log ? Math.log(Math.max(low, v) / low) / Math.log(high / low) : Math.max(0, (v - low) / (high - low)) ** k),
    of: (p) => (log ? low * (high / low) ** held(p) : low + (high - low) * held(p) ** (1 / k)),
  };
}
/** A number somebody typed: "−6", "+3,5 dB", "1.2k". Null when there's none in it. */
export function typedNumber(text) {
  const m = /([+\-−–]?)\s*(\d+(?:[.,]\d+)?|[.,]\d+)\s*(k(?![a-z]*g))?/i.exec(String(text));
  return m ? (/[-−–]/.test(m[1]) ? -1 : 1) * Number(m[2].replace(',', '.')) * (m[3] ? 1000 : 1) : null;
}
/** The point a hand at this place is held at, or null. points: places from 0 to 1, near: how far off still counts. */
export const heldAt = (place, points, near) =>
  points.reduce(
    (best, p) =>
      Math.abs(p - place) <= near && (best === null || Math.abs(p - place) < Math.abs(best - place)) ? p : best,
    null,
  );

/**
 * Makes an <input type="range"> easier to set: marks under it, points that hold it, fine steps, and its value to type.
 * from, to, step: the scale. fine: the smallest step, a tenth of step when left out. scale: 'linear', 'log' or a power (scaleOf). start: where it is
 * at first, and goes back to with a double press. marks: numbers to draw, each alone or as [number, words]. snap: numbers that hold it; the marks and start when left out.
 * unit, words(n): how the value reads. typed(text): the number somebody typed, or null. out: the element that shows it, an output in its row when left out. on(n): it changed by hand.
 * A hand moves it by step and is held at the points. With Shift, or the finger well above or below, it goes a tenth as fast, by fine, and with Alt nothing holds it.
 * Answers { value (to read, and to set without a call to on), input, root (what to put on the card, when input wasn't on it yet), typing() }.
 */
export function makeSlider(
  input,
  {
    from = Number(input.min || 0),
    to = Number(input.max || 100),
    step = Number(input.step) || 1,
    fine = step / 10,
    scale = 'linear',
    start,
    marks = [],
    snap,
    unit = '',
    words,
    typed = typedNumber,
    out,
    on,
  } = {},
) {
  const line = scaleOf(from, to, scale),
    even = scale === 'linear',
    points = marks.map((m) => (Array.isArray(m) ? m : [m, String(m).replace('-', '−')]));
  const places = (n) => (String(n).split('.')[1] || '').length,
    digits = Math.min(6, places(+step.toFixed(6))),
    most = Math.min(6, places(+fine.toFixed(6)));
  const fit = (v, by) => +Math.max(from, Math.min(to, from + Math.round((v - from) / by) * by)).toFixed(6);
  const says =
    words ||
    ((n) =>
      `${n < 0 ? '−' : ''}${Math.abs(n).toFixed(Math.abs(n - fit(n, step)) < fine / 2 ? digits : most)}${unit ? `${unit === '%' || unit === '°' ? '' : ' '}${unit}` : ''}`);
  const holds = (snap || [...points.map(([n]) => n), ...(start === undefined ? [] : [start])]).map((n) => ({
    n,
    p: line.at(n),
  }));
  Object.assign(input, even ? { min: from, max: to, step: fine } : { min: 0, max: 1, step: 'any' });
  const place = () => (even ? line.at(Number(input.value)) : Number(input.value)),
    read = () => fit(line.of(place()), fine);
  const show = () => {
    const text = says(read());
    if (out && !out.querySelector('input')) setText(out, text);
    input.setAttribute('aria-valuetext', text);
    input.style.setProperty('--to', String(place())); // for one that's filled up to there
  };
  const put = (v) => {
    input.value = String(even ? v : line.at(v));
    show();
  };
  const tell = (kind) => input.dispatchEvent(new Event(kind, { bubbles: true }));
  /** By hand: as if the browser had moved it, so whoever listens to the input hears it. */
  const move = (v) => {
    const to = fit(v, fine);
    if (Math.abs(to - read()) < fine / 1000) return;
    put(to);
    tell('input');
  };
  input.addEventListener('shown', show); // a cord moved it (driven.js)
  /** It stands upright in a row that says so (guide/fader.css, which turns it): up is on, and along it is up and down. */
  const upright = () => !!input.closest('.upright'),
    along = (e) => (upright() ? -e.clientY : e.clientX);
  input.addEventListener('input', () => {
    show();
    on?.(read());
  });

  // Marks, where the middle of the thumb is at their number. A word that would touch another stays away; the ends and the start go first.
  const box = document.createElement('span'),
    ticks = document.createElement('span');
  box.className = 'card-slider';
  ticks.className = 'card-ticks';
  ticks.setAttribute('aria-hidden', 'true');
  if (input.parentNode) input.replaceWith(box);
  box.append(input);
  if (points.length) {
    box.append(ticks);
    for (const [n, text] of points) {
      const s = document.createElement('span');
      s.style.setProperty('--p', line.at(n));
      if (n === start) s.className = 'start';
      const b = document.createElement('b');
      b.textContent = text;
      s.append(b);
      ticks.append(s);
    }
    const all = [...ticks.children],
      first = (s, i) => (s.className ? 0 : i === 0 || i === all.length - 1 ? 1 : 2);
    let wide = 0;
    const room = () => {
      if (!box.clientWidth || box.clientWidth === wide) return;
      wide = box.clientWidth;
      const kept = [];
      for (const s of all) s.firstChild.hidden = false;
      for (const s of all
        .map((x, i) => [first(x, i), i, x])
        .sort((a, b) => a[0] - b[0] || a[1] - b[1])
        .map((x) => x[2])) {
        const mid = 8 + (wide - 16) * Number(s.style.getPropertyValue('--p')),
          half = s.firstChild[upright() ? 'offsetHeight' : 'offsetWidth'] / 2;
        if (kept.some(([m, h]) => Math.abs(m - mid) < h + half + 4)) s.firstChild.hidden = true;
        else kept.push([mid, half]);
      }
    };
    new ResizeObserver(room).observe(box);
  }

  // A hand on it. The page moves the thumb itself, since a browser's own knows neither points nor fine steps.
  let hand = null,
    before = { t: -1e9, x: 0 };
  input.style.touchAction = 'pan-y';
  input.addEventListener('pointerdown', (e) => {
    if (input.disabled || e.button || !e.isPrimary) return;
    e.preventDefault();
    input.focus({ preventScroll: true });
    input.setPointerCapture(e.pointerId);
    const r = input.getBoundingClientRect(),
      [long, from, middle] = upright()
        ? [r.height, -r.bottom, r.left + r.width / 2]
        : [r.width, r.left, r.top + r.height / 2],
      wide = Math.max(1, long - 16 * (long / (input.offsetWidth || long)));
    const x = along(e),
      at = (x - from - (long - wide) / 2) / wide,
      twice = start !== undefined && e.timeStamp - before.t < TWICE && Math.abs(x - before.x) < 12;
    before = { t: twice ? -1e9 : e.timeStamp, x };
    // Pressed on the thumb, it stays where it is until the hand moves.
    const on = Math.abs(at - place()) * wide <= 10;
    hand = {
      id: e.pointerId,
      x,
      middle,
      wide,
      p: on ? place() : at,
      was: read(),
      still: true,
    };
    if (twice) {
      hand = null;
      move(start);
      tell('change');
    } else if (!on) go(e);
  });
  const go = (e) => {
    const slow = e.shiftKey || Math.abs((upright() ? e.clientX : e.clientY) - hand.middle) > AWAY;
    hand.p = Math.max(0, Math.min(1, hand.p + ((along(e) - hand.x) / hand.wide) * (slow ? 0.1 : 1)));
    hand.x = along(e);
    const near =
      slow || e.altKey
        ? null
        : heldAt(
            hand.p,
            holds.map((h) => h.p),
            SNAP / hand.wide,
          );
    move(near !== null ? holds.find((h) => h.p === near).n : fit(line.of(hand.p), slow || e.altKey ? fine : step));
  };
  input.addEventListener('pointermove', (e) => {
    if (hand?.id !== e.pointerId || (hand.still && Math.abs(along(e) - hand.x) < 2)) return;
    hand.still = false;
    go(e);
  });
  for (const end of ['pointerup', 'pointercancel'])
    input.addEventListener(end, (e) => {
      if (hand?.id !== e.pointerId) return;
      const { was, still } = hand;
      hand = null;
      if (!still) before.t = -1e9;
      if (read() !== was) tell('change');
    });

  // Keys: a step, with Shift a fine one, and Page Up and Page Down to the next point.
  const sorted = holds.map((h) => h.n).sort((a, b) => a - b);
  input.addEventListener('keydown', (e) => {
    const way = { ArrowRight: 1, ArrowUp: 1, ArrowLeft: -1, ArrowDown: -1 }[e.key],
      page = { PageUp: 1, PageDown: -1 }[e.key];
    if ((!way && !page) || e.ctrlKey || e.metaKey || e.altKey) return;
    e.preventDefault();
    const v = read(),
      next =
        page > 0 ? (sorted.find((n) => n > v + fine / 2) ?? to) : (sorted.findLast((n) => n < v - fine / 2) ?? from);
    // On a curved scale a step is a share of the way, not an amount.
    move(
      page
        ? next
        : even
          ? v + way * (e.shiftKey ? Math.max(fine, step / 10) : step)
          : line.of(place() + way * (e.shiftKey ? 0.002 : 0.02)),
    );
    tell('change');
  });

  // Its value, to press and type over.
  out ??= box.parentElement?.querySelector('output');
  if (out) {
    // As wide as its longest value from the start, so that the slider keeps its size while it moves.
    out.style.minWidth = `${Math.max(...[from, to, start ?? from, from + step, to - step, ...points.map(([n]) => n), ...Array.from({ length: 9 }, (_, i) => fit(line.of((i + 1) / 10), step))].map((n) => says(n).replace(/[ .,:]/g, '').length + says(n).replace(/[^ .,:]/g, '').length / 2))}ch`;
    out.classList.add('card-value');
    out.tabIndex = 0;
    out.setAttribute('role', 'button');
    out.title = 'Type a value';
    const type = () => {
      if (input.disabled || out.querySelector('input')) return;
      const field = document.createElement('input'),
        v = read();
      field.type = 'text';
      field.size = 1;
      field.value = says(v);
      field.setAttribute('aria-label', 'Value');
      field.enterKeyHint = 'done';
      out.replaceChildren(field);
      field.focus();
      field.select();
      let over = false;
      const done = (take) => {
        if (over) return;
        over = true;
        const n = take && field.value !== says(v) ? typed(field.value) : null;
        out.replaceChildren();
        if (Number.isFinite(n)) {
          move(n);
          tell('change');
        }
        show();
      };
      // The first press in a card can take the keyboard from it for a moment, while the desk looks whose it is. That isn't somebody leaving the field.
      const opened = performance.now();
      let leaves = false;
      field.addEventListener('blur', () => {
        if (leaves || over || performance.now() - opened > 500) return done(true);
        setTimeout(() => {
          if (!over) {
            field.focus({ preventScroll: true });
            field.select();
          }
        }, 40);
      });
      field.addEventListener('keydown', (e) => {
        e.stopPropagation();
        if (e.key === 'Tab') leaves = true;
        if (e.key === 'Enter' || e.key === 'Escape') {
          e.preventDefault();
          done(e.key === 'Enter');
          out.focus({ preventScroll: true });
        }
      });
      for (const k of ['input', 'change']) field.addEventListener(k, (e) => e.stopPropagation()); // half a number isn't the slider's
    };
    out.addEventListener('click', (e) => {
      e.preventDefault();
      type();
    });
    out.addEventListener('keydown', (e) => {
      if (e.target === out && (e.key === 'Enter' || e.key === ' ')) {
        e.preventDefault();
        type();
      }
    });
  }
  if (start !== undefined && !input.hasAttribute('value')) put(start);
  else show();
  return {
    input,
    root: box,
    get value() {
      return read();
    },
    set value(v) {
      put(fit(Number(v), fine));
    },
    typing: () => !!out?.querySelector('input'),
  };
}

// ---------- notes of music ----------
// The look in use can have notes of its own (looks.js, "notes"), or null for Hetu's.
let noted = null;
/** Draw notes from now on in this look. A canvas shows it when its card draws again. */
export function wearNotes(look) {
  noted = look;
}
/**
 * Notes on a canvas, each a bar as long as it sounds. x: the canvas’s 2d context, in CSS px. Each of list: { from, to: its left and right, at: the middle of its height,
 * colour, strength (0 to 1, how hard it's played), now (it sounds), past (it's over), hit (a drum, which has no length: a short bar that shows how hard it's played also before it sounds), thick (its height, 6 when left out), faint (a last factor on how strong it shows) }.
 * The look says { corners, height, gap, drawn: 1 for outlines, colour: 1 for one colour, waiting: how strong a note shows that doesn't sound, in % }.
 */
export function drawNotes(x, list) {
  const { corners = 1, height = 6, gap = 2, drawn = 0, colour = 0, waiting = 35 } = noted || {},
    one = colour ? getComputedStyle(x.canvas).getPropertyValue('--accent').trim() : '',
    held = (n) => Math.max(0, Math.min(1, n));
  x.save();
  for (const n of list) {
    const tall = ((n.thick ?? 6) * height) / 6,
      wide = n.hit ? 5 : Math.max(3, n.to - n.from - gap),
      rest = (waiting / 100) * (drawn ? 1.7 : 1);
    x.globalAlpha = held(
      (n.hit
        ? n.past
          ? 0.2
          : 0.3 + 0.7 * held(n.strength ?? 1)
        : n.now
          ? 0.6 + 0.4 * held(n.strength ?? 1)
          : n.past
            ? rest * 0.43
            : rest) * (n.faint ?? 1),
    );
    x.fillStyle = x.strokeStyle = one || n.colour;
    const edge = drawn ? 0.75 : 0;
    x.beginPath();
    x.roundRect(
      n.from + edge,
      n.at - tall / 2 + edge,
      Math.max(1, wide - 2 * edge),
      Math.max(1, tall - 2 * edge),
      Math.min(corners, tall / 2, wide / 2),
    );
    // An outline is filled while its note sounds, and drawn stronger than a bar, since there's less of it.
    if (drawn) {
      x.lineWidth = 1.5;
      x.stroke();
    }
    if (!drawn || n.now) x.fill();
  }
  x.restore();
}
