// What a card's kept test says, in words: for the Tests window and the card (kept-tests.js), and for the agent that hears how it went (src/custom/kept-tests.js).

const few = (v, most = 40) => {
  const t = (typeof v === 'string' ? v : (JSON.stringify(v) ?? '')).replace(/\s+/g, ' ').trim();
  return t.length > most ? `${t.slice(0, most - 1)}…` : t;
};
const isNumber = (v) =>
  typeof v === 'number' || (typeof v === 'string' && v.trim() !== '' && Number.isFinite(Number(v)));
/** A value as it's shown: a number as it is, words in quotes. */
export const shown = (v, most) =>
  v === null || v === '' ? 'nothing' : isNumber(v) ? few(v, most) : `“${few(v, most)}”`;
/** What a socket is called on the card. */
export const labelled = (ports, name) => ports.find((p) => p.name === name)?.label || name;

/** One step: "72 in", "press Go". A card's only inlet isn't named. */
function step(s, ins) {
  if ('in' in s) {
    const name = labelled(ins, s.in),
      plain = ins.length === 1;
    if (s.value === undefined) return plain ? 'set off' : `${name} set off`;
    return plain ? `${shown(s.value)} in` : `${name} ${shown(s.value)}`;
  }
  if ('press' in s) return `press ${few(s.press)}`;
  if ('drag' in s) return `drag ${few(s.drag)}`;
  if ('fill' in s) return `${few(s.fill)}: ${shown(s.value)}`;
  if ('key' in s) return `key ${s.key === ' ' ? 'Space' : few(s.key)}`;
  return `wait ${Math.round(s.wait / 100) / 10} s`;
}
/** What one outlet should give. */
export function wanted(x) {
  if (x.shows !== undefined) return `“${few(x.shows)}” on the card`;
  if (x.has !== undefined) return `something with “${few(x.has)}”`;
  if (x.gave !== undefined) return x.gave ? 'something' : 'nothing';
  return shown(x.is);
}
function out(x, outs) {
  if (x.shows !== undefined) return `shows “${few(x.shows)}”`;
  return outs.length === 1 ? `${wanted(x)} out` : `${labelled(outs, x.out)} ${wanted(x)}`;
}
/** A whole test in one line: "72 in, 22.2 out". */
export function inWords({ steps, expect }, ports) {
  const did = steps.slice(0, 4).map((s) => step(s, ports.in)),
    // An outlet that's asked about after several steps is told by the last of them.
    last = [...new Map(expect.map((x) => [x.out ?? '', x])).values()].slice(0, 3).map((x) => out(x, ports.out));
  const all = [...did, ...(steps.length > 4 ? [`${steps.length - 4} more steps`] : []), ...last].join(', ');
  return all ? all[0].toUpperCase() + all.slice(1) : 'It starts without an error';
}
/** What went wrong: "“A warm day” should give 22.2. It gave 162." fail: { name, out?, want, got } or { name, error }. */
export const wentWrong = (f) =>
  f.error
    ? `“${f.name}” had an error: ${f.error}`
    : f.shows
      ? `“${f.name}” should show ${f.want}. It doesn’t.`
      : `“${f.name}” should give ${f.want}${f.out ? ` at ${f.out}` : ''}. It gave ${f.got}.`;
