// The Envelope card's drawing: the shape of a note, which you drag. A square is where a stage ends, a round dot in the middle of a
// slope bends it. Each stage keeps its own part of the width, so one that moves leaves the others where they are.
import { ENVELOPES, bent, bowOf, envelopeName, knobFor, knobsOf, says } from './synth-rules.js';
import { chartAxes, chartLine } from '../shared/kit.js';

const ZONES = { attack: [0, 0.25], decay: [0.25, 0.52], sustain: [0.52, 0.72], release: [0.72, 1] };
const NAMES = { attack: 'Attack', decay: 'Decay', sustain: 'Sustain', release: 'Release' };
const LEAST = 0.12; // of its part, for the shortest: there's always a slope to see, and two squares never lie on each other
const clamp = (v) => Math.max(0, Math.min(1, v));
const acrossTo = (stage, k) => {
  const [a, b] = ZONES[stage];
  return a + (b - a) * (LEAST + (1 - LEAST) * k);
};
const backFrom = (stage, x) => {
  const [a, b] = ZONES[stage];
  return clamp(((x - a) / (b - a) - LEAST) / (1 - LEAST));
};

/** The slopes of an envelope, each from and to a point [across, up], 0 to 1. */
export function slopes(k) {
  const top = [acrossTo('attack', k.attack), 1],
    low = [acrossTo('decay', k.decay), k.sustain],
    end = [ZONES.sustain[1], k.sustain];
  return { attack: [[0, 0], top], decay: [top, low], release: [end, [acrossTo('release', k.release), 0]] };
}
/** Where its handles are. A slope with no height has nothing to bend. */
export function handles(k) {
  const s = slopes(k),
    at = { attack: s.attack[1], decay: s.decay[1], release: s.release[1] };
  for (const [stage, [a, b]] of Object.entries(s))
    if (Math.abs(b[1] - a[1]) >= 0.04)
      at[`${stage}Bend`] = [(a[0] + b[0]) / 2, a[1] + (b[1] - a[1]) * bent(0.5, k[`${stage}Bend`])];
  return at;
}
/** What the settings become when a handle, or the level that's held ('sustain'), goes to a place. */
export function dragged(k, which, [x, y]) {
  if (which === 'sustain') return { sustain: clamp(y) };
  if (which === 'decay') return { decay: backFrom('decay', x), sustain: clamp(y) };
  if (!which.endsWith('Bend')) return { [which]: backFrom(which, x) };
  const [a, b] = slopes(k)[which.slice(0, -4)];
  return Math.abs(b[1] - a[1]) < 0.04 ? {} : { [which]: bowOf((y - a[1]) / (b[1] - a[1])) };
}
/** The line itself, in a box 100 by 100. */
export function envelopePath(k) {
  const s = slopes(k),
    points = [[0, 0]];
  for (const stage of ['attack', 'decay', 'release']) {
    const [a, b] = s[stage];
    for (let i = 0; i <= 32; i++)
      points.push([a[0] + (b[0] - a[0]) * (i / 32), a[1] + (b[1] - a[1]) * bent(i / 32, k[`${stage}Bend`])]);
  }
  points.push([1, 0]);
  return points.map(([x, y], i) => `${i ? 'L' : 'M'}${(100 * x).toFixed(2)} ${(100 - 100 * y).toFixed(2)}`).join('');
}

/** The card. v: its view (synth.js), pane(id), set(id, change) and at(p, name): as there. driven(name): whether a cord moves that setting, so the hand doesn't. show(e, name): have e show whether one does. */
export function drawEnvelope(v, { el, fill, pane, set, at, driven, show }) {
  const box = el('div', { class: 'card-chart env-chart' }),
    line = chartLine(box),
    under = line.cloneNode();
  under.setAttribute('class', 'env-under');
  line.before(under);
  chartAxes(box, {
    up: [[0], [0.5, '50%'], [1, '100%']],
    across: ['attack', 'decay', 'sustain'].map((s) => [ZONES[s][1]]),
  });
  // Each stage has a time scale of its own: short marks on the bottom line at 10 ms, 100 ms and 1 s.
  const marks = box.querySelector('.card-marks');
  marks.setAttribute(
    'd',
    marks.getAttribute('d') +
      ['attack', 'decay', 'release']
        .flatMap((s) => [0.01, 0.1, 1].map((t) => `M${(100 * acrossTo(s, knobFor(t))).toFixed(2)} 100V94`))
        .join(''),
  );
  const now = () => {
    const p = pane(v.id) || { app: 'env' };
    return { ...knobsOf(p), ...(p.id ? Object.fromEntries(Object.keys(ZONES).map((s) => [s, at(p, s)])) : {}) };
  };
  const change = (all) => {
    const p = pane(v.id),
      to = Object.fromEntries(Object.entries(all).filter(([name]) => !driven(name)));
    if (p && Object.keys(to).length) {
      set(v.id, { knobs: { ...p.knobs, ...to } });
      tick();
    }
  };
  const grips = Object.fromEntries(
    [
      ['attack', 'Attack'],
      ['decay', 'Decay and sustain'],
      ['release', 'Release'],
      ['attackBend', 'Bend of the attack'],
      ['decayBend', 'Bend of the decay'],
      ['releaseBend', 'Bend of the release'],
    ].map(([which, name]) => {
      const bend = which.endsWith('Bend');
      return [
        which,
        el('span', {
          class: `env-grip${bend ? ' bend' : ''}`,
          role: 'slider',
          tabindex: '0',
          'aria-label': name,
          'aria-valuemin': '0',
          'aria-valuemax': '100',
          onkeydown: (e) => {
            const by = { ArrowRight: [1, 0], ArrowLeft: [-1, 0], ArrowUp: [0, 1], ArrowDown: [0, -1] }[e.key];
            if (!by || e.metaKey || e.ctrlKey || e.altKey) return;
            e.preventDefault();
            e.stopPropagation();
            const k = now(),
              step = e.shiftKey ? 0.1 : 0.02;
            if (bend) {
              const [a, b] = slopes(k)[which.slice(0, -4)];
              change({ [which]: clamp(k[which] + (by[0] + by[1]) * step * Math.sign(b[1] - a[1] || 1)) });
            } else if (which === 'decay' && by[1]) change({ sustain: clamp(k.sustain + by[1] * step) });
            else change({ [which]: clamp(k[which] + (by[0] + by[1]) * step) });
          },
        }),
      ];
    }),
  );
  const figures = Object.fromEntries(Object.keys(ZONES).map((s) => [s, document.createTextNode('')])); // changed in place, so a figure doesn't fade while it's dragged
  const preset = el('select', { 'aria-label': 'Preset', onchange: () => change({ ...ENVELOPES[preset.value] }) }, [
    ...Object.keys(ENVELOPES).map((n) => el('option', { value: n }, n)),
    el('option', { value: '', disabled: '' }, 'Your own'),
  ]);
  box.append(...Object.values(grips));
  fill(
    v.root,
    el(
      'div',
      { class: 'card-look env-look' },
      box,
      el(
        'div',
        { class: 'env-says', 'aria-hidden': 'true' },
        Object.entries(NAMES).map(([s, name]) =>
          el('span', { 'data-control': `at-${s}` }, name, el('b', {}, figures[s])),
        ),
      ),
    ),
    el('div', { class: 'card-bar' }, preset),
  );

  // A finger covers what it presses, so the nearest handle is taken from a distance, and goes on from where it was: it never jumps.
  const placeOf = (e) => {
    const r = box.getBoundingClientRect();
    return { r, x: (e.clientX - r.left) / r.width, y: 1 - (e.clientY - r.top) / r.height };
  };
  function nearest(e) {
    const { r, x, y } = placeOf(e),
      k = now(),
      reach = e.pointerType === 'mouse' ? 18 : 30;
    let best = null,
      far = reach;
    for (const [which, [hx, hy]] of Object.entries(handles(k))) {
      const d = Math.hypot((x - hx) * r.width, (y - hy) * r.height) + (which.endsWith('Bend') ? 3 : 0); // where both are as near, the square
      if (d <= far) {
        far = d;
        best = { which, by: [hx - x, hy - y] };
      }
    }
    if (!best && x > acrossTo('decay', k.decay) && x < ZONES.sustain[1] && Math.abs(y - k.sustain) * r.height <= reach)
      best = { which: 'sustain', by: [0, k.sustain - y] };
    return best;
  }
  let drag = null;
  const mark = (which) => {
    for (const [w, grip] of Object.entries(grips))
      grip.classList.toggle('near', w === which || (which === 'sustain' && w === 'decay'));
    box.classList.toggle('grab', !!which);
  };
  box.addEventListener('pointerdown', (e) => {
    if (drag || e.button) return;
    const got = nearest(e);
    if (!got) return;
    drag = { ...got, pointer: e.pointerId };
    e.preventDefault();
    e.stopPropagation();
    box.setPointerCapture(e.pointerId);
    mark(got.which);
    grips[got.which === 'sustain' ? 'decay' : got.which].focus({ preventScroll: true, focusVisible: false });
  });
  box.addEventListener('pointermove', (e) => {
    if (!drag) return mark(e.pointerType === 'mouse' ? nearest(e)?.which : null);
    if (e.pointerId !== drag.pointer) return;
    const { x, y } = placeOf(e);
    change(dragged(now(), drag.which, [x + drag.by[0], y + drag.by[1]]));
  });
  for (const end of ['pointerup', 'pointercancel', 'lostpointercapture'])
    box.addEventListener(end, (e) => {
      if (drag?.pointer === e.pointerId) {
        drag = null;
        mark(null);
      }
    });
  box.addEventListener('pointerleave', () => {
    if (!drag) mark(null);
  });

  let drawn = '';
  function tick() {
    const p = pane(v.id);
    if (!p) return;
    for (const [s, text] of Object.entries(figures)) show(text.parentNode.parentNode, s);
    const k = now(),
      key = JSON.stringify(k);
    if (key === drawn) return;
    drawn = key;
    const d = envelopePath(k),
      spots = handles(k);
    line.setAttribute('d', d);
    under.setAttribute('d', `${d}Z`);
    for (const [which, grip] of Object.entries(grips)) {
      grip.hidden = !spots[which];
      if (!spots[which]) continue;
      grip.style.left = `${100 * spots[which][0]}%`;
      grip.style.top = `${100 - 100 * spots[which][1]}%`;
      grip.setAttribute('aria-valuenow', String(Math.round(100 * k[which])));
      grip.setAttribute(
        'aria-valuetext',
        which === 'decay'
          ? `${says(p, 'decay', k.decay)}, sustain ${says(p, 'sustain', k.sustain)}`
          : says(p, which, k[which]),
      );
    }
    for (const [s, text] of Object.entries(figures)) text.data = says(p, s, k[s]);
    preset.value = envelopeName(k);
  }
  v.ticks.push(tick);
}
