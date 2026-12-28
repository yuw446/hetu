// The notes of a board that somebody works on together (visiting.js), as the desk's own note cards ask for them.
//   - Their words come line by line. A line that had something left out has a number, and goes back as that number: it can't be changed here (src/friends/lines.js).
//   - One writes at a time in each note. The pen is taken with the first save, and let go a while after the last.
//   - A save that isn't let through keeps the words in the box they were typed in, with the reason under it.
const REST = 8000, // ms after the last save until somebody else can write
  GAP = 900,
  CELLS = 4e6;
const wait = (ms) => new Promise((go) => setTimeout(go, ms));
const wordsOf = (parts) => parts.map((x) => x.text ?? x).join('\n');

/** The lines of a text as they go back: numbers for those that had something left out. Null when one of these was changed or is gone. */
export function linesBack(parts, body) {
  const is = body.split('\n'),
    was = parts.map((x) => x.text ?? x);
  if (!parts.some((x) => typeof x !== 'string')) return is;
  let a = 0,
    z = 0;
  while (a < is.length && a < was.length && is[a] === was[a]) a++;
  while (z < is.length - a && z < was.length - a && is[is.length - 1 - z] === was[was.length - 1 - z]) z++;
  const at = new Map(); // a line here → the part it was
  for (let i = 0; i < a; i++) at.set(i, i);
  for (let i = 1; i <= z; i++) at.set(is.length - i, was.length - i);
  const n = is.length - a - z,
    m = was.length - a - z;
  if (n && m && n * m <= CELLS) {
    // The most lines that stayed, one that can't be changed before any number of others.
    const worth = (j) => (typeof parts[a + j] === 'string' ? 1 : 1e5),
      best = new Float64Array((n + 1) * (m + 1)),
      cell = (i, j) => i * (m + 1) + j;
    for (let i = n - 1; i >= 0; i--)
      for (let j = m - 1; j >= 0; j--)
        best[cell(i, j)] = Math.max(
          best[cell(i + 1, j)],
          best[cell(i, j + 1)],
          is[a + i] === was[a + j] ? best[cell(i + 1, j + 1)] + worth(j) : 0,
        );
    for (let i = 0, j = 0; i < n && j < m;)
      if (is[a + i] === was[a + j] && best[cell(i, j)] === best[cell(i + 1, j + 1)] + worth(j))
        at.set(a + i++, a + j++);
      else if (best[cell(i + 1, j)] >= best[cell(i, j + 1)]) i++;
      else j++;
  }
  const lines = is.map((line, i) => parts[at.get(i)]?.cut ?? line);
  return lines.filter((x) => typeof x === 'number').length === parts.filter((x) => typeof x !== 'string').length
    ? lines
    : null;
}

/** notes: { card: { v, parts, may, pen } }. post(at, body). by: whose board it is. nameOf(card): what its card is called. say(text): what couldn't be done. fresh(id): a note is new, by the id it has on this desk. */
export function makeTheirNotes({ notes, post, by, fresh, nameOf = () => '', say = () => {} }) {
  const all = new Map(), // by the id here: { card, v, parts, may, pen, n (its version for the desk), text }
    host = by || 'The one who shares this';
  const idOf = (card) => [...all].find(([, x]) => x.card === card)?.[0] ?? `note${card.replace(/\W/g, '')}`;
  const show = (id, x) => {
    const title = x.title || nameOf(x.card) || 'Note';
    (x.called ||= new Set()).add(title);
    return shown(id, x, title);
  };
  const shown = (id, x, title) => ({
    ...{ id, title, body: x.text, tags: [], version: x.n, updated: x.at, binned: false },
  });
  function put(x, got) {
    const text = wordsOf(got.parts),
      isNew = text !== x.text;
    Object.assign(x, { v: got.v, parts: got.parts, may: got.may, long: got.long, pen: got.pen, text });
    if (isNew) Object.assign(x, { n: x.n + 1, at: new Date().toISOString() });
    return isNew;
  }
  const blank = (card) => ({
    card,
    v: 0,
    parts: [''],
    text: '',
    n: 1,
    at: new Date().toISOString(),
    mine: '',
    timer: 0,
  });
  function take(got) {
    for (const [card, note] of Object.entries(got)) {
      const id = idOf(card);
      if (!all.has(id)) all.set(id, blank(card));
      const x = all.get(id);
      // While a save is on its way its own answer says how the note is.
      if (x.saving || note.v < x.v) continue;
      if (put(x, note)) fresh(id);
    }
  }
  take(notes);

  function rest(x) {
    clearTimeout(x.timer);
    x.timer = setTimeout(() => done(x), REST);
  }
  function done(x) {
    clearTimeout(x.timer);
    if (!x.mine) return;
    post('write', { do: 'done', card: x.card, pen: x.mine });
    x.mine = '';
  }
  async function save(id, x, body) {
    if (!x.may) return { status: 403, error: `Only ${host} can write in this note.` };
    if (!x.mine) {
      const v = x.v,
        got = await post('write', { do: 'take', card: x.card });
      if (got.status !== 200) return { status: got.status || 503, error: got.error };
      x.mine = got.pen;
      rest(x);
      put(x, got.note);
      if (got.note.v !== v) return { status: 409, note: show(id, x) };
    }
    const lines = linesBack(x.parts, body);
    if (!lines) return { status: 422, error: `Some lines here are only for ${host}, and can’t be changed.` };
    for (let tries = 0; ; tries++) {
      const got = await post('write', { do: 'save', card: x.card, pen: x.mine, v: x.v, lines });
      if (got.status === 200) {
        rest(x);
        // The desk has what was typed. Where it was kept a little differently, that's a newer version.
        Object.assign(x, { text: body, n: x.n + 1, at: new Date().toISOString() });
        const says = show(id, x);
        if (put(x, got.note)) setTimeout(() => fresh(id));
        return { status: 200, note: says };
      }
      if (got.wait && tries < 4) {
        await wait(GAP);
        continue;
      }
      if (got.lost) x.mine = '';
      if (got.note) put(x, got.note);
      if (got.changed) return { status: 409, note: show(id, x) };
      return {
        status: got.status && got.status !== 409 ? got.status : 503,
        error: got.lost ? `${host} is writing here now. Your words are still in this box.` : got.error,
      };
    }
  }
  async function ask(id, method, b) {
    if (!id) {
      if (method === 'GET') return { status: 200, notes: [] }; // no other note can be found from here
      const made = `n${Array.from(crypto.getRandomValues(new Uint8Array(8)), (n) => n.toString(16).padStart(2, '0')).join('')}`,
        x = { ...blank(''), may: true, title: String(b.title || ''), text: String(b.body || '') };
      all.set(made, x);
      return { status: 201, note: show(made, x) };
    }
    const x = all.get(id);
    if (!x) return { status: 404, error: 'That note isn’t here any more.' };
    if (method === 'GET') return { status: 200, note: show(id, x) };
    if (method !== 'PUT') return { status: 403, error: 'That isn’t here.' };
    if (b.version !== undefined && b.version !== x.n) return { status: 409, note: show(id, x) };
    const body = String(b.body ?? ''),
      title = String(b.title ?? '').trim();
    // Its title is the host's to give. What was typed there goes back to what it was.
    if (title && !x.called?.has(title)) {
      x.n++;
      say(`Only ${host} can name a note.`);
      setTimeout(() => fresh(id));
    }
    if (body === x.text) return { status: 200, note: show(id, x), unchanged: true };
    // Its card isn't on their board yet: it goes along once it is.
    if (!x.card) {
      Object.assign(x, { text: body, n: x.n + 1 });
      return { status: 200, note: show(id, x) };
    }
    x.saving = true;
    try {
      return await save(id, x, body);
    } finally {
      x.saving = false;
    }
  }
  /** The card of a note made here is on the board there now. */
  async function placed(id, card) {
    const x = all.get(id);
    if (!x || x.card) return;
    const typed = x.text,
      other = idOf(card),
      early = all.get(other);
    all.delete(other);
    Object.assign(x, { card, ...(early ? { v: early.v, parts: early.parts, may: early.may } : { v: 1 }) });
    if (typed === wordsOf(x.parts)) return;
    x.saving = true;
    await save(id, x, typed);
    x.saving = false;
    fresh(id);
  }
  /** The caret is there in the note, [line, column], or nowhere. text: what the box has. Answers whether that's settled: words that aren't saved yet come first. */
  async function caret(id, text, at) {
    const x = all.get(id);
    if (!x?.card || !x.may) return true;
    if (at && (x.saving || x.text.trim() !== text.trim())) return false;
    const got = await post('write', { do: 'at', card: x.card, at });
    return got.status !== 429;
  }
  return {
    take,
    ask,
    caret,
    placed,
    idOf,
    end() {
      for (const x of all.values()) done(x);
    },
  };
}
