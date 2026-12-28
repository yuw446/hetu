// Whether a card's kept test passed: what a test may say it expects, and that held against what came out (kept-tests.js). Only rules, so that the server
// decides and never the page. A test is data: steps like those of artifact_test (tryout-steps.js), and what should come of them.
//
// What it expects is a list, each about one outlet after one step, or at the end when it names no step:
//   { out, is, within } the last it gave is this. Two numbers count as the same within a margin, also when the card gives them as text.
//   { out, has } a text with this in it.   { out, gave } it gave something, or nothing at all.   { shows } the card has these words on it.
// No error, and an answer after every step, is always expected.
import { hears, says } from '../../desk/cords/patch.js';
import { labelled, shown, wanted } from '../../desk/custom/kept-words.js';
import { MAX_TEXT, No, repliesOf, stepsOf } from './tryout-steps.js';

export const NOT_KEPT = 'It wasn’t kept. ';
export const NEAR = 0.01,
  EXPECTS = 40,
  NAME = 60;
const LONG = 1000; // characters of a text that a page tells (MAX_SAID in desk/custom/tryout-gave.js)
const isObject = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
const number = (v) =>
  typeof v === 'number' ? v : typeof v === 'string' && v.trim() !== '' && Number.isFinite(Number(v)) ? Number(v) : null;

/** One line, as a name on a list. */
export function nameOf(v) {
  const name =
    typeof v === 'string'
      ? v.replace(/[\s\u0000-\u001f\u007f-\u009f\u200b-\u200f\u202a-\u202e\u2060-\u2069]+/g, ' ').trim()
      : '';
  if (!name || name.length > NAME) throw new No(`A test’s name is up to ${NAME} characters.`);
  return name;
}
/** The words that should be on the card. */
const words = (v) => {
  if (typeof v !== 'string' || !v.trim() || v.length > 300) throw new No('shows is a text of up to 300 characters.');
  return { shows: v.replace(/\s+/g, ' ').trim() };
};
export function expectOf(list, ports, steps) {
  if (!Array.isArray(list) || list.length > EXPECTS) throw new No(`A test looks at ${EXPECTS} things at most.`);
  const outs = says(ports);
  return list.map((x) => {
    if (!isObject(x)) throw new No('What a test expects is a list of objects.');
    if (x.shows !== undefined) return words(x.shows);
    if (!outs.some((p) => p.name === x.out)) throw new No(`There’s no outlet “${String(x.out).slice(0, 40)}”.`);
    const at = x.step === undefined ? {} : { step: x.step };
    if (x.step !== undefined && !(Number.isInteger(x.step) && x.step >= 0 && x.step <= steps.length))
      throw new No('A step is counted from 1, and 0 is the start.');
    if (typeof x.gave === 'boolean') return { ...at, out: x.out, gave: x.gave };
    if (typeof x.has === 'string' && x.has && x.has.length <= LONG) return { ...at, out: x.out, has: x.has };
    if (x.is === null || typeof x.is === 'number' || (typeof x.is === 'string' && x.is.length <= LONG)) {
      const within = number(x.is) === null ? null : (x.within ?? NEAR);
      if (within !== null && !(within >= 0 && within <= 1e9)) throw new No('within is how far off a number may be.');
      return { ...at, out: x.out, is: x.is, ...(within === null ? {} : { within }) };
    }
    throw new No(`Say what “${x.out}” should give.`);
  });
}
/** A whole test that somebody sent, checked: { steps, expect, saved?, replies? }. */
export function docOf(t, ports) {
  const steps = stepsOf(t.steps, hears(ports)).filter((s) => !s.look);
  repliesOf(t.replies);
  const doc = {
    steps,
    expect: expectOf(t.expect ?? [], ports, steps),
    ...(t.saved === undefined || t.saved === null ? {} : { saved: t.saved }),
    ...(t.replies?.length ? { replies: t.replies } : {}),
  };
  if (JSON.stringify(doc).length > MAX_TEXT) throw new No(`A test that’s kept holds ${MAX_TEXT} characters at most.`);
  return doc;
}

/** What went wrong in it whatever it expects, or ''. */
export function brokeIn(r) {
  if (r.stopped) return r.stopped;
  const step = r.steps.find((s) => s.problems?.length);
  if (step) return String(step.problems[0]);
  if (r.missed) return r.steps.find((s) => s.note)?.note || 'A step couldn’t be done.';
  return '';
}
/** What an outlet gave: after one step, or the last in the whole test. */
function gaveAt(r, { step, out }) {
  const of = (s) => (isObject(s?.gave) && Object.hasOwn(s.gave, out) ? s.gave[out] : null);
  return step === undefined ? (r.steps.map(of).findLast(Boolean) ?? null) : of(r.steps[step]);
}
const valueOf = (g) => (g && 'last' in g ? g.last : undefined);
function same(is, got, within = NEAR) {
  if (got === undefined) return false;
  const [a, b] = [number(is), number(got)];
  if (a !== null && b !== null) return Math.abs(a - b) <= within + 1e-9;
  return String(is) === String(got) && (is === null) === (got === null);
}
function holds(x, r) {
  if (x.shows !== undefined)
    return String(r.text ?? '')
      .replace(/\s+/g, ' ')
      .includes(x.shows);
  const g = gaveAt(r, x);
  if (x.gave !== undefined) return !!g === x.gave;
  if (x.has !== undefined) return String(valueOf(g) ?? '').includes(x.has);
  return same(x.is, valueOf(g), x.within);
}
const told = (g) => (!g ? 'nothing' : valueOf(g) === undefined ? 'something' : shown(g.last, 120));
/** How a test went: null when it passed, or what to say of the first thing that's off, { out, want, got }, { shows, want } or { error }. ports: the card's, for the names of its sockets. */
export function judge(test, r, ports) {
  const outs = says(ports),
    lost = [
      ...test.steps.filter((s) => 'in' in s && !hears(ports).some((p) => p.name === s.in)).map((s) => s.in),
      ...test.expect.filter((x) => x.out !== undefined && !outs.some((p) => p.name === x.out)).map((x) => x.out),
    ];
  if (lost.length) return { error: `The socket “${lost[0]}” is gone.` };
  const broke = r ? brokeIn(r) : 'It didn’t run.';
  if (broke) return { error: broke.slice(0, 300) };
  const off = test.expect.find((x) => !holds(x, r));
  if (!off) return null;
  if (off.shows !== undefined) return { shows: true, want: wanted(off) };
  return { ...(outs.length > 1 ? { out: labelled(outs, off.out) } : {}), want: wanted(off), got: told(gaveAt(r, off)) };
}

/** What to expect from now on, from the same test run twice, with another clock and other dice the second time (kept-pin.js). each: after every step, or only what's there at the end. */
export function record(ports, a, b, { each = true } = {}) {
  const found = [],
    outs = says(ports);
  const add = (at, x, y) => {
    if (!x && !y) return;
    if (!x || !y) return; // now and then only: nothing to go by
    const [v, w] = [valueOf(x), valueOf(y)],
      whole = typeof v !== 'string' || v.length < LONG;
    if (v === undefined || !same(v, w, 1e-9)) found.push({ ...at, gave: true });
    else if (whole) found.push({ ...at, is: v, ...(number(v) === null ? {} : { within: NEAR }) });
    else found.push({ ...at, has: v.slice(0, LONG / 2) });
  };
  if (each)
    for (let step = 0; step < Math.min(a.steps.length, b.steps.length); step++)
      for (const p of outs)
        add({ step, out: p.name }, gaveAt(a, { step, out: p.name }), gaveAt(b, { step, out: p.name }));
  else for (const p of outs) add({ out: p.name }, gaveAt(a, { out: p.name }), gaveAt(b, { out: p.name }));
  for (const p of outs)
    if (!gaveAt(a, { out: p.name }) && !gaveAt(b, { out: p.name })) found.push({ out: p.name, gave: false });
  return found.slice(0, EXPECTS);
}
