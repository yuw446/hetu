// Folding in the code field (code.js): which stretches of a code can be folded, and how a textarea can hold a folded one.
//
// A textarea shows all of its text, so a folded stretch is taken out of it, and one character that nobody types stands in its
// place at the end of the line above: its mark. What each mark stands for is kept here for as long as the field is there, so whatever undo
// brings back is still whole. Everything outside the field (saving, copying, finding, line numbers) goes by the full text.

const FIRST = 0x10f000,
  LAST = 0x10fffd,
  MARKS = /[\u{10F000}-\u{10FFFD}]/gu;
export const WIDE = 2; // a mark's length in a text

/** The marks of one field, and what they stand for. */
export function makeMarks() {
  const raw = new Map(),
    full = new Map(),
    of = new Map(); // mark → what was in the field; mark → that in full; what was in the field → its mark
  let next = LAST;
  /** A field's text in full, and its folds: [{ at, from, len, mark }], at being the mark's place in the field and from…from+len what it hides in the full text. */
  function read(view) {
    const folds = [];
    let text = '',
      done = 0;
    if (raw.size)
      for (const m of view.matchAll(MARKS)) {
        if (!raw.has(m[0])) continue;
        text += view.slice(done, m.index);
        const hidden = full.get(m[0]);
        folds.push({ at: m.index, from: text.length, len: hidden.length, mark: m[0] });
        text += hidden;
        done = m.index + WIDE;
      }
    return { full: done ? text + view.slice(done) : view, folds };
  }
  return {
    read,
    /** Whether a text from elsewhere holds one of these characters. It would be taken for what's folded. */
    clash: (text) => [...text.matchAll(MARKS)].some((m) => raw.has(m[0])),
    without: (text) => text.replace(MARKS, (m) => (raw.has(m) ? '' : m)),
    /** A mark for a stretch of the field, the same one for the same stretch. avoid: the full text, whose own characters are never used. null: none is left. */
    put(stretch, avoid) {
      if (of.has(stretch)) return of.get(stretch);
      while (next >= FIRST && avoid.includes(String.fromCodePoint(next))) next--;
      if (next < FIRST) return null;
      const mark = String.fromCodePoint(next--);
      full.set(mark, read(stretch).full);
      raw.set(mark, stretch);
      of.set(stretch, mark);
      return mark;
    },
    /** The field's text with some folds opened, also inside others. which(from, to): whether to open the one that hides from…to of the full text. */
    open(view, which) {
      const within = (part, start) => {
        let out = '',
          done = 0;
        const { folds } = read(part);
        for (const f of folds) {
          out +=
            part.slice(done, f.at) +
            (which(start + f.from, start + f.from + f.len) ? within(raw.get(f.mark), start + f.from) : f.mark);
          done = f.at + WIDE;
        }
        return out + part.slice(done);
      };
      return within(view, 0);
    },
    forget() {
      raw.clear();
      full.clear();
      of.clear();
      next = LAST;
    },
  };
}

/** A place in the field → in the full text. */
export function toFull(folds, at) {
  let more = 0;
  for (const f of folds) {
    if (at <= f.at) break;
    if (at < f.at + WIDE) return f.from;
    more += f.len - WIDE;
  }
  return at + more;
}
/** A place in the full text → in the field, or where the fold that hides it begins. */
export function toField(folds, at) {
  let less = 0;
  for (const f of folds) {
    if (at <= f.from) break;
    if (at < f.from + f.len) return f.at;
    less += f.len - WIDE;
  }
  return at - less;
}

const HIGH = /[\ud800-\udbff]/,
  LOW = /[\udc00-\udfff]/;
/** Where two texts differ: { from, to, text }, as one edit of the first. It never cuts a character in half. */
export function differ(was, now) {
  const most = Math.min(was.length, now.length);
  let a = 0,
    z = 0;
  while (a < most && was[a] === now[a]) a++;
  if (a && HIGH.test(was[a - 1])) a--;
  while (z < most - a && was[was.length - 1 - z] === now[now.length - 1 - z]) z++;
  if (z && LOW.test(was[was.length - z])) z--;
  return { from: a, to: was.length - z, text: now.slice(a, now.length - z) };
}

/** A run cut to a part of its line: from…to. */
export function cut(runs, from, to) {
  const out = [];
  let n = 0;
  for (const [kind, text] of runs) {
    const t = text.slice(Math.max(0, from - n), Math.max(0, to - n));
    if (t) out.push([kind, t]);
    n += text.length;
  }
  return out;
}

// ---------- what can be folded ----------
const VOID = new Set('area base br col embed hr img input link meta source track wbr'.split(' ')),
  OUTER = new Set(['html', 'head', 'body', 'script', 'style']);
const HALF = { ')': '(', ']': '[', '}': '{' },
  HEAD = /^(?:\/\/|\/\*|<!--|#)[\s*]*(.*?)[\s*]*(?:\*\/|-->)?$/s,
  RULED = /([-=─━*#~_])\1{2,}/,
  CLOSES =
    /\.(?:[cm]?[jt]sx?|css|s[ac]ss|less|html?|svg|xml|vue|svelte|json[c5]?|java|kt|swift|go|rs|c|h|cc|cpp|hpp|cs|php|glsl|frag|vert|pd|ino)$/i;

/**
 * The stretches that can be folded, one at most for each line: [{ from, to, end, outer }], counted from 0. from: the line that stays. from+1…to: what's
 * hidden. end: the last line that's part of it. outer: a page's own frame, which "fold everything" goes inside of.
 * runs: the code in colours. name: the file's, if it has one: a language without brackets goes by how far in its lines are.
 */
export function regions(code, runs, { patterns, name = '' }) {
  const starts = [0];
  for (let i = code.indexOf('\n'); i >= 0; i = code.indexOf('\n', i + 1)) starts.push(i + 1);
  const best = new Map(),
    blank = (l) => !code.slice(starts[l], starts[l + 1] ?? code.length).trim();
  const add = (from, to, end = to, outer = false) => {
    if (to > from && to > (best.get(from)?.to ?? 0)) best.set(from, { from, to, end, outer });
  };
  const trimmed = (from, to) => {
    while (to > from && blank(to)) to--;
    return to;
  };
  const sorted = () => [...best.values()].sort((a, b) => a.from - b.from);
  if (/\.\w+$/.test(name) && !CLOSES.test(name)) {
    const open = [],
      last = starts.length - 1;
    const shut = (side, l) => {
      while (open.length && open.at(-1)[0] >= side) {
        const [, from] = open.pop();
        add(from, trimmed(from, l - 1));
      }
    };
    for (let l = 0; l <= last; l++) {
      const t = code.slice(starts[l], starts[l + 1] ?? code.length);
      if (!t.trim()) continue;
      const side = /^\s*/.exec(t)[0].replace(/\t/g, '    ').length;
      shut(side, l);
      open.push([side, l]);
    }
    shut(-1, last + 1);
    return sorted();
  }
  // The code with its words and comments blanked out, so a bracket in one doesn't count, and what those and the page's tags say.
  const page = /^\s*</.test(code),
    said = [];
  let bare = '',
    inside = '',
    at = 0;
  for (const [kind, text] of runs) {
    let put = text;
    if (kind === 'note' || (page && !inside)) put = text.replace(/[^\n]/g, ' ');
    else if (kind === 'text') put = text.replace(/[^\n]/g, '"');
    if (kind === 'note') said.push([at, 'note', text]);
    else if (kind === 'text' && text.includes('\n')) said.push([at, 'words', text]);
    else if (page && kind === 'word') {
      const tag = /^<(\/?)([\w:-]+)$/.exec(text),
        tagName = tag?.[2].toLowerCase();
      if (tag) {
        said.push([at, tag[1] ? 'shut' : 'open', tagName]);
        inside =
          !tag[1] && (tagName === 'script' || tagName === 'style')
            ? tagName
            : tag[1] && tagName === inside
              ? ''
              : inside;
      } else if (text === '/>') said.push([at, 'alone']);
    }
    bare += put;
    at += text.length;
  }
  for (const m of patterns(bare, (r) => r.replace(/[^\n]/g, '"')).matchAll(/[()[\]{}]/g))
    said.push([m.index, HALF[m[0]] ? 'end' : 'begin', m[0]]);
  said.sort((a, b) => a[0] - b[0]);
  let l = 0;
  const lineOf = (p) => {
    while (l + 1 < starts.length && starts[l + 1] <= p) l++;
    return l;
  };
  const stack = [{ what: '', line: -1, head: -1 }],
    named = []; // what's open now. head: the line of the section it's in
  const many = new Map(),
    enter = (f) => {
      stack.push(f);
      many.set(f.what, (many.get(f.what) || 0) + 1);
    },
    leave = (f) => many.set(f.what, many.get(f.what) - 1); // how many of each are open: a stray end is common, and looking for it isn't free
  const section = (f, to) => {
    if (f.head >= 0) add(f.head, trimmed(f.head, to));
    f.head = -1;
  };
  const close = (what, line, tag) => {
    if (!many.get(what)) return;
    const i = stack.findLastIndex((f) => f.what === what);
    if (i < 1 || (!tag && stack.slice(i).some((f) => f.tag))) return; // it closes nothing that's open here
    for (const f of stack.splice(i).reverse()) {
      leave(f);
      section(f, line - 1);
      if (f.what === what && f.line >= 0) {
        add(f.line, line - 1, line, OUTER.has(f.what));
        what = null;
      }
    }
  };
  for (const [p, kind, text] of said) {
    const line = lineOf(p);
    if (kind === 'begin') enter({ what: text, line, head: -1 });
    else if (kind === 'end') close(HALF[text], line);
    else if (kind === 'open') {
      if (!VOID.has(text)) enter({ what: text, line, head: -1, tag: true });
    } else if (kind === 'shut') close(text, line, true);
    else if (kind === 'alone') {
      if (stack.at(-1).tag) {
        const f = stack.pop();
        leave(f);
        section(f, line - 1);
      }
    } else {
      const far = line + text.split('\n').length - 1,
        rest = code.slice(p + text.length, starts[far + 1] ?? code.length).trim();
      if (kind === 'words') {
        add(line, far - 1, far);
        continue;
      }
      if (far > line) add(line, rest ? far - 1 : far, far);
      if (code.slice(starts[line], p).trim()) continue; // it stands beside code, so it's no heading
      // Only a comment's beginning is read: HEAD takes time by the square of what it's given.
      const top = text.slice(0, 200),
        t = HEAD.exec(top)?.[1] ?? '',
        here = stack.at(-1);
      if (/^#?region\b/i.test(t)) named.push(line);
      else if (/^#?endregion\b/i.test(t)) {
        if (named.length) add(named.pop(), line - 1, line);
      } else if (RULED.test(top) && /[\p{L}\p{N}]/u.test(t) && far === line) {
        section(here, line - 1);
        here.head = line;
      }
    }
  }
  for (const f of stack) section(f, starts.length - 1);
  return sorted();
}

/** What "fold everything" folds: the outermost, but inside a page's own frame and anything that's more than half of it all. */
export function outline(list, lines) {
  const out = [];
  let past = -1;
  for (const r of list)
    if (r.from > past && !r.outer && r.to - r.from <= lines / 2) {
      out.push(r);
      past = r.to;
    }
  return out;
}
