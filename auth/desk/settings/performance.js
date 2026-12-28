// Settings: how the owner's machines are doing (src/system/performance.js measures and keeps it). First all of them, then one: what takes
// room there, by kind or by board (only the server says that), and its disk, memory and processor over time. It only shows; nothing here
// changes anything.
import { api } from '../shared/api.js';
import { bytes } from '../shared/bytes.js';
import { icon } from '../shared/icons.js';
import { chartAxes, chartLine } from '../shared/kit.js';
import { KINDS } from './takes-room.js';

export { bytes };

const HOUR = 3600_000,
  DAY = 24 * HOUR,
  AGAIN = 60_000;
const get = async (path = '') => {
  try {
    const r = await api(`/desk/api/performance${path}`);
    return { ok: r.ok, ...(await r.json().catch(() => ({}))) };
  } catch {
    return { ok: false, error: 'You seem to be offline.' };
  }
};
/** Memory, in the units it's sold in, which computers call GB too. */
const memory = (n) => `${(n / 2 ** 30).toFixed(1)}`;
/** Some of all: 9.6 of 74 GB, with the unit once when it's the same. */
export const outOf = (some, all) => {
  const [a, b] = [bytes(some), bytes(all)],
    unit = b.slice(b.indexOf(' '));
  return `${a.endsWith(unit) ? a.slice(0, -unit.length) : a} of ${b}`;
};
export const percent = (x) =>
  x === null || x === undefined ? '–' : x > 0 && x < 0.01 ? 'under 1%' : `${Math.round(100 * x)}%`;
const many = (n, one) => `${n.toLocaleString()} ${n === 1 ? one : `${one}s`}`;
/** When the disk is full at this pace. full: ms, 'never' or null (src/system/performance.js). */
export function fullIn(full) {
  if (full === null) return 'Too early to say when it’s full';
  const days = full === 'never' ? Infinity : full / DAY;
  if (days > 3650) return 'Room for more than ten years at this pace';
  return `Full in about ${days < 1.5 ? 'a day' : days < 60 ? `${Math.round(days)} days` : days < 700 ? `${Math.round(days / 30.4)} months` : `${Math.round(days / 365)} years`} at this pace`;
}
const PLACES = { shared: 'On several boards', others: 'Other people’s boards', none: 'Not on a board' };
const VIEWS = [
    ['kinds', 'What takes room'],
    ['boards', 'By board'],
    ['history', 'History'],
  ],
  SPANS = [
    ['day', 'Day'],
    ['week', 'Week'],
    ['month', 'Month'],
    ['year', 'Year'],
  ];

/** What stands under a chart of from..to, and where (0 to 1): hours, days or months, by the clock here. At most about eight. */
export function ticks(span, from, to) {
  const at = new Date(from),
    out = [],
    say = (o) => (t) => new Date(t).toLocaleString([], o);
  const [first, next, words] = {
    day: [
      () => at.setHours(Math.ceil((at.getHours() + 1) / 4) * 4, 0, 0, 0),
      () => at.setHours(at.getHours() + 4),
      say({ hour: 'numeric' }),
    ],
    week: [() => at.setHours(24, 0, 0, 0), () => at.setDate(at.getDate() + 1), say({ weekday: 'short' })],
    month: [
      () => at.setHours(24, 0, 0, 0),
      () => at.setDate(at.getDate() + 5),
      say({ month: 'short', day: 'numeric' }),
    ],
    year: [
      () => {
        at.setMonth(at.getMonth() + 1, 1);
        at.setHours(0, 0, 0, 0);
      },
      () => at.setMonth(at.getMonth() + 2),
      say({ month: 'short' }),
    ],
  }[span];
  for (first(); at.getTime() < to; next()) out.push([(at.getTime() - from) / (to - from), words(at.getTime())]);
  return out;
}
/** The line through values 0 to 1 at their times, with a gap where nothing was measured, in a chart 100 by 100. */
export function lineOf(points, { from, to, step }) {
  let last = null,
    d = '';
  for (const [at, v] of points) {
    if (v === null) {
      last = null;
      continue;
    }
    d += `${last !== null && at - last < 2.5 * step ? 'L' : 'M'}${((100 * (at - from)) / (to - from)).toFixed(2)} ${(100 - 100 * Math.max(0, Math.min(1, v))).toFixed(2)}`;
    last = at;
  }
  return d;
}

/** The page: { view, load(), stop() }. */
export function performancePart({ el, fill, iconButton, info }) {
  const view = el('div', { class: 'set-page perf' }, el('p', { class: 'quiet' }, 'Loading…'));
  let at = null,
    tab = 'kinds',
    span = 'week',
    timer = 0,
    asked = 0;
  const part = (of, label) =>
    el(
      'span',
      { class: 'perf-part', ...(label ? { role: 'img', 'aria-label': label } : { 'aria-hidden': 'true' }) },
      el('i', { style: { width: `${100 * Math.max(0, Math.min(1, of || 0))}%` } }),
    );
  const failed = (r) =>
    fill(view, el('p', { class: 'bad' }, r.error || 'This can’t be read just now. Try again in a moment.'));

  // ---------- all of them ----------
  const jobs = (m) =>
    [m.jobs && `${many(m.jobs, 'job')} running`, m.waiting && `${m.waiting} in line`].filter(Boolean).join(', ');
  const when = (t) =>
    new Date(t).toLocaleString(
      [],
      Date.now() - t < DAY ? { hour: 'numeric', minute: '2-digit' } : { month: 'short', day: 'numeric' },
    );
  const seen = (m) => (m.seenAt ? `Off, last seen ${when(m.seenAt)}` : 'Not started yet');
  function figure(name, words, of) {
    return el(
      'span',
      { class: 'perf-figure' },
      el('span', {}, el('span', { class: 'perf-name' }, name), words),
      part(of),
    );
  }
  function row(m, _, all) {
    const server = m.id === 'server',
      f = server ? m : m.figures,
      cards = all.some(hasCard),
      what = el(
        'span',
        { class: 'perf-what' },
        el('b', {}, m.name),
        el('small', {}, server ? 'Your boards and apps' : m.on ? jobs(m) || 'Connected' : seen(m)),
      );
    if (!f)
      return el(
        'li',
        {},
        el(
          'div',
          { class: 'perf-machine' },
          icon('screen'),
          what,
          el('small', { class: 'perf-none' }, m.on ? 'No figures yet' : ''),
        ),
      );
    // Old figures aren't shown as if they were from now. What it said before is still there to open.
    const now = server || (m.on && f.fresh);
    return el(
      'li',
      {},
      el(
        'button',
        { type: 'button', class: 'perf-machine', 'data-id': m.id, onclick: () => open(m) },
        icon(server ? 'server' : 'screen'),
        what,
        ...(now
          ? [
              figure('Processor', percent(f.cpu), f.cpu),
              cards && (hasCard(m) ? figure('Graphics', percent(f.gpu), f.gpu) : el('span')),
              figure('Memory', `${memory(f.mem)} of ${memory(f.memAll)} GB`, f.mem / f.memAll),
              figure('Disk', outOf(f.disk, f.diskAll), f.disk / f.diskAll),
            ]
          : [el('small', { class: 'perf-none perf-old' }, `Last figures ${when(f.at)}`)]),
        icon('into'),
      ),
    );
  }
  const hasCard = (m) => m.on && !!m.figures?.fresh && m.figures.gpu !== undefined;
  function drawAll({ machines }) {
    const up = machines.filter((m) => m.on).length,
      held = view.contains(document.activeElement) && document.activeElement.dataset.id;
    fill(
      view,
      el(
        'p',
        { class: 'perf-top' },
        el('b', {}, `${up} of ${machines.length}`),
        el('small', {}, `${machines.length === 1 ? 'machine' : 'machines'} on`),
        info(
          'set-perf-tip',
          'About performance',
          'The server Hetu runs on, and the computers paired with it. Only you see this, and the AIs you connected to Hetu. A computer sends its figures once you switch that on in the Hetu app there. On a PC with an NVIDIA graphics card that includes the card. It never sends which programs, files or windows are open.',
        ),
      ),
      el(
        'ul',
        { class: machines.some(hasCard) ? 'perf-list cards' : 'perf-list', 'aria-label': 'Machines' },
        machines.map(row),
      ),
    );
    if (held) view.querySelector(`[data-id="${held}"]`)?.focus();
  }

  // ---------- one ----------
  const picks = (label, all, now, pick) =>
    el(
      'div',
      { class: 'perf-picks', role: 'group', 'aria-label': label },
      all.map(([id, name]) =>
        el(
          'button',
          {
            type: 'button',
            class: 'perf-pick',
            'aria-pressed': String(id === now()),
            onclick: (e) => {
              for (const b of e.currentTarget.parentNode.children)
                b.setAttribute('aria-pressed', String(b === e.currentTarget));
              pick(id);
            },
          },
          name,
        ),
      ),
    );
  let one = null;
  const shown = () => (at === 'server' ? tab : 'history'); // what takes room is only known of the server
  /** The frame of one machine: made once, so what's in it changes without moving anything. */
  function frame(m) {
    const top = el('p', { class: 'perf-top' }),
      disk = el('div', { class: 'perf-disk', role: 'img' }),
      key = el('p', { class: 'perf-key' }),
      sum = el('div', { class: 'perf-sum' }, top, disk, key),
      body = el('div', { class: 'perf-body' }),
      foot = el('small', { class: 'perf-foot' });
    const spans = picks(
      'How long',
      SPANS,
      () => span,
      (id) => {
        span = id;
        past();
      },
    );
    const back = iconButton('back', 'All machines', () => {
      at = null;
      one = null;
      load().then(() => view.querySelector(`[data-id="${m.id}"]`)?.focus());
    });
    fill(
      view,
      el('div', { class: 'perf-back' }, back, el('h3', {}, m.name)),
      el(
        'div',
        { class: 'perf-tabs' },
        at === 'server'
          ? picks(
              'What to show',
              VIEWS,
              () => tab,
              (id) => {
                tab = id;
                show();
              },
            )
          : null,
        spans,
      ),
      sum,
      body,
      foot,
    );
    one = { top, disk, key, sum, body, foot, spans, now: null, charts: null };
    return back;
  }
  async function open(m) {
    at = m.id;
    frame(m).focus();
    await load();
  }
  const rows = (list, name, count) => {
    const most = Math.max(...list.map((x) => x.bytes), 1);
    return el(
      'ul',
      { class: 'perf-rows' },
      list.map((x) =>
        el(
          'li',
          {},
          el('span', {}, name(x)),
          el('small', {}, count(x)),
          part(x.bytes / most),
          el('span', { class: 'perf-size' }, bytes(x.bytes)),
        ),
      ),
    );
  };
  function show() {
    const d = one.now,
      past_ = shown() === 'history';
    if (!d) return;
    one.spans.classList.toggle('off', !past_);
    one.sum.hidden = past_;
    if (past_) {
      past();
      return;
    }
    one.charts = null;
    fill(
      one.body,
      tab === 'kinds'
        ? rows(
            d.kinds,
            (k) => KINDS[k.id]?.[0] ?? k.id,
            (k) => (KINDS[k.id]?.[1] && k.n !== undefined ? many(k.n, KINDS[k.id][1]) : ''),
          )
        : rows(
            d.boards,
            (b) => b.name ?? PLACES[b.id],
            (b) => (b.cards === undefined ? '' : many(b.cards, 'card')),
          ),
    );
    one.foot.textContent = d.missing
      ? 'The notes couldn’t be asked just now, so they aren’t counted here.'
      : `${fullIn(d.full)}.${d.mailed ? ' You get an email when the disk is 80% full.' : ''}`;
  }
  function drawOne(d) {
    one.now = d;
    if (d.id !== 'server') {
      show();
      return;
    }
    const rest = Math.max(0, d.disk - d.total),
      of = (n) => `${(100 * n) / d.diskAll}%`;
    fill(
      one.top,
      el('b', {}, bytes(d.disk)),
      el('small', {}, `of ${bytes(d.diskAll)} on the disk`),
      d.week === null
        ? null
        : el(
            'small',
            { class: 'perf-week' },
            Math.abs(d.week) < 5e7
              ? 'About the same as a week ago'
              : `${d.week > 0 ? '+' : '−'}${bytes(Math.abs(d.week))} this week`,
          ),
    );
    one.disk.setAttribute(
      'aria-label',
      `Hetu ${bytes(d.total)}, everything else ${bytes(rest)}, free ${bytes(d.diskAll - d.disk)}`,
    );
    fill(one.disk, el('i', { style: { width: of(d.total) } }), el('i', { style: { width: of(rest) } }));
    fill(
      one.key,
      el('span', {}, el('i'), 'Hetu ', el('small', {}, bytes(d.total))),
      el('span', {}, el('i'), 'Everything else on the server ', el('small', {}, bytes(rest))),
    );
    show();
  }

  // ---------- over time ----------
  const LINES = [
    ['disk', 'Disk'],
    ['mem', 'Memory'],
    ['cpu', 'Processor'],
    ['gpu', 'Graphics card'],
    ['gmem', 'Graphics memory'],
  ];
  function charts(card) {
    const made = LINES.slice(0, card ? 5 : 3).map(([id, name]) => {
      const now = el('b'),
        most = el('small'),
        box = el('div', { class: 'card-chart', role: 'img' });
      return {
        id,
        name,
        now,
        most,
        box,
        node: el(
          'div',
          { class: 'perf-line' },
          el('div', { class: 'perf-side' }, el('span', {}, name), now, most),
          box,
        ),
      };
    });
    fill(
      one.body,
      el(
        'div',
        { class: 'perf-lines' },
        made.map((c) => c.node),
      ),
    );
    return made;
  }
  async function past() {
    const mine = one,
      wanted = span,
      r = await get(`/${at}/history?span=${wanted}`);
    if (mine !== one || !one || shown() !== 'history' || wanted !== span) return;
    if (!r.ok) {
      one.charts = null;
      fill(one.body, el('p', { class: 'bad' }, r.error || 'The history can’t be read just now.'));
      return;
    }
    const cs = (one.charts ??= charts(!!r.gmemAll)),
      d = one.now,
      under = ticks(span, r.from, r.to),
      all = { disk: r.diskAll, mem: r.memAll, cpu: 1, gpu: 1, gmem: r.gmemAll },
      top = (k) => Math.max(...r.points.map((p) => p[k] ?? 0), 0);
    const facts = {
      disk: [bytes(d.disk), `of ${bytes(d.diskAll)}`],
      mem: [`${memory(d.mem)} GB`, `most ${memory(top('memMost'))} of ${memory(d.memAll)}`],
      cpu: [percent(d.cpu), `most ${percent(top('cpuMost'))}`],
      gpu: [percent(d.gpu), `most ${percent(top('gpuMost'))}`],
      gmem: [d.gmemAll ? `${memory(d.gmem)} GB` : '–', `most ${memory(top('gmemMost'))} of ${memory(r.gmemAll ?? 0)}`],
    };
    cs.forEach((c, i) => {
      const last = i === cs.length - 1;
      c.now.textContent = facts[c.id][0];
      c.most.textContent = facts[c.id][1];
      c.box.setAttribute('aria-label', `${c.name} over the ${span}: ${facts[c.id].join(', ')}`);
      const line = chartLine(c.box);
      chartAxes(c.box, { up: [[0], [1]], across: under.map(([x, words]) => (last ? [x, words] : [x])) });
      let mark = c.box.querySelector('.perf-release');
      if (!mark) {
        mark = line.cloneNode();
        mark.setAttribute('class', 'perf-release');
        line.before(mark);
      }
      mark.setAttribute(
        'd',
        r.releases.map((t) => `M${((100 * (t - r.from)) / (r.to - r.from)).toFixed(2)} 0V100`).join(''),
      );
      line.setAttribute(
        'd',
        lineOf(
          r.points.map((p) => [p.at, (p[c.id] ?? null) === null || !all[c.id] ? null : p[c.id] / all[c.id]]),
          r,
        ),
      );
    });
    const began = r.points[0]?.at;
    fill(
      one.foot,
      d.fresh === false ? `Nothing new since ${when(d.at)}. ` : null,
      `${fullIn(d.full)}.`,
      began && began - r.from > 2 * r.step
        ? ` It’s been measured since ${new Date(began).toLocaleString([], span === 'day' ? { hour: 'numeric', minute: '2-digit' } : { month: 'short', day: 'numeric' })}.`
        : null,
      r.releases.length ? el('span', { class: 'perf-mark' }, 'Hetu changed') : null,
    );
  }

  async function load() {
    clearTimeout(timer);
    const mine = ++asked,
      r = await get(at ? `/${at}` : '');
    if (mine !== asked) return;
    if (r.ok) {
      if (at) drawOne(r);
      else drawAll(r);
    } else if (at ? !one.now : !view.querySelector('.perf-list')) failed(r);
    timer = setTimeout(() => {
      if (view.isConnected) {
        if (document.hidden) timer = setTimeout(load, AGAIN);
        else load();
      }
    }, AGAIN);
  }
  return {
    view,
    load,
    stop: () => {
      clearTimeout(timer);
      asked++;
    },
  };
}
