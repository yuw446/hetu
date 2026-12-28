// Which way a note that collects texts grows: under what's there, or, when its meta says newest, above it. The text itself is
// put in that order, so the card, the editor, Claude and every card it's plugged into see the same one.
const HEAD = /^ {0,3}(#{1,6})\s/,
  FENCE = /^ {0,3}(`{3,}|~{3,})/;
/** A text without the empty lines round it. (No pattern for either end: over a long run of spaces it would start again at each one, and hold up every note.) */
export const plain = (s) => {
  const t = String(s ?? '')
    .replace(/\r\n?/g, '\n')
    .trimEnd();
  return t.slice(t.lastIndexOf('\n', t.search(/[^ \t\n]/)) + 1);
};
const join = (parts) => parts.filter(Boolean).join('\n\n');
export const hasPart = (body, text) => `\n\n${plain(body)}\n\n`.includes(`\n\n${plain(text)}\n\n`);

/** A text's blocks: what an empty line parts. A fence stays whole, and so does what's set in under the block before it. */
function blocksOf(text) {
  const out = [];
  let now = [],
    fence = '';
  const end = () => {
    if (now.length) out.push(now.join('\n'));
    now = [];
  };
  for (const line of plain(text).split('\n')) {
    const f = line.match(FENCE)?.[1];
    if (fence) {
      now.push(line);
      if (f?.startsWith(fence) && !line.trim().slice(f.length)) fence = '';
      continue;
    }
    if (!line.trim()) {
      end();
      continue;
    }
    if (!now.length && out.length && /^(?: {2,}|\t)/.test(line)) now = [out.pop(), ''];
    now.push(line);
    if (f) fence = f;
  }
  end();
  return out;
}

/** The texts that were each put into the note in one go. bodies: its versions, oldest first. */
function savedIn(bodies) {
  const found = new Set();
  for (let i = 1; i < bodies.length; i++) {
    const [a, b] = [bodies[i - 1], bodies[i]].map((x) => (plain(x) ? plain(x).split('\n\n') : []));
    let p = 0,
      s = 0;
    while (p < a.length && a[p] === b[p]) p++;
    while (s < a.length - p && a.at(-1 - s) === b.at(-1 - s)) s++;
    if (p + s === a.length && b.length > a.length) found.add(plain(b.slice(p, b.length - s).join('\n\n')));
  }
  // One that holds others is the note coming back after it was emptied, not one text.
  return [...found].filter((x) => x && ![...found].some((y) => y && y !== x && hasPart(x, y)));
}

/** A note in parts: { crown, parts }. crown is the heading that's over all of it, which stays on top. */
function partsOf(body, bodies) {
  const whole = `\n\n${plain(body)}\n\n`,
    spots = [];
  for (const text of savedIn(bodies)) {
    const at = whole.indexOf(`\n\n${text}\n\n`) + 2;
    if (at > 1 && !spots.some((s) => at < s.to && s.at < at + text.length))
      spots.push({ at, to: at + text.length, text });
  }
  spots.sort((a, b) => a.at - b.at);
  // What lies between them was written by hand: block by block, a heading with all that's under it.
  const list = [];
  let at = 0;
  for (const s of [...spots, { at: whole.length, to: whole.length }]) {
    for (const text of blocksOf(whole.slice(at, s.at))) list.push({ text, own: true });
    if (s.text) list.push(s);
    at = s.to;
  }
  const level = (x) => (x?.own && x.text.match(HEAD)?.[1].length) || 0,
    top = level(list[0]);
  const crown = top && !list.slice(1).some((x) => level(x) && level(x) <= top) ? list.shift().text : '';
  const parts = [];
  let under = false;
  for (const x of list) {
    if (level(x)) under = true;
    else if (!x.own) under = false;
    else if (under) {
      parts.push(`${parts.pop()}\n\n${x.text}`);
      continue;
    }
    parts.push(x.text);
  }
  return { crown, parts: parts.length === 1 ? blocksOf(parts[0]) : parts };
}

/** The note the other way round. */
export function turned(body, bodies) {
  const { crown, parts } = partsOf(body, bodies);
  return join([crown, ...parts.reverse()]);
}
/** The note with one more text, on the side where new ones go. */
export function withPart(body, bodies, text, newest) {
  if (!newest) return join([plain(body), plain(text)]);
  const { crown } = partsOf(body, bodies);
  return join([crown, plain(text), plain(plain(body).slice(crown.length))]);
}
