// What changed between two texts, line by line, and how to put someone else's changes into a text that has changed too.
// The code editor (editor.js) shows an agent's change to a card's code with it.
const FAR = 1500; // past this many changed lines, the whole stretch counts as one change

/** The changes from one list of lines to another: [{ from, to, lines }], where from…to of a gives way to lines. */
export function changes(a, b) {
  let s = 0,
    ae = a.length,
    be = b.length;
  while (s < ae && s < be && a[s] === b[s]) s++;
  while (ae > s && be > s && a[ae - 1] === b[be - 1]) {
    ae--;
    be--;
  }
  if (s === ae && s === be) return [];
  const whole = [{ from: s, to: ae, lines: b.slice(s, be) }],
    n = ae - s,
    m = be - s;
  if (!n || !m) return whole;
  // Myers' shortest path from the one to the other: v[k] is how far along a the best path on diagonal k has come.
  const most = Math.min(n + m, FAR),
    trail = [],
    off = most + 1,
    v = new Int32Array(2 * most + 3);
  let d = 0;
  search: for (; d <= most; d++) {
    trail.push(v.slice(off - d - 1, off + d + 2));
    for (let k = -d; k <= d; k += 2) {
      let x = k === -d || (k !== d && v[off + k - 1] < v[off + k + 1]) ? v[off + k + 1] : v[off + k - 1] + 1;
      while (x < n && x - k < m && a[s + x] === b[s + x - k]) x++;
      v[off + k] = x;
      if (x >= n && x - k >= m) break search;
    }
  }
  if (d > most) return whole;
  // Back along the path, noting each line taken out or put in.
  const out = [];
  const note = (from, to, line) => {
    const last = out[0],
      at = s + from;
    if (last && last.from === s + to) {
      last.from = at;
      if (line !== undefined) last.lines.unshift(line);
    } else out.unshift({ from: at, to: s + to, lines: line === undefined ? [] : [line] });
  };
  for (let x = n, y = m; d > 0; d--) {
    const was = trail[d],
      get = (k) => was[k + d + 1],
      k = x - y;
    const up = k === -d || (k !== d && get(k - 1) < get(k + 1)),
      px = get(up ? k + 1 : k - 1),
      py = px - (up ? k + 1 : k - 1);
    if (up) note(px, px, b[s + py]);
    else note(px, px + 1);
    x = px;
    y = py;
  }
  return out;
}

const put = (lines, from, to, list) => {
  // from…to of lines, with the changes in it made
  const out = [];
  let at = from;
  for (const c of list) {
    out.push(...lines.slice(at, c.from), ...c.lines);
    at = c.to;
  }
  return [...out, ...lines.slice(at, to)];
};
/**
 * Someone's changes to base, as changes to mine: [{ from, gone, come, clash }]. from counts lines of mine; gone are the lines
 * of mine that give way to come. clash: mine changed there too, so taking it undoes that. What mine already has is left out.
 */
export function offers(base, mine, theirs) {
  const b = base.split('\n'),
    m = mine.split('\n'),
    ours = changes(b, m),
    news = changes(b, theirs.split('\n'));
  const touch = (x, y) => x.from <= y.to && y.from <= x.to,
    spots = [];
  for (const c of news) {
    let spot = { from: c.from, to: c.to };
    for (let grew = true; grew;) {
      grew = false;
      for (const o of ours)
        if (touch(o, spot) && (o.from < spot.from || o.to > spot.to)) {
          spot = { from: Math.min(o.from, spot.from), to: Math.max(o.to, spot.to) };
          grew = true;
        }
    }
    const last = spots.at(-1);
    if (last && spot.from < last.to) last.to = Math.max(last.to, spot.to);
    else spots.push(spot);
  }
  const within = (list, s) => list.filter((c) => c.from >= s.from && c.to <= s.to);
  return spots
    .map((s) => {
      const own = within(ours, s),
        before = ours.filter((c) => c.from < s.from && !own.includes(c));
      const gone = put(b, s.from, s.to, own),
        come = put(b, s.from, s.to, within(news, s));
      return {
        from: s.from + before.reduce((sum, c) => sum + c.lines.length - (c.to - c.from), 0),
        gone,
        come,
        clash: own.length > 0,
      };
    })
    .filter((x) => x.gone.join('\n') !== x.come.join('\n') || x.gone.length !== x.come.length);
}
/** mine with the chosen offers taken. */
export function take(mine, chosen) {
  const lines = mine.split('\n');
  for (const c of [...chosen].sort((a, b) => b.from - a.from)) lines.splice(c.from, c.gone.length, ...c.come);
  return lines.join('\n');
}
