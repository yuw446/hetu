// Which files of a repository could run by themselves: they only work on what they're handed, and need no server, page,
// network or package. Read as text, like the rest (repo-read.js); nothing here runs them. It's a good guess, not a promise: a file
// that turns out to need more fails in the panel, and what keeps it from doing harm is where it runs (code-run.js), not this.
import path from 'node:path';
import { colours, patterns } from '../../desk/custom/code.js';
import { isCode } from './repo-read.js';

const MOST = { files: 12, does: 40, chars: 200_000, runs: 100 }; // files one brings along, what it can do, all its text, and such files in a repo
const GLOBALS = {
  server: ['process', 'Buffer', '__dirname', '__filename', 'Deno', 'Bun', 'setImmediate'],
  page: [
    'document',
    'window',
    'navigator',
    'location',
    'localStorage',
    'sessionStorage',
    'indexedDB',
    'HTMLElement',
    'customElements',
    'matchMedia',
    'requestAnimationFrame',
    'self',
  ],
  network: ['fetch', 'XMLHttpRequest', 'WebSocket', 'EventSource', 'caches'],
};
const NAMED = new RegExp(`(?<![.\\w$])(${Object.values(GLOBALS).flat().join('|')})\\b(?!\\s*:)`, 'g');
const SAID =
  /(?:^|[;\n}])[ \t]*(?:import|export)\s+(type\s)?[^;'"`]{0,2000}?\bfrom\s*['"]([^'"\n]{1,200})['"]|(?:^|[;\n}])[ \t]*import\s*()['"]([^'"\n]{1,200})['"]|\b(?:import|require)\(\s*()['"]([^'"\n]{1,200})['"]\s*\)/g;
const ENDS = ['', '.ts', '.js', '.mjs', '.mts', '.cjs', '/index.ts', '/index.js'];
const DOES =
  /^export[ \t]+(?:default[ \t]+)?(?:async[ \t]+)?function[ \t]+(\w{1,60})[ \t]*(?:<[^>(\n]{0,200}>)?\(|^export[ \t]+const[ \t]+(\w{1,60})[ \t]*=[ \t]*(?:async[ \t]*)?(?:\((?=[^\n]{0,400}=>)|([\w$]{1,60})[ \t]*=>)/gm;

/** The code without its comments, texts and patterns. What's put into a template is code, so that stays. */
export const bare = (code) =>
  colours(code.replace(/^\s*</, ' '))
    .map(([k, t]) =>
      k === 'note'
        ? ' '
        : k === 'text'
          ? t[0] === '`'
            ? ` ${[...t.matchAll(/\$\{([^}]{0,500})\}/g)].map((m) => `(${m[1]})`).join(' ')} `
            : ' "" '
          : patterns(t, () => ' 0 '),
    )
    .join('');

/** A list as written, cut at its own commas. */
function split(s) {
  const out = [''];
  let deep = 0;
  for (const c of s) {
    if ('{[('.includes(c)) deep++;
    else if ('}])'.includes(c)) deep--;
    if (c === ',' && !deep) out.push('');
    else out[out.length - 1] += c;
  }
  return out.map((x) => x.trim()).filter(Boolean);
}
/** One thing a function takes: { name, value? }, or { fields } for a set of options. null when it can't be typed in. */
function arg(said, inside = false) {
  const m = /^(\{[\s\S]*?\}(?=\s*(?:$|[:=]))|[\w$]+)\??(?:\s*:\s*[^=]+)?(?:\s*=\s*([\s\S]+))?$/.exec(
    said.replace(/\s+/g, ' '),
  );
  if (!m) return null;
  if (m[1][0] === '{') {
    if (inside) return null;
    const fields = split(m[1].slice(1, -1)).map((x) => arg(x, true));
    return fields.length && fields.every(Boolean) ? { fields } : null;
  }
  const d = m[2]?.trim(),
    value =
      d === undefined
        ? undefined
        : /^'[^'\\]*'$/.test(d)
          ? d.slice(1, -1)
          : (() => {
              try {
                const v = JSON.parse(d);
                return typeof v === 'string' ? v : d;
              } catch {
                return '';
              }
            })();
  return { name: m[1], ...(value === undefined ? {} : { value: value.slice(0, 200) }) };
}
/** What a file does that takes something one can type. */
function does(text) {
  const out = [];
  for (const m of text.matchAll(DOES)) {
    if (out.length >= MOST.does) break;
    let takes = m[3];
    if (!takes) {
      const from = m.index + m[0].length,
        end = Math.min(text.length, from + 1000);
      let i = from,
        deep = 1;
      while (deep && i < end) {
        if ('({['.includes(text[i])) deep++;
        else if (')}]'.includes(text[i])) deep--;
        i++;
      }
      if (deep) continue;
      takes = text.slice(from, i - 1);
    }
    const args = split(takes.replace(/\/\*[\s\S]*?\*\//g, '')).map((x) => arg(x));
    // The first is what's typed. One that's a set of options, or that the file calls, wants code and not text.
    if (!args.length || args.length > 6 || args.some((a) => !a) || !args[0].name) continue;
    if (
      args
        .flatMap((a) => a.fields || [a])
        .some((a) =>
          new RegExp(`(?<![.\\w$])${a.name.replace(/\$/g, '\\$')}\\(`).test(
            text.slice(m.index, m.index + 6000).split(/\n(?=export |function |\})/)[0],
          ),
        )
    )
      continue;
    out.push({ name: m[1] || m[2], args });
  }
  return out;
}

/** text: Map of file → text. Answers { file: { files, imports: { file: [[as written, file]] }, does } } for those that could run. */
export function alone(text) {
  const code = new Set([...text.keys()].filter((f) => isCode(f) && !/sx$/.test(f))),
    one = new Map();
  const find = (at) => {
    for (const base of [at, at.replace(/\.[cm]?js$/, '')])
      for (const e of ENDS) if (code.has(base + e)) return base + e;
    return '';
  };
  for (const f of code) {
    const t = text.get(f),
      to = [];
    let needs = t.length > MOST.chars;
    for (const m of t.matchAll(SAID)) {
      if (m[1]) continue; // only a type: gone when it runs
      const said = m[2] || m[4] || m[6],
        at = said.startsWith('.') ? find(path.posix.normalize(path.posix.join(path.posix.dirname(f), said))) : '';
      if (at) to.push([said, at]);
      else {
        needs = true;
        break;
      }
    }
    if (!needs) {
      const b = bare(t);
      needs =
        /\bimport\.meta\b/.test(b) ||
        [...new Set([...b.matchAll(NAMED)].map((m) => m[1]))].some(
          (n) =>
            !new RegExp(
              `(?:\\b(?:const|let|var|function|class)\\s+${n}\\b|[{,(]\\s*${n}\\s*[,})=]|\\b${n}\\s*=>)`,
            ).test(b),
        );
    }
    one.set(f, { to, needs, chars: t.length });
  }
  const all = {};
  let left = MOST.runs;
  for (const f of [...code].sort()) {
    const files = [f];
    let chars = 0,
      ok = true;
    for (let i = 0; ok && i < files.length; i++) {
      const x = one.get(files[i]);
      chars += x.chars;
      for (const [, to] of x.to) if (!files.includes(to)) files.push(to);
      ok = !x.needs && files.length <= MOST.files && chars <= MOST.chars;
    }
    const can = ok && left ? does(text.get(f)) : [];
    if (can.length) {
      left--;
      all[f] = { files, imports: Object.fromEntries(files.map((x) => [x, one.get(x).to])), does: can };
    }
  }
  return all;
}
