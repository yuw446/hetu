// Placeholders in a Semantic card's prompt: {{topic}}, or {{topic: cats}} with what to use when nothing comes in. The prompt
// stays plain text, so it can be copied, kept in a version and written by an agent. Each name gets an inlet of its own.
// A card's pane keeps which inlet is whose, as blanks: [{ port, name }], so a cord stays where it is when a name changes.

export const MAX_BLANKS = 6,
  MAX_BLANK_NAME = 30;
export const BLANK_PORT = /^b[1-6]$/;
const BLANK = () => /\{\{[ \t]*([^{}\n:]{1,30}?)[ \t]*(?::([^{}\n]{0,200}))?\}\}/g;
export const goodName = (name) => typeof name === 'string' && name === name.trim() && /^[^{}\n:]{1,30}$/.test(name);

/** Every placeholder in a prompt, in order: { from, to, name, otherwise }. otherwise is undefined when none is written.
 *  Past MAX_BLANKS different names, the rest are only text. */
export function blanksIn(text) {
  const found = [],
    names = new Set();
  for (const m of String(text).matchAll(BLANK())) {
    const name = m[1].trim();
    if (!name || (!names.has(name) && names.size >= MAX_BLANKS)) continue;
    names.add(name);
    found.push({ from: m.index, to: m.index + m[0].length, name, otherwise: m[2]?.trim() });
  }
  return found;
}
/** The prompt with each placeholder replaced by what value(name) gives. What's put in is never read for placeholders itself. */
export function filledIn(text, value) {
  let out = '',
    at = 0;
  for (const b of blanksIn(text)) {
    out += text.slice(at, b.from) + value(b.name);
    at = b.to;
  }
  return out + text.slice(at);
}
/** Which inlet each name has now. was: which had which before: a name that's still there keeps its inlet, and when as many
 *  went as came, they were renamed, and keep theirs too. */
export function blanksFor(text, was = []) {
  const names = [...new Set(blanksIn(text).map((b) => b.name))],
    kept = was.filter((b) => names.includes(b.name));
  const came = names.filter((n) => !was.some((b) => b.name === n)),
    went = was.filter((b) => !kept.includes(b));
  const next = [...kept];
  if (came.length === went.length) came.forEach((name, i) => next.push({ port: went[i].port, name }));
  else
    for (const name of came) {
      let n = 1;
      while (next.some((b) => b.port === `b${n}`)) n++;
      next.push({ port: `b${n}`, name });
    }
  return next.sort((a, b) => (a.port < b.port ? -1 : 1));
}
/** A stored or sent list, made safe. */
export function safeBlanks(list) {
  const out = [];
  for (const b of Array.isArray(list) ? list : [])
    if (BLANK_PORT.test(b?.port ?? '') && goodName(b.name) && !out.some((x) => x.port === b.port || x.name === b.name))
      out.push({ port: String(b.port), name: b.name });
  return out.sort((a, b) => (a.port < b.port ? -1 : 1));
}
/** A card's title: the start of its ask. */
export const titled = (ask) => {
  const line = filledIn(ask, (name) => name)
    .trim()
    .split('\n')[0];
  return line.length > 48 ? `${line.slice(0, 47).trimEnd()}…` : line;
};
/** What a card is set to when its prompt is put back as it was: its title, and the inlets of that prompt's placeholders. */
export const backAs = (pane, title, blanks) => ({
  title: title || undefined,
  ...(['ai', 'paint'].includes(pane?.app) ? { blanks: blanks.length ? blanks : undefined } : {}),
});
