// What's inside one part of a repository, a level at a time: its files and which takes what from which, one file's functions and
// which of them uses which, and one function's steps and what each hands on to the next. The text is parsed, and every name is
// looked up where it's declared, so a cord is there only when the code really means that thing. Nothing here runs the code, and
// no AI is asked. It's called in a small program of its own (repo-inside-child.js): the code is a stranger's.
import path from 'node:path';
import { Parser, transform } from '../libs/reader.js';
import { firstSentence, opening } from './repo-read.js';

const FN = /^(?:FunctionDeclaration|FunctionExpression|ArrowFunctionExpression)$/,
  LOOP = /^(?:For|While|DoWhile)/,
  DECLARES = /^(?:Function|Class)Declaration$/;
const CHANGES = /^(?:push|unshift|pop|shift|splice|sort|reverse|fill|set|add|delete|clear|append|assign)$/;
const FILES = 30,
  SHOWN = 35,
  OUTSIDE = 5; // cards of files before some are put together; cards on one board; files from elsewhere
const SNIP = 700,
  NAMED = 'by name';
export const MOST_KNOWN = 1024 * 1024; // bytes of what survey() answers; all of Hetu's own code takes a fifth of that
export const TOP = '@'; // the code of a file that's in no function

// ---------- reading one file ----------
export const kids = (n) =>
  Object.entries(n)
    .flatMap(([k, v]) => (k === 'start' || k === 'end' ? [] : Array.isArray(v) ? v : [v]))
    .filter((x) => x && typeof x.type === 'string');
/** The names a pattern declares, as nodes. */
export function names(p) {
  switch (p?.type) {
    case 'Identifier':
      return [p];
    case 'ObjectPattern':
      return p.properties.flatMap((x) => names(x.type === 'RestElement' ? x.argument : x.value));
    case 'ArrayPattern':
      return p.elements.flatMap(names);
    case 'AssignmentPattern':
      return names(p.left);
    case 'RestElement':
      return names(p.argument);
    default:
      return [];
  }
}
/** A type that's exported isn't declared any more once the types are out. */
const Reader = class extends Parser {
  checkLocalExport() {}
};
/** What a top-level line declares, without its `export`. */
const bareOf = (s) => (/^Export(?:Named|Default)/.test(s.type) && s.declaration ? s.declaration : s);

function treeOf(code, file) {
  const options = (comments) => ({
    ecmaVersion: 'latest',
    sourceType: 'module',
    allowHashBang: true,
    allowReturnOutsideFunction: true,
    allowAwaitOutsideFunction: true,
    onComment: comments,
  });
  const plain = !/\.(?:[cm]?tsx?|jsx)$/.test(file);
  if (plain)
    try {
      const comments = [];
      return { text: code, exact: true, comments, ast: Reader.parse(code, options(comments)) };
    } catch {
      /* it may have JSX or types all the same */
    }
  // Every line stays where it was, but not every letter.
  const text = transform(code, {
      transforms: /\.[cm]?ts$/.test(file) ? ['typescript'] : ['typescript', 'jsx'],
      disableESTransforms: true,
      keepUnusedImports: true,
      production: true,
    }).code,
    comments = [];
  return { text, exact: false, comments, ast: Reader.parse(text, options(comments)) };
}

/** Parse a file and look up every name in it: { code, text, exact, ast, comments, refs, line }. refs: [{ name, at, to, writes, changes }], to: what declares it,
 *  { name, node, at, from?, as? }. A method asked of `this` has cls, its class, instead. Throws when it can't be read. */
export function read(code, file = 'x.js') {
  const r = treeOf(code, file),
    refs = [];
  const declare = (scope, ids, node, more = {}) => {
    for (const id of ids) scope.names.set(id.name, { name: id.name, node, at: id.start, ...more });
  };
  const inner = (up, cls = up?.cls) => ({ up, names: new Map(), cls });
  function hoist(scope, list) {
    for (const s of list.map(bareOf)) {
      if (s.type === 'VariableDeclaration') for (const d of s.declarations) declare(scope, names(d.id), d);
      else if (DECLARES.test(s.type) && s.id) declare(scope, [s.id], s);
      else if (s.type === 'ImportDeclaration')
        for (const x of s.specifiers)
          declare(scope, [x.local], s, { from: String(s.source.value), as: x.imported?.name ?? '' });
    }
  }
  const find = (scope, name) => {
    for (let s = scope; s; s = s.up) if (s.names.has(name)) return s.names.get(name);
    return null;
  };
  const see = (scope, id, more) => {
    const to = find(scope, id.name);
    if (to) refs.push({ name: id.name, at: id.start, to, ...more });
  };
  const root = (n) => {
    let x = n;
    while (x?.type === 'MemberExpression') x = x.object;
    return x?.type === 'Identifier' ? x : null;
  };
  const all = (list, scope) => {
    for (const x of list) walk(x, scope);
  };
  /** A pattern's defaults and computed keys are code. writes: it gives new values to names that are there already. */
  function pattern(scope, p, writes) {
    switch (p?.type) {
      case undefined:
        return;
      case 'Identifier':
        if (writes) see(scope, p, { writes: true });
        return;
      case 'AssignmentPattern':
        pattern(scope, p.left, writes);
        return walk(p.right, scope);
      case 'ObjectPattern':
        for (const x of p.properties) {
          if (x.computed) walk(x.key, scope);
          pattern(scope, x.type === 'RestElement' ? x.argument : x.value, writes);
        }
        return;
      case 'ArrayPattern':
        for (const x of p.elements) pattern(scope, x, writes);
        return;
      case 'RestElement':
        return pattern(scope, p.argument, writes);
      default:
        walk(p, scope);
    }
  }
  function walk(n, scope) {
    if (!n) return;
    if (FN.test(n.type)) {
      const s = inner(scope);
      if (n.type === 'FunctionExpression' && n.id) declare(s, [n.id], n);
      for (const p of n.params) declare(s, names(p), p);
      for (const p of n.params) pattern(s, p);
      if (n.body.type !== 'BlockStatement') return walk(n.body, s);
      hoist(s, n.body.body);
      return all(n.body.body, s);
    }
    if (LOOP.test(n.type)) {
      const s = inner(scope);
      hoist(s, [n.init, n.left].filter(Boolean));
      if (n.left && n.left.type !== 'VariableDeclaration') pattern(s, n.left, true);
      else walk(n.left, s);
      return all([n.init, n.right, n.test, n.update, n.body], s);
    }
    switch (n.type) {
      case 'Program':
      case 'BlockStatement':
      case 'StaticBlock': {
        const s = inner(scope);
        hoist(s, n.body);
        return all(n.body, s);
      }
      case 'Identifier':
        return see(scope, n);
      case 'CatchClause': {
        const s = inner(scope);
        declare(s, names(n.param), n);
        return walk(n.body, s);
      }
      case 'SwitchStatement': {
        walk(n.discriminant, scope);
        const s = inner(scope);
        hoist(
          s,
          n.cases.flatMap((c) => c.consequent),
        );
        for (const c of n.cases) {
          walk(c.test, s);
          all(c.consequent, s);
        }
        return;
      }
      case 'VariableDeclaration':
        for (const d of n.declarations) {
          pattern(scope, d.id);
          walk(d.init, scope);
        }
        return;
      case 'MemberExpression':
        if (n.object.type === 'ThisExpression' && !n.computed && scope.cls)
          refs.push({ name: n.property.name, at: n.property.start, cls: scope.cls });
        walk(n.object, scope);
        return n.computed ? walk(n.property, scope) : undefined;
      case 'Property':
      case 'MethodDefinition':
      case 'PropertyDefinition':
        if (n.computed) walk(n.key, scope);
        return walk(n.value, scope);
      case 'AssignmentExpression':
      case 'UpdateExpression': {
        const to = n.left || n.argument,
          r = to.type === 'MemberExpression' && root(to);
        if (r) see(scope, r, { changes: true });
        if (/Pattern$|^Identifier$/.test(to.type)) {
          pattern(scope, to, true);
          if (n.operator !== '=' && to.type === 'Identifier') see(scope, to);
        } else walk(to, scope);
        return walk(n.right, scope);
      }
      case 'CallExpression': {
        const r = n.callee.type === 'MemberExpression' && CHANGES.test(n.callee.property.name) && root(n.callee.object);
        if (r) see(scope, r, { changes: true });
        break;
      }
      case 'ClassDeclaration':
      case 'ClassExpression':
        walk(n.superClass, scope);
        return all(n.body.body, inner(scope, n));
      case 'ImportDeclaration':
      case 'ExportAllDeclaration':
      case 'BreakStatement':
      case 'ContinueStatement':
        return;
      case 'ExportNamedDeclaration':
        if (n.declaration) walk(n.declaration, scope);
        else if (!n.source)
          all(
            n.specifiers.map((x) => x.local),
            scope,
          );
        return;
      case 'LabeledStatement':
        return walk(n.body, scope);
      default:
    }
    for (const x of kids(n)) walk(x, scope);
  }
  walk(r.ast, null);
  const starts = [0];
  for (let i = r.text.indexOf('\n'); i >= 0; i = r.text.indexOf('\n', i + 1)) starts.push(i + 1);
  return { ...r, code, refs, line: (at) => lastTo(starts, at) + 1 };
}
/** The index of the last of these numbers that isn't past x. */
function lastTo(list, x) {
  let a = 0,
    b = list.length;
  while (b - a > 1) {
    const m = (a + b) >> 1;
    if (list[m] <= x) a = m;
    else b = m;
  }
  return a;
}

/** The comment right above a place in the code, as text; '' when there's none, or it's on a line with code. */
function above(r, start) {
  const out = [];
  r.ends ||= r.comments.map((c) => c.end);
  for (let i = r.ends.length ? lastTo(r.ends, start) : -1, at = start; i >= 0 && out.length < 12; i--) {
    const c = r.comments[i],
      gap = r.text.slice(c.end, Math.min(at, c.end + 400));
    if (
      c.end > at ||
      at - c.end > 400 ||
      gap.trim() ||
      gap.split('\n').length > 2 ||
      r.text.slice(r.text.lastIndexOf('\n', c.start - 1) + 1, c.start).trim()
    )
      break;
    out.unshift(
      c.value
        .replace(/^\*/, '')
        .split('\n')
        .map((l) => l.replace(/^\s*\* ?/, '').trim())
        .join('\n')
        .trim(),
    );
    if (c.type === 'Block') break;
    at = c.start;
  }
  return firstSentence(out.join(' ').trim()) || '';
}
/** A stretch of the code as it was written, for reading: without what all its lines are moved in by. */
function sourceOf(r, from, to) {
  const lines = (
    r.exact
      ? r.code.slice(from, Math.min(to, from + 4000))
      : r.code
          .split('\n')
          .slice(r.line(from) - 1, r.line(to))
          .join('\n')
          .trim()
  )
    .slice(0, 4000)
    .split('\n');
  const by = Math.min(
    ...lines
      .slice(1)
      .filter((l) => l.trim())
      .map((l) => /^[ \t]*/.exec(l)[0].length),
  );
  return lines.map((l, i) => (i && by !== Infinity ? l.slice(by) : l)).join('\n');
}

const words = (list, most = 4) =>
  list.length > most ? `${list.slice(0, most).join(', ')} and ${list.length - most} more` : list.join(', ');
const cut = (t, n) => (t.length > n ? `${t.slice(0, n - 1).replace(/[\s([{,;.=&|?:+-]+$/, '')}…` : t);
const lines = (n) => `${n.toLocaleString('en')} line${n === 1 ? '' : 's'}`;
const base = (f) => path.posix.basename(f);
/** The file an import means, among these; '' when it's a package or isn't there. */
function meant(has, from, said) {
  if (!/^\.\.?(?:\/|$)/.test(said)) return '';
  const at = path.posix.normalize(path.posix.join(path.posix.dirname(from), said));
  for (const b of [at, at.replace(/\.[cm]?jsx?$/, '')])
    for (const end of [
      '',
      '.ts',
      '.tsx',
      '.js',
      '.jsx',
      '.mjs',
      '.mts',
      '.cjs',
      '/index.ts',
      '/index.tsx',
      '/index.js',
      '/index.jsx',
    ])
      if (has(b + end) && /\.[cm]?[jt]sx?$/.test(b + end)) return b + end;
  return '';
}

// ---------- a part: its files ----------
/**
 * What the levels further in need to know of the whole repository. text: Map of file → text, files: the part's.
 * { files: [[file, { lines, says }]], takes: [[from, to, [names]]] within the part, doors: [[file, name, [who asks for it from elsewhere]]], brings: [[file, said, the file it means]] }
 */
export function survey(text, files) {
  const mine = new Set(files),
    has = (f) => text.has(f),
    takes = new Map(),
    brings = new Map(),
    doors = new Map();
  for (const f of files) {
    let r;
    try {
      r = read(text.get(f), f);
    } catch {
      continue;
    }
    const add = (said, what) => {
      const to = meant(has, f, said);
      if (!to || to === f) return;
      brings.set(`${f}\n${said}`, [f, said, to]);
      if (!mine.has(to)) return;
      const k = `${f}\n${to}\n${what[0] === NAMED}`,
        had = takes.get(k)?.[2] || [];
      takes.set(k, [f, to, [...new Set([...had, ...what])].slice(0, 40)]);
    };
    for (const s of r.ast.body)
      if (s.source)
        add(String(s.source.value), (s.specifiers || []).map((x) => x.imported?.name || x.local?.name).filter(Boolean));
    // A file that's fetched when it's needed, or only named: get('map.js'), new Worker('./x.js').
    const seek = (n) => {
      if (/^(?:Import|Export\w*)Declaration$/.test(n.type) && !n.declaration) return;
      if (
        n.type === 'Literal' &&
        typeof n.value === 'string' &&
        n.value.length < 200 &&
        /\.[cm]?[jt]sx?$/.test(n.value)
      ) {
        const said = /^\.\.?\//.test(n.value) ? n.value : `./${n.value}`;
        if (mine.has(meant(has, f, said))) add(said, [NAMED]);
      }
      kids(n).forEach(seek);
    };
    seek(r.ast);
  }
  for (const [f, t] of text)
    if (/\.[cm]?[jt]sx?$/.test(f))
      for (const [, what, said] of t.matchAll(
        /^(?:import|export)[^\S\n]+(?:type[^\S\n]+)?(?:[\w$]{1,80},[^\S\n]*)?\{([^{}]{1,2000})\}[^\S\n]*from[^\S\n]*['"](\.[^'"\n]{1,200})['"]/gm,
      )) {
        const to = meant(has, f, said);
        if (!mine.has(to)) continue;
        for (const n of what
          .split(',')
          .map(
            (x) =>
              x
                .trim()
                .replace(/^type\s+/, '')
                .split(/\s/)[0],
          )
          .filter(Boolean)) {
          const k = `${to}\n${n}`;
          if (!doors.has(k)) doors.set(k, new Set());
          doors.get(k).add(f);
        }
      }
  const known = {
    files: files.map((f) => [
      f,
      { lines: text.get(f).split('\n').length, says: firstSentence(opening(text.get(f))) || '' },
    ]),
    takes: [...takes.values()],
    brings: [...brings.values()],
    doors: [...doors].map(([k, v]) => [...k.split('\n'), [...v].slice(0, 20)]),
  };
  // The server keeps this a while. A repo made to be huge loses links, the longest list first, and not its files.
  while (Buffer.byteLength(JSON.stringify(known)) > MOST_KNOWN) {
    const long = ['takes', 'brings', 'doors'].sort(
      (x, y) => JSON.stringify(known[y]).length - JSON.stringify(known[x]).length,
    )[0];
    if (known[long].length) known[long].length >>= 1;
    else if (known.files.some(([, x]) => x.says)) for (const [, x] of known.files) x.says = '';
    else break;
  }
  return known;
}

/**
 * The files of a part as cards. With too many, one that a single other file uses goes on that file's card, the smallest first; and
 * what still doesn't fit is behind one more card. Opening those shows them the same way, so nothing is left out.
 */
export function filesOf(known, files) {
  const mine = new Set(files),
    info = new Map(known.files),
    takes = known.takes.filter(([a, b]) => mine.has(a) && mine.has(b)),
    home = new Map(files.map((f) => [f, f]));
  const all = new Map(
    files.map((f) => [f, { lead: f, files: [f], size: info.get(f).lines, asks: new Set(), asked: new Set() }]),
  );
  // A file that's only named somewhere counts as used there when nothing imports it.
  const really = new Set(takes.filter((t) => t[2][0] !== NAMED).map((t) => t[1]));
  for (const [a, b, what] of takes)
    if (what[0] !== NAMED || !really.has(b)) {
      all.get(a).asks.add(b);
      all.get(b).asked.add(a);
    }
  while (all.size > FILES) {
    let x = null;
    for (const y of all.values()) if (y.asked.size === 1 && (!x || y.size < x.size)) x = y;
    if (!x) break;
    const to = all.get([...x.asked][0]);
    to.files.push(...x.files);
    to.size += x.size;
    to.asks.delete(x.lead);
    all.delete(x.lead);
    for (const f of x.files) home.set(f, to.lead);
    for (const y of x.asks) {
      const z = all.get(y);
      z.asked.delete(x.lead);
      if (z !== to) {
        z.asked.add(to.lead);
        to.asks.add(y);
      }
    }
  }
  const many = (x) => x.asks.size + x.asked.size,
    list = [...all.values()].sort((a, b) => many(b) - many(a) || b.size - a.size),
    shown = list.length > SHOWN + 1 ? list.slice(0, SHOWN) : list,
    rest = list.slice(shown.length).flatMap((x) => x.files);
  const key = new Map(shown.map((x, i) => [x.lead, `d${i}`])),
    size = (x) => `${x.files.length > 1 ? `${x.files.length} files, ` : ''}${lines(x.size)}`;
  const parts = shown.map((x) => ({
    key: key.get(x.lead),
    name: base(x.lead),
    says: info.get(x.lead).says,
    icon: x.files.length > 1 ? 'folder' : 'code',
    size: size(x),
    into: { files: x.files },
    ...(x.files.length === 1 ? { file: x.lead } : {}),
    facts: [
      ['File', x.lead],
      ['With it', words(x.files.slice(1).map(base), 30)],
    ],
  }));
  if (rest.length)
    parts.push({
      key: 'more',
      name: `${rest.length} more files`,
      says: `The ones with the fewest links: ${words(rest.map(base), 6)}.`,
      icon: 'folder',
      colour: 'grey',
      size: size({ files: rest, size: rest.reduce((n, f) => n + info.get(f).lines, 0) }),
      into: { files: rest },
      facts: [],
    });
  const links = new Map();
  for (const [f, t, what] of takes) {
    const a = key.get(home.get(f)) || 'more',
      b = key.get(home.get(t)) || 'more',
      k = `${a} ${b}`;
    if (a !== b) links.set(k, new Set([...(links.get(k) || []), ...what]));
  }
  return {
    what: 'files',
    parts,
    links: [...links].map(([k, v]) => {
      const [from, to] = k.split(' ');
      return {
        from,
        to,
        name: words([...v], 3),
        weight: Math.max(1, v.size) * (from === 'more' || to === 'more' ? 0.2 : 1),
      };
    }),
  };
}

// ---------- a file: its functions ----------
/** The named functions and classes of a file, and the ones a big one holds: [{ name, node, fn, start, end, open, inside }]. fn: the function itself, none for a class. */
function units(r) {
  const out = [],
    put = (name, node, fn, s, up) =>
      out.push({ name, node, fn, start: s.start, end: node.end, open: !up && s !== bareOf(s), up });
  /** const x = (…) => …, or one that's wrapped: const X = memo(() => …). */
  const made = (d) =>
    !d.init || d.id.type !== 'Identifier'
      ? null
      : FN.test(d.init.type)
        ? d.init
        : d.init.type === 'CallExpression'
          ? d.init.arguments.find((a) => FN.test(a.type) && r.line(a.end) - r.line(a.start) > 2) || null
          : null;
  const take = (list, up) => {
    for (const whole of list) {
      const s = bareOf(whole);
      if (FN.test(s.type) || s.type === 'ClassDeclaration' || s.type === 'ClassExpression')
        put(s.id?.name || 'default', s, FN.test(s.type) ? s : null, whole, up);
      else if (s.type === 'VariableDeclaration')
        for (const d of s.declarations) {
          const fn = made(d);
          if (fn) put(d.id.name, d, fn, s.declarations.length > 1 ? d : whole, up);
          if (fn && s !== whole) out.at(-1).open = !up;
        }
    }
  };
  take(r.ast.body, null);
  for (const s of r.ast.body)
    if (s.type === 'ExportNamedDeclaration' && !s.source)
      for (const x of s.specifiers) {
        const u = out.find((y) => y.name === x.local.name);
        if (u) u.open = true;
      }
  for (const u of [...out]) {
    const n = out.length;
    if (u.fn?.body.type === 'BlockStatement') {
      take(u.fn.body.body, u);
      if (out.length - n < 4) out.length = n;
    } else if (!u.fn)
      for (const m of u.node.body.body)
        if (m.type === 'MethodDefinition' || (m.type === 'PropertyDefinition' && FN.test(m.value?.type))) {
          const name = m.key.name ?? m.key.value;
          if (name !== undefined && !m.computed) put(String(name), m, m.value, m, u);
        }
  }
  return out;
}
/** What a function is asked for by, from one level to the next. */
const idOf = (r, u) => `${u.name}@${r.line(u.start)}`;
const stepsIn = (u) => (u.top ? u.top.length > 1 : u.fn?.body.type === 'BlockStatement' && u.fn.body.body.length > 1);
/** The lines of a file that are in no function and do something as it loads. */
const loose = (r, us) =>
  r.ast.body
    .filter((s) => !/^(?:Import|Export(?:All|Named))/.test(s.type) || s.declaration)
    .filter(
      (s) =>
        !DECLARES.test(bareOf(s).type) &&
        !(s.type === 'ExpressionStatement' && s.directive) &&
        !us.some((u) => u.start <= bareOf(s).start && bareOf(s).end <= u.end + 1),
    );
const does = (s) => !/^(?:VariableDeclaration|Export|EmptyStatement)/.test(s.type);

/** The functions of a few files. texts: Map of file → text; known: survey()'s. page: which lot of them, when they don't all fit. */
export function functions(texts, known, page = 0) {
  const files = [...texts.keys()],
    brings = new Map(known.brings.map(([f, said, to]) => [`${f}\n${said}`, to])),
    asks = new Map(known.doors.map(([f, n, by]) => [`${f}\n${n}`, by.filter((x) => !files.includes(x))]));
  const read1 = (f) => {
    const r = read(texts.get(f), f),
      us = units(r).map((u) => ({ ...u, f, r })),
      top = loose(r, us);
    if (top.some(does))
      us.push({
        name: 'As it loads',
        f,
        r,
        fn: null,
        node: { start: -1 },
        start: top[0].start,
        end: top.at(-1).end,
        top,
      });
    return us;
  };
  let bad = 0;
  const list = files.flatMap((f) => {
    try {
      return read1(f);
    } catch {
      bad++;
      return [];
    }
  });
  for (const u of list)
    Object.assign(u, {
      from: u.r.line(u.start),
      to: u.r.line(u.end - 1),
      about: u.top ? '' : above(u.r, u.start),
      id: `${u.f}\n${u.node.start}`,
    });
  // Little helpers without a word about them are named on the cards that use them.
  const little = (u) => u.to - u.from < 2 && !u.open && !u.about && !u.top,
    some = list.filter((u) => !little(u)).length > 1,
    cards = some ? list.filter((u) => !little(u)) : list,
    isLittle = (u) => some && little(u);
  const byId = new Map(list.map((u) => [u.id, u])),
    open = new Map(list.filter((u) => u.open).map((u) => [`${u.f}\n${u.name}`, u])),
    methods = new Map(list.filter((u) => u.up && !u.up.fn).map((u) => [`${u.f}\n${u.up.node.start}\n${u.name}`, u]));
  const links = new Map(),
    outside = new Map(),
    helps = new Map(),
    put = (m, a, b) => {
      if (!m.has(a)) m.set(a, new Set());
      m.get(a).add(b);
    };
  for (const f of files) {
    const mine = cards.filter((u) => u.f === f && !u.top).sort((a, b) => a.start - b.start || b.end - a.end),
      starts = mine.map((u) => u.start),
      top = cards.find((u) => u.f === f && u.top),
      r = list.find((u) => u.f === f)?.r;
    if (!r) continue;
    /** The innermost card a place in the code is on. */
    const on = (at) => {
      for (let i = starts.length ? lastTo(starts, at) : -1, n = 0; i >= 0 && n < 400; i--, n++)
        if (starts[i] <= at && at < mine[i].end) return mine[i];
      return top?.top.some((s) => s.start <= at && at < s.end) ? top : null;
    };
    for (const ref of r.refs) {
      const me = on(ref.at);
      if (!me) continue;
      let you = ref.cls ? methods.get(`${f}\n${ref.cls.start}\n${ref.name}`) : byId.get(`${f}\n${ref.to.node.start}`);
      if (ref.to?.from !== undefined) {
        const file = brings.get(`${f}\n${ref.to.from}`) || '';
        you = open.get(`${file}\n${ref.to.as || 'default'}`);
        if (!you && !texts.has(file)) {
          const k = file || ref.to.from;
          if (!outside.has(k)) outside.set(k, new Map());
          put(outside.get(k), me, ref.to.as || ref.name);
        }
      }
      if (you && you !== me && you !== me.up)
        if (isLittle(you)) put(helps, me, you.name);
        else put(links, me, you);
    }
  }
  const used = new Map();
  for (const s of links.values()) for (const u of s) used.set(u, (used.get(u) || 0) + 1);
  const worth = (u) =>
    (u.open ? 4 : 0) + (u.top ? 6 : 0) + (links.get(u)?.size || 0) + (used.get(u) || 0) + (u.to - u.from) / 25;
  const near = [...outside]
    .map(([k, by]) => ({ k, by, what: [...new Set([...by.values()].flatMap((s) => [...s]))] }))
    .sort((a, b) => b.by.size - a.by.size || b.what.length - a.what.length)
    .slice(0, OUTSIDE);
  const a = cards.length + near.length <= SHOWN + 1 ? cards.length : SHOWN - near.length,
    order = [...cards].sort((x, y) => worth(y) - worth(x)),
    lot = new Set(order.slice(page * a, (page + 1) * a)),
    left = cards.length - (page + 1) * a;
  const shown = cards.filter((u) => lot.has(u)),
    key = new Map(shown.map((u, i) => [u, `f${i}`])),
    many = new Set(shown.map((u) => u.f)).size > 1;
  const takes = (u) =>
    !u.fn
      ? ''
      : u.fn.params.length
        ? cut(u.r.text.slice(u.fn.params[0].start, u.fn.params.at(-1).end).replace(/\s+/g, ' '), 300)
        : 'Nothing';
  const parts = shown.map((u) => ({
    key: key.get(u),
    name: u.up && !u.up.fn ? `${u.up.name}.${u.name}` : u.name === 'default' ? `${base(u.f)}’s main one` : u.name,
    says: u.top ? 'What this file does by itself, before anything asks it to.' : u.about,
    ...(u.about || u.top ? {} : { snip: sourceOf(u.r, u.start, u.end).slice(0, SNIP) }),
    ...(many ? { group: u.f } : {}),
    icon: u.open ? 'enter' : u.top ? 'bolt' : !u.fn ? 'cube' : 'code',
    ...(u.open ? { colour: 'green' } : {}),
    size: u.top ? `${u.top.length} line${u.top.length > 1 ? 's' : ''} of its own` : lines(u.to - u.from + 1),
    file: u.f,
    span: [u.from, u.to],
    ...(stepsIn(u) ? { into: { files: [u.f], fn: u.top ? TOP : idOf(u.r, u) } } : {}),
    facts: [
      ['Takes', takes(u)],
      ['Little helpers', [...(helps.get(u) || [])].join(', ')],
      ['Asked for by', words((asks.get(`${u.f}\n${u.name}`) || []).map(base), 8)],
      ['Within', u.up?.name],
      ['Line', String(u.from)],
    ],
  }));
  near.forEach((o, i) => {
    if ([...o.by.keys()].some((u) => key.has(u)))
      parts.push({
        key: `o${i}`,
        name: base(o.k),
        says: `Gives ${words(o.what, 6)}.`,
        icon: 'board',
        colour: 'grey',
        size: 'Outside',
        facts: [['From', o.k]],
      });
  });
  if (left > 0)
    parts.push({
      key: 'more',
      name: `${left} more`,
      says: 'The rest of the functions, smaller or with fewer links.',
      icon: 'folder',
      colour: 'grey',
      size: `${left} function${left > 1 ? 's' : ''}`,
      into: { files, page: page + 1 },
      facts: [],
    });
  const made = [...links]
    .flatMap(([x, s]) => [...s].map((y) => ({ from: key.get(x), to: key.get(y), weight: 1 })))
    .filter((l) => l.from && l.to);
  near.forEach((o, i) => {
    for (const [u, s] of o.by)
      if (key.has(u)) made.push({ from: key.get(u), to: `o${i}`, name: words([...s], 3), weight: 0.5 });
  });
  return {
    what: 'functions',
    bad,
    groups: many ? files.filter((f) => shown.some((u) => u.f === f)).map((f) => ({ key: f, name: base(f) })) : [],
    parts,
    links: made,
  };
}

// ---------- a function: its steps ----------
/** The steps of one function, in the order they happen, and what each hands on. which: as functions() named it, or TOP. Null when it isn't there. */
export function steps(code, file, which) {
  const r = read(code, file),
    us = units(r),
    u = which === TOP ? { fn: null } : us.find((x) => idOf(r, x) === which && stepsIn(x)),
    body = which === TOP ? loose(r, us) : u?.fn.body.body;
  if (!body?.length) return null;
  const kindOf = (s) =>
    LOOP.test(s.type)
      ? 'loop'
      : s.type === 'IfStatement' || s.type === 'SwitchStatement'
        ? 'if'
        : s.type === 'ReturnStatement'
          ? 'return'
          : DECLARES.test(s.type)
            ? 'help'
            : 'do';
  const row = [];
  for (const s of body) {
    if (s.type === 'EmptyStatement') continue;
    const about = above(r, s.start),
      kind = kindOf(s),
      last = row.at(-1),
      long = r.line(s.end) - r.line(s.start) + 1;
    // Short lines that follow each other are one step, until something new is said or begins.
    if (
      last &&
      !about &&
      kind === last.kind &&
      (kind === 'help' ? !last.about && last.all.length < 8 : kind === 'do' && long < 4 && last.long + long < 9)
    ) {
      last.all.push(s);
      last.long += long;
    } else row.push({ about, kind, all: [s], long });
  }
  while (row.length > SHOWN) {
    let at = 1;
    for (let i = 1; i < row.length; i++) if (row[i].long + row[i - 1].long < row[at].long + row[at - 1].long) at = i;
    const [x] = row.splice(at, 1),
      to = row[at - 1];
    to.all.push(...x.all);
    to.long += x.long;
    to.about ||= x.about;
    if (x.kind !== to.kind) to.kind = 'do';
  }
  const from0 = u.fn ? u.fn.start : body[0].start,
    to0 = u.fn ? u.fn.end : body.at(-1).end,
    starts = row.map((x) => x.all[0].start),
    within = (at) => {
      const i = lastTo(starts, at),
        x = row[i];
      return x && x.all[0].start <= at && at < x.all.at(-1).end ? i : -1;
    };
  const params = new Set(u.fn?.params),
    links = new Map(),
    last = new Map(); // last: what's declared here → the step that made or changed it last
  const hand = (a, b, name) => {
    if (a === b) return;
    const k = `${a} ${b}`;
    if (!links.has(k)) links.set(k, new Set());
    links.get(k).add(name);
  };
  const byStep = row.map(() => []);
  for (const q of r.refs)
    if (q.to && from0 <= q.at && q.at < to0) {
      const i = within(q.at);
      if (i >= 0) byStep[i].push(q);
    }
  byStep.forEach((here, i) => {
    const reads = new Set(here.filter((q) => !q.writes).map((q) => q.to));
    for (const q of here) {
      if (q.writes && !reads.has(q.to)) continue; // it gets a new value, and the old one isn't looked at
      const made = params.has(q.to.node) ? 'in' : within(q.to.at) >= 0 ? `s${within(q.to.at)}` : null,
        by = last.get(q.to) ?? made;
      if (by) hand(by, `s${i}`, q.name);
    }
    for (const q of here) if (q.writes || q.changes) last.set(q.to, `s${i}`);
  });
  const src = (n, most) => cut(r.text.slice(n.start, n.end).replace(/\s+/g, ' '), most),
    madeBy = (x) =>
      x.all
        .map(bareOf)
        .flatMap((s) =>
          s.type === 'VariableDeclaration'
            ? s.declarations.flatMap((d) => names(d.id).map((n) => n.name))
            : DECLARES.test(s.type)
              ? [s.id.name]
              : [],
        );
  function title(x) {
    const s = x.all[0];
    if (x.kind === 'loop')
      return s.type === 'ForOfStatement' || s.type === 'ForInStatement'
        ? `For each ${src(s.left, 40).replace(/^(?:const|let|var) /, '')} ${s.type === 'ForOfStatement' ? 'of' : 'in'} ${src(s.right, 30)}`
        : s.test
          ? `While ${src(s.test, 40)}`
          : 'Again and again';
    if (x.kind === 'if')
      return s.type === 'IfStatement' ? `If ${src(s.test, 44)}` : `Depending on ${src(s.discriminant, 32)}`;
    if (x.kind === 'return')
      return s.argument
        ? `Give back ${s.argument.type === 'Identifier' || s.argument.type === 'Literal' ? src(s.argument, 30) : 'the answer'}`
        : 'Stop here';
    const m = madeBy(x);
    return m.length ? `Make ${words(m, 3)}` : src(s, 44);
  }
  const parts = row.map((x, i) => {
    const a = x.all[0].start,
      b = x.all.at(-1).end,
      from = r.line(a),
      to = r.line(b - 1);
    return {
      key: `s${i}`,
      name: `${i + 1}. ${title(x)}`,
      says: x.about,
      snip: sourceOf(r, a, b).slice(0, SNIP),
      icon: { loop: 'loop', if: 'branch', return: 'leave', help: 'puzzle', do: 'code' }[x.kind],
      ...(x.kind === 'return' ? { colour: 'orange' } : {}),
      size: lines(to - from + 1),
      file,
      span: [from, to],
      facts: [],
    };
  });
  const P = [...params].flatMap(names).map((n) => n.name);
  if (P.length)
    parts.unshift({
      key: 'in',
      name: 'Comes in',
      says: `Takes ${words(P, 8)}.`,
      icon: 'enter',
      colour: 'green',
      size: `${P.length} value${P.length > 1 ? 's' : ''}`,
      file,
      span: [r.line(from0), r.line(u.fn.body.start)],
      facts: [],
    });
  return {
    what: 'steps',
    parts,
    links: [...links].map(([k, v]) => {
      const [from, to] = k.split(' ');
      return { from, to, name: words([...v], 4), weight: v.size };
    }),
  };
}
