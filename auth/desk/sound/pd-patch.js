// Reading a Pure Data patch: which sockets and sliders its card gets, and the small patch around it that joins them to Pd.
// No page and no sound in here, only text, so tests can run it. pd.js draws the card and pd-worklet.js runs the patch.
//
// A patch is Pd's own file format: records that end with a semicolon. "#N canvas" opens a window, "#X restore" closes
// the one inside another, and every "#X obj" and the like is one object of the window it's in, numbered from 0.

import { MAX_SOCKETS } from '../cords/patch.js';

export const MAX_PATCH = 200_000; // characters, all files of a patch together
export const MAX_FILES = 20;
export { MAX_SOCKETS };
const FILE = /^[^/\\\0]{1,80}\.pd$/;
const NUMBERED = new Set(['obj', 'msg', 'text', 'floatatom', 'symbolatom', 'listbox', 'restore', 'scalar', 'array']);
const MIDI = new Set(['notein', 'ctlin', 'bendin', 'touchin', 'polytouchin', 'midiin']);
const BANGS = new Set(['bang', 'b', 'bng', 'loadbang', 'metro', 'delay', 'del', 'select', 'sel']);

/** A patch's records, each as its words. A backslash keeps a space, a comma or a semicolon in its word. */
export function records(text) {
  return String(text)
    .replace(/\r\n?/g, '\n')
    .split(/(?<!\\);[ \t]*(?:\n|$)/)
    .map((r) => {
      const words = r
          .trim()
          .split(/(?<!\\)\s+/)
          .filter(Boolean),
        end = words.findIndex((w) => /(?<!\\),$/.test(w)); // ", f 12" says only how wide its box is
      return end < 0 || words[1] === 'msg' || words[1] === 'text'
        ? words
        : [...words.slice(0, end), words[end].slice(0, -1)];
    })
    .filter((w) => w.length);
}
const said = (w) =>
  w === undefined || w === 'empty' || w === '-' ? '' : w.replace(/\\(.)/g, '$1').replace(/_/g, ' ').trim();
const n = (w, d = 0) => (Number.isFinite(Number(w)) ? Number(w) : d);

/** A slider, switch, button or number box on the patch's own window, or null. words: what it is and what follows. */
function controlOf([kind, ...a]) {
  const range = (lo, hi) => ({ min: Math.min(lo, hi), max: Math.max(lo, hi) });
  if (kind === 'hsl' || kind === 'vsl') {
    const [w, h, lo, hi, log, keeps, , , label] = a,
      long = Math.max(1, n(kind === 'hsl' ? w : h, 128) - 1),
      at = n(keeps) ? Math.max(0, Math.min(1, n(a[16]) / 100 / long)) : 0,
      from = n(lo),
      to = n(hi, 127);
    const curved = n(log) === 1 && from * to > 0;
    return {
      kind: 'slider',
      ...range(from, to),
      curved,
      value: curved ? from * (to / from) ** at : from + (to - from) * at,
      label: said(label),
    };
  }
  if (kind === 'nbx') {
    const [, , lo, hi, , keeps, , , label] = a,
      r = range(n(lo, -1e37), n(hi, 1e37));
    return {
      kind: 'number',
      ...r,
      value: Math.max(r.min, Math.min(r.max, n(keeps) ? n(a[16]) : 0)),
      label: said(label),
    };
  }
  if (kind === 'tgl') {
    const on = n(a[13], 1) || 1;
    return { kind: 'switch', min: 0, max: on, value: n(a[1]) ? n(a[12]) : 0, label: said(a[4]) };
  }
  if (kind === 'bng') return { kind: 'button', min: 0, max: 1, value: 0, label: said(a[6]) };
  if (kind === 'hradio' || kind === 'vradio')
    return {
      kind: 'choice',
      min: 0,
      max: Math.max(1, n(a[3], 8)) - 1,
      value: n(a[2]) ? n(a[14]) : 0,
      label: said(a[6]),
    };
  return null;
}
function boxOf([, lo, hi, , label]) {
  const free = !n(lo) && !n(hi);
  return { kind: 'number', min: free ? -1e37 : n(lo), max: free ? 1e37 : n(hi), value: 0, label: said(label) };
}

/** Check a patch's files. Answers { files, main } made safe, or { problem }. main: the one that no other file uses. */
export function patchFiles(files, main = '') {
  const all = Object.entries(files && typeof files === 'object' ? files : {});
  if (!all.length) return { problem: 'Choose a Pure Data patch: a file that ends in .pd.' };
  if (all.length > MAX_FILES) return { problem: `${MAX_FILES} files is the most for one patch.` };
  if (all.some(([name, text]) => !FILE.test(name) || name === HOST || typeof text !== 'string'))
    return { problem: 'Only .pd files can be opened here.' };
  if (all.reduce((sum, [, text]) => sum + text.length, 0) > MAX_PATCH)
    return { problem: 'That patch is too big for a card.' };
  const wrong = all.find(([, text]) => !/^\s*#N\s+canvas\b/.test(text));
  if (wrong) return { problem: `“${wrong[0]}” isn’t a Pure Data patch.` };
  const uses = (name) => {
    const as = name.slice(0, -3);
    return all.some(
      ([other, text]) =>
        other !== name &&
        records(text).some((r) => r[1] === 'obj' && (r[4] === as || (r[4] === 'clone' && r.includes(as)))),
    );
  };
  return {
    files: Object.fromEntries(all),
    main: Object.hasOwn(files, main) ? main : (all.find(([name]) => !uses(name)) || all[0])[0],
  };
}

const HOST = 'hetu-host.pd';
/**
 * Read a patch: { files, main } as patchFiles answers. Answers what its card needs:
 * ports { in, out }: Hetu's sockets. An [inlet] or [outlet] of its own window is one, and so are its sliders, for as many
 * as fit; a patch that uses MIDI, [adc~] or [dac~] has one for that. controls: its sliders and so on, to draw.
 * load: { files, main, listen }: what Pd opens, the patch with a small one around it, and the names it calls back by.
 * Going in, a socket or control is the name "hetu-<name>".
 */
export function readPatch({ files, main }) {
  const root = records(files[main]),
    objects = [],
    cords = [];
  let depth = 0;
  for (const r of root) {
    if (r[0] === '#N' && r[1] === 'canvas') {
      depth++;
      continue;
    }
    if (r[0] !== '#X') continue;
    if (r[1] === 'restore') depth--;
    if (depth !== 1) continue;
    if (r[1] === 'connect') cords.push(r.slice(2).map(Number));
    else if (NUMBERED.has(r[1]))
      objects.push({ at: objects.length, what: r[1], x: n(r[2]), y: n(r[3]), words: r.slice(4) });
  }
  const everywhere = new Set(
    Object.values(files).flatMap((text) =>
      records(text)
        .filter((r) => r[1] === 'obj')
        .map((r) => r[4]),
    ),
  );
  const byX = (a, b) => a.x - b.x || a.at - b.at,
    named = (...names) => objects.filter((o) => o.what === 'obj' && names.includes(o.words[0])).sort(byX);
  const next = (o) => cords.filter((c) => c[0] === o.at).map((c) => objects[c[2]]),
    before = (o) => cords.filter((c) => c[2] === o.at).map((c) => objects[c[0]]);
  const bangs = (list) =>
    list.length > 0 &&
    list.every(
      (o) =>
        o &&
        ((o.what === 'obj' &&
          (BANGS.has(o.words[0]) || (['t', 'trigger'].includes(o.words[0]) && ['b', 'bang'].includes(o.words[1])))) ||
          (o.what === 'msg' && o.words.join('') === 'bang')),
    );
  const inlets = named('inlet', 'inlet~'),
    outlets = named('outlet', 'outlet~');

  const ports = { in: [], out: [] },
    host = [`#X obj 20 200 ${main.slice(0, -3).replace(/([ ,;$\\])/g, '\\$1')}`],
    wires = [],
    listen = [];
  const add = (words) =>
    host.push(
      `#X obj ${20 + 40 * (host.length % 20)} ${words.startsWith('r') || words.startsWith('adc') ? 40 : 360} ${words}`,
    ) - 1;
  const quiet = []; // what there was no room for
  const socket = (side, port) => {
    if (ports[side].length < MAX_SOCKETS) {
      ports[side].push(port);
      return true;
    }
    quiet.push(port.label);
    return false;
  };
  const label = (o, i, word, many) =>
    o.words[1] && !/^\\?\$/.test(o.words[1]) && !/^(hip|fwd|blocksize|lop)$/.test(o.words[1])
      ? said(o.words[1])
      : many > 1
        ? `${word} ${i + 1}`
        : word;

  // Sound and MIDI first, so there's always room for them.
  const soundIn = inlets.filter((o) => o.words[0] === 'inlet~'),
    soundOut = outlets.filter((o) => o.words[0] === 'outlet~');
  if (soundIn.length || everywhere.has('adc~'))
    ports.in.push({ name: 'sound', type: 'sound', label: 'Sound in', single: true });
  if ([...everywhere].some((x) => MIDI.has(x)))
    ports.in.push({ name: 'midi', type: 'midi', label: 'MIDI in: from a MIDI card' });
  const sounds = soundOut.length > 0 || everywhere.has('dac~') || everywhere.has('output~');
  if (sounds) ports.out.push({ name: 'sound', type: 'sound', label: 'Sound out' });
  if (soundIn.length) {
    const adc = add('adc~ 1 2');
    soundIn.forEach((o, i) => wires.push([adc, i % 2, 0, inlets.indexOf(o)]));
  }
  if (soundOut.length) {
    const dac = add('dac~ 1 2');
    soundOut.forEach((o, i) => {
      for (const ch of soundOut.length === 1 ? [0, 1] : [i % 2]) wires.push([0, outlets.indexOf(o), dac, ch]);
    });
  }

  const plain = inlets.filter((o) => o.words[0] === 'inlet'),
    given = outlets.filter((o) => o.words[0] === 'outlet');
  plain.forEach((o, i) => {
    const trigger = bangs(next(o)),
      name = `in${i + 1}`;
    if (
      socket('in', {
        name,
        type: trigger ? 'trigger' : 'number',
        label: label(o, i, 'In', plain.length).slice(0, 40),
        ...(trigger ? {} : { single: true }),
      })
    )
      wires.push([add(`r hetu-${name}`), 0, 0, inlets.indexOf(o)]);
  });
  given.forEach((o, i) => {
    const name = `out${i + 1}`;
    if (
      socket('out', {
        name,
        type: bangs(before(o)) ? 'trigger' : 'number',
        label: label(o, i, 'Out', given.length).slice(0, 40),
      })
    ) {
      wires.push([0, outlets.indexOf(o), add(`s hetu-${name}`), 0]);
      listen.push(name);
    }
  });

  // Its sliders and buttons, top to bottom. Each is joined to a pair of names beside it: one moves it, the other says where it is.
  const controls = objects
    .map((o) => ({ o, c: o.what === 'obj' ? controlOf(o.words) : o.what === 'floatatom' ? boxOf(o.words) : null }))
    .filter((x) => x.c)
    .sort((a, b) => a.o.y - b.o.y || a.o.x - b.o.x)
    .slice(0, 24)
    .map(({ o, c }, i) => ({
      ...c,
      name: `move${i + 1}`,
      at: o.at,
      unnamed: !c.label,
      label: (
        c.label || { slider: 'Slider', number: 'Number', switch: 'Switch', button: 'Bang', choice: 'Choice' }[c.kind]
      ).slice(0, 40),
    }));
  let count = objects.length;
  const more = [];
  for (const c of controls) {
    more.push(
      `#X obj 0 0 r hetu-${c.name};`,
      `#X obj 0 0 s hetu-${c.name}-is;`,
      `#X connect ${count} 0 ${c.at} 0;`,
      `#X connect ${c.at} 0 ${count + 1} 0;`,
    );
    count += 2;
    listen.push(`${c.name}-is`);
    // A number box with no ends has no way to say what 0 to 1 means, so it has no socket. Nor has one that only shows what comes to it.
    const shows = before(objects[c.at]).length > 0;
    if (c.max < 1e36 && !shows)
      socket('in', {
        name: c.name,
        type: c.kind === 'button' ? 'trigger' : 'number',
        label: c.label,
        ...(c.kind === 'button' ? {} : { single: true }),
      });
    c.shows = shows;
  }
  const text = files[main].replace(/\s*$/, '\n') + (more.length ? `${more.join('\n')}\n` : '');
  const around = `#N canvas 0 0 900 500 12;\n${host.join(';\n')};\n${wires.map((w) => `#X connect ${w.join(' ')};\n`).join('')}`;
  return {
    ports,
    sounds,
    quiet,
    controls: controls.map(({ at, ...c }) => c),
    load: { files: { ...files, [main]: text, [HOST]: around }, main: HOST, listen: listen.map((x) => `hetu-${x}`) },
  };
}

/** Where a control stands for a number from 0 to 1, and back. */
export function scaled(c, at) {
  const v = c.curved ? c.min * (c.max / c.min) ** at : c.min + (c.max - c.min) * at;
  return c.kind === 'choice' ? Math.round(v) : c.kind === 'switch' ? (at >= 0.5 ? c.max : 0) : v;
}
export const share = (c, v) => {
  const at = c.curved
    ? Math.log(Math.max(c.min, v) / c.min) / Math.log(c.max / c.min)
    : (v - c.min) / (c.max - c.min || 1);
  return Math.max(0, Math.min(1, at || 0));
};

/** What a patch asked for that isn't here, from what Pd printed as it opened: the objects' names. */
export function missing(lines) {
  const out = new Set(),
    plain = lines.map((l) => l.replace(/^(?:(?:verbose\(\d\)|error): ?)+/, '').trim());
  plain.forEach((l, i) => {
    const name = /couldn't create/.test(l) && (l.startsWith('...') ? plain[i - 1] : l)?.split(/\s/)[0];
    if (name) out.add(name.split('/').pop());
  });
  return [...out];
}
