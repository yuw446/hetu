// What's different between two texts, for a change that waits for a yes, or that somebody made: in a note (note-offer.js) and in a prompt (board-offer.js, prompt-changed.js).

const MOST = 600; // words that are compared one by one

/** What's different between two texts, word by word: [{ is: 'same' | 'was' | 'now', text }]. When little stays, all of the one and then all of the other. */
export function changeIn(was, now) {
  // Of a long text only the lines from the first change to the last are compared.
  const [a, b] = [was, now].map((s) => s.split(/(?<=\n|[.!?。！？] )/)),
    least = Math.min(a.length, b.length);
  let from = 0,
    end = 0;
  if (was.length + now.length > 4 * MOST) {
    while (from < least && a[from] === b[from]) from++;
    while (end < least - from && a.at(-1 - end) === b.at(-1 - end)) end++;
  }
  if (!from && !end) return wordByWord(was, now);
  const before = a.slice(0, from).join(''),
    after = a.slice(a.length - end).join('');
  return [
    before && { is: 'same', text: before },
    ...wordByWord(a.slice(from, a.length - end).join(''), b.slice(from, b.length - end).join('')).filter((x) => x.text),
    after && { is: 'same', text: after },
  ].filter(Boolean);
}
function wordByWord(was, now) {
  const [a, b] = [was, now].map((s) => s.match(/[\p{L}\p{M}\p{N}]+(?:[:.,'’-][\p{L}\p{M}\p{N}]+)*|\s+|[^]/gu) || []),
    whole = [
      { is: 'was', text: was },
      { is: 'now', text: now },
    ];
  if (a.length > MOST || b.length > MOST) return whole;
  // The longest run of words that both have in order, from the end, so that it can be read from the start.
  const len = Array.from({ length: a.length + 1 }, () => new Uint16Array(b.length + 1));
  for (let i = a.length - 1; i >= 0; i--)
    for (let j = b.length - 1; j >= 0; j--)
      len[i][j] = a[i] === b[j] ? len[i + 1][j + 1] + 1 : Math.max(len[i + 1][j], len[i][j + 1]);
  const out = [];
  let kept = 0;
  const say = (is, text) => {
    if (out.at(-1)?.is === is) out.at(-1).text += text;
    else out.push({ is, text });
  };
  for (let i = 0, j = 0; i < a.length || j < b.length;) {
    if (i < a.length && a[i] === b[j]) {
      kept += a[i].length;
      say('same', a[i++]);
      j++;
    } else if (j >= b.length || (i < a.length && len[i + 1][j] >= len[i][j + 1])) say('was', a[i++]);
    else say('now', b[j++]);
  }
  if (kept * 3 < Math.max(was.length, now.length)) return whole;
  // A word or two that stay between changes only break them up: they go with both.
  const joined = [];
  let gone = '',
    come = '';
  const flush = () => {
    if (gone) joined.push({ is: 'was', text: gone });
    if (come) joined.push({ is: 'now', text: come });
    gone = come = '';
  };
  out.forEach((x, n) => {
    if (x.is === 'was') gone += x.text;
    else if (x.is === 'now') come += x.text;
    else if ((gone || come) && n < out.length - 1 && x.text.trim().length < 6 && !x.text.includes('\n')) {
      gone += x.text;
      come += x.text;
    } else {
      flush();
      joined.push(x);
    }
  });
  flush();
  return joined;
}

/** The two as one text, with what goes struck and what comes lit. */
export function changedText(el, was, now) {
  const all = changeIn(was, now),
    apart = all.every((x) => x.is !== 'same') && was.length + now.length > 60 ? 'apart' : '';
  return el(
    'pre',
    { class: 'note-text' },
    all.flatMap((x) => {
      // The spaces round a changed word aren't marked.
      const [, before, text, after] = /^( *)([^]*?)( *)$/.exec(x.text);
      return x.is === 'same' || !text
        ? x.text
        : [before, el(x.is === 'was' ? 'del' : 'ins', { class: apart }, text), after];
    }),
  );
}
