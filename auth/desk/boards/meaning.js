// Finds the cards that are close in meaning to what's typed in the quick search (search.js), in English or Chinese: "split the
// check" finds Bill. All of it happens in the browser: nothing typed is sent anywhere. Each piece of a word has a list of numbers
// (meaning/README.md); a text's is the average of its pieces', and two texts that mean about the same have lists that point the
// same way. Only load() needs a page.
const DIM = 256,
  HALF = DIM / 2;
const HAN = /\p{Script=Han}/u;
const MOST = 4,
  LEAST = 0.25; // how many cards, and how close one has to be (1 is the same)
const LONGEST = 200; // more letters than that are a prompt, not a search
const tidy = (s) =>
  String(s || '')
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[’‘]/g, "'")
    .replace(/[^a-z0-9'\p{Script=Han}]+/gu, ' ')
    .trim();

/** words: the text of words.txt; bytes: what's in table.bin. */
export function makeMeaning(words, bytes) {
  const lines = words.split('\n'),
    likely = new Float32Array(lines.length),
    pieces = new Map(
      lines.map((line, row) => {
        const [piece, how] = line.split('\t');
        likely[row] = how;
        return [piece, row];
      }),
    );
  const sizes = new Float32Array(bytes, 0, pieces.size),
    table = new Uint8Array(bytes, pieces.size * 4),
    longest = lines.reduce((most, line) => Math.max(most, line.indexOf('\t')), 0);
  if (table.length !== pieces.size * HALF) throw new Error('The table and its words don’t belong together');
  /** The likeliest way to cut a tidy text into pieces, as rows of the table. What isn't in it is left out. */
  function cut(text) {
    const s = `▁${text.replaceAll(' ', '▁')}`,
      best = [{ sum: 0 }];
    for (let end = 1; end <= s.length; end++) {
      best[end] = { sum: best[end - 1].sum - 30, from: end - 1, row: -1 };
      for (let from = Math.max(0, end - longest); from < end; from++) {
        const row = pieces.get(s.slice(from, end)),
          sum = row === undefined ? -Infinity : best[from].sum + likely[row];
        if (sum > best[end].sum) best[end] = { sum, from, row };
      }
    }
    const rows = [];
    for (let at = s.length; at > 0; at = best[at].from) if (best[at].row >= 0) rows.push(best[at].row);
    return rows;
  }
  /** A text's list of numbers, one long; null when none of it is known. */
  function listOf(text) {
    const rows = cut(text),
      sum = new Float32Array(DIM);
    for (const row of rows)
      for (let i = 0, at = row * HALF; i < HALF; i++) {
        const two = table[at + i];
        sum[2 * i] += ((two & 15) - 8) * sizes[row];
        sum[2 * i + 1] += ((two >> 4) - 8) * sizes[row];
      }
    const long = Math.hypot(...sum);
    return long ? sum.map((n) => n / long) : null;
  }
  /** Whether there's a word in it at all, and not only bits of one, as in "asdf". */
  const known = (text) => text.split(' ').some((w) => HAN.test(w) || (w.length > 1 && pieces.has(`▁${w}`)));
  const kept = new Map(),
    keptList = (text) => {
      if (!kept.has(text)) kept.set(text, listOf(text));
      return kept.get(text);
    };
  /** A card's texts: its name and what it's for, and its other words, English and Chinese apart. */
  const textsOf = (k, also) => {
    const all = also.split(' '),
      zh = all.filter((w) => HAN.test(w)),
      en = all.filter((w) => w && !HAN.test(w));
    return [`${k.name} ${k.about || ''}`, en.length ? `${k.name} ${en.join(' ')}` : '', zh.join(' ')]
      .map(tidy)
      .filter(Boolean);
  };
  /** The few cards closest to what's typed, closest first. also(card): other words for it. asked for with { most, least }: that many, each as { k, near }. */
  return function close(cards, query, also = () => '', want = null) {
    const { most = MOST, least = LEAST } = want || {};
    const text = tidy(query),
      asked = text.length <= LONGEST && known(text) && listOf(text);
    if (!asked) return [];
    const near = (list) => (list ? list.reduce((sum, n, i) => sum + n * asked[i], 0) : 0);
    return cards
      .map((k) => ({ k, near: Math.max(0, ...textsOf(k, also(k)).map((t) => near(keptList(t)))) }))
      .filter((x) => x.near >= least)
      .sort((a, b) => b.near - a.near)
      .slice(0, most)
      .map((x) => (want ? x : x.k));
  };
}

let coming = null;
/**
 * Fetches the table once, about 4.5 MB that the browser then keeps. Null when it can't be had: the search then goes by words alone,
 * and it's tried again the next time. A download that breaks off can come as a shorter file without an error, which Firefox
 * then keeps, so what isn't whole is asked for once more, past what the browser has.
 */
export const load = (base) => {
  const ask = async (cache) => {
    const [words, bytes] = await Promise.all(
      [
        ['words.txt', 'text'],
        ['table.bin', 'arrayBuffer'],
      ].map(async ([name, as]) => {
        const r = await fetch(`${base}/${name}`, { cache });
        if (!r.ok) throw new Error(`${r.status}`);
        return r[as]();
      }),
    );
    return makeMeaning(words, bytes);
  };
  return (coming ??= ask('default')
    .catch(() => ask('reload'))
    .catch(() => {
      coming = null;
      return null;
    }));
};
