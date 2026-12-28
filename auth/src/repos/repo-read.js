// What a repository's code says about itself, read as text: its programs, files, what asks what, the tables it makes and the
// addresses it calls. Nothing in it is ever run, imported or installed, and nothing is written to disk.
//
// Anyone can write a repository, so everything in one is untrusted. This runs in a program of its own (repo-child.js), with a
// limit on its time and memory, so the worst a hostile one can do is fail to be read.
import path from 'node:path';
import zlib from 'node:zlib';
import { Readable } from 'node:stream';
import { plain } from '../system/plain.js';

export const LIMITS = {
  files: 3000,
  file: 1_000_000,
  text: 12_000_000,
  unpacked: 400_000_000,
  programs: 300,
  links: 20_000,
};
const CODE = /\.(?:[cm]?js|jsx|[cm]?ts|tsx)$/;
// Tests, what tools wrote, and other people's code say little about how a program is built.
const ASIDE =
  /(?:^|\/)(?:node_modules|vendor|third_party|dist|build|out|coverage|\.[^/]+|tests?|__tests__|__mocks__|spec|e2e|fixtures|libs|examples?|playground|demos?|benchmarks?)\/|\.(?:test|spec|min|d|config|stories)\.[a-z]+$/i;
export const isCode = (f) => CODE.test(f) && !ASIDE.test(f);
const isWanted = (f) =>
  isCode(f) ||
  (/(?:^|\/)package\.json$/.test(f) && !ASIDE.test(f)) ||
  /(?:^|\/)\.env\.example$/.test(f) ||
  /^readme(?:\.\w+)?$/i.test(f);

/** A file name that stays where it is: no way up, no odd characters. */
const safePath = (p) => (p && p.length < 400 && !/[\x00-\x1f\x7f\\]/.test(p) && !p.split('/').includes('..') ? p : '');
const field = (b, at, n) => {
  const s = b.subarray(at, at + n),
    end = s.indexOf(0);
  return s.subarray(0, end < 0 ? n : end).toString('utf8');
};

/**
 * The text files of a .tar.gz as GitHub makes one (its bytes, or a stream of them), one by one, without unpacking what isn't wanted.
 * Answers { text: Map of name → text, cut: whether a limit left some out, left: the first few code files it left out }.
 */
export async function unpack(tgz) {
  const text = new Map(),
    gunzip = zlib.createGunzip();
  let rest = Buffer.alloc(0),
    skip = 0,
    take = null,
    long = '',
    total = 0,
    kept = 0,
    cut = false;
  const left = [];
  const from = Readable.from(tgz instanceof Uint8Array ? [tgz] : tgz);
  from.once('error', (e) => gunzip.destroy(e));
  from.pipe(gunzip);
  for await (const chunk of gunzip) {
    if ((total += chunk.length) > LIMITS.unpacked) {
      cut = true;
      gunzip.destroy();
      break;
    }
    let buf = rest.length ? Buffer.concat([rest, chunk]) : chunk,
      at = 0;
    while (at < buf.length) {
      if (skip) {
        const n = Math.min(skip, buf.length - at);
        skip -= n;
        at += n;
        continue;
      }
      if (take) {
        if (buf.length - at < take.room) break;
        take.done(buf.subarray(at, at + take.size));
        at += take.room;
        take = null;
        continue;
      }
      if (buf.length - at < 512) break;
      const h = buf.subarray(at, at + 512);
      at += 512;
      if (!h[0]) continue;
      const size = parseInt(field(h, 124, 12).trim(), 8) || 0,
        type = String.fromCharCode(h[156] || 48),
        room = Math.ceil(size / 512) * 512;
      if (type === 'x' && size < 100_000) {
        take = {
          size,
          room,
          done: (b) => {
            long = /(?:^|\n)\d+ path=([^\n]*)\n/.exec(b.toString('utf8'))?.[1] || '';
          },
        };
        continue;
      }
      const dir = field(h, 345, 155),
        full = long || (dir ? `${dir}/${field(h, 0, 100)}` : field(h, 0, 100));
      if (type !== 'g') long = '';
      // Only plain files: a link could point anywhere. The first folder is GitHub's own.
      const name = type === '0' ? safePath(full.slice(full.indexOf('/') + 1)) : '';
      if (!name || !isWanted(name)) {
        skip = room;
        continue;
      }
      if (size > LIMITS.file || kept + size > LIMITS.text || text.size >= LIMITS.files) {
        cut = true;
        if (isCode(name) && left.length < 3) left.push(plain(name, 80));
        skip = room;
        continue;
      }
      kept += size;
      take = { size, room, done: (b) => text.set(name, b.toString('utf8')) };
    }
    rest = Buffer.from(buf.subarray(at));
  }
  return { text, cut, left };
}

const uniq = (list) => [...new Set(list)];
const dirOf = (f) => {
  const d = path.posix.dirname(f);
  return d === '.' ? '' : d;
};
const under = (f, dir) => !dir || f === dir || f.startsWith(`${dir}/`);
/** The comment a file opens with, as text, or ''. */
export function opening(t) {
  const s = t.slice(0, 6000).replace(/^\uFEFF?(?:#![^\n]*\n)?\s*(?:(['"])use \w+\1;?\s*)?/, '');
  if (s.startsWith('/*')) {
    const end = s.indexOf('*/');
    return end < 0
      ? ''
      : s
          .slice(2, end)
          .split('\n')
          .map((l) => l.replace(/^\s*\*+ ?/, ''))
          .filter((l) => !/^\s*@/.test(l))
          .join('\n')
          .trim();
  }
  const lines = [];
  for (const l of s.split('\n')) {
    if (!l.startsWith('//')) break;
    lines.push(l.slice(2).trim());
  }
  return lines.join('\n').trim();
}
const NOT_ABOUT = /copyright|licen[sc]e|eslint|prettier|@ts-|generated|SPDX|istanbul|webpack/i;
/** Its first sentence, or '' when it's about something else, like a licence. */
export function firstSentence(comment) {
  const t = comment
    .split(/\n\s*\n/)[0]
    .replace(/\s+/g, ' ')
    .trim();
  if (t.length < 12 || NOT_ABOUT.test(t)) return '';
  return plain(/^.{12,}?[.!?](?= [A-Z(]|$)/.exec(t)?.[0] || comment.split('\n')[0], 150);
}

// Lines that are only a comment, taken out so that what they mention isn't read as code.
const bare = (t) =>
  t
    .split('\n')
    .filter((l) => !/^\s*(?:\/\/|\/?\*)/.test(l))
    .map((l) => l.slice(0, 2000))
    .join('\n');
const all = (t, re, pick = (m) => m[1]) => uniq([...t.matchAll(re)].map(pick).filter(Boolean));
// Addresses that are named in code but never called.
const NOT_ASKED =
  /(?:^|\.)(?:w3\.org|schema\.org|json-schema\.org|example\.(?:com|org|net)|mozilla\.org|npmjs\.com|reactjs\.org|react\.dev|nodejs\.org|wikipedia\.org|stackoverflow\.com|localhost)$|^(?:docs|developer|help|support|www)\./;

/** What can be read exactly, from the text of the files that matter. */
export function readRepo({ text, cut = false, left = [] }) {
  const code = [...text.keys()].filter(isCode).sort(),
    codeSet = new Set(code);
  const json = (f) => {
    try {
      const v = JSON.parse(text.get(f));
      return v && typeof v === 'object' ? v : {};
    } catch {
      return {};
    }
  };

  // Programs: every folder with a package.json that has code of its own. A file is in the nearest one.
  const manifests = [...text.keys()]
    .filter((f) => /(?:^|\/)package\.json$/.test(f))
    .map((f) => ({ dir: dirOf(f), pkg: json(f) }))
    .sort((a, b) => b.dir.length - a.dir.length || (a.dir < b.dir ? -1 : 1));
  if (manifests.length > LIMITS.programs) {
    manifests.splice(0, manifests.length - LIMITS.programs);
    cut = true;
  } // the deepest go, and count with the one around them
  const homeOf = (f) => manifests.find((m) => under(f, m.dir))?.dir ?? '';
  /** The file an import means: as written, or with the ending TypeScript and bundlers let people leave out. */
  const find = (at) => {
    if (codeSet.has(at)) return at;
    const stem = at.replace(/\.[cm]?jsx?$/, '');
    for (const base of uniq([at, stem]))
      for (const end of [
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
        if (codeSet.has(base + end)) return base + end;
    return '';
  };
  const main = (m) => {
    for (const x of [m.pkg.source, m.pkg.module, m.pkg.main, 'src/index', 'index', 'src/main']) {
      const f = typeof x === 'string' && find(path.posix.normalize(path.posix.join(m.dir, x)));
      if (f) return f;
    }
    return '';
  };
  const byName = new Map(manifests.filter((m) => typeof m.pkg.name === 'string').map((m) => [m.pkg.name, m]));
  const target = (from, said) => {
    if (said.startsWith('.')) return find(path.posix.normalize(path.posix.join(dirOf(from), said)));
    if (/^[@~]\//.test(said)) {
      const home = homeOf(from);
      for (const d of ['src', '', 'app']) {
        const f = find(path.posix.normalize(path.posix.join(home, d, said.slice(2))));
        if (f) return f;
      }
      return '';
    }
    const name = said
        .split('/')
        .slice(0, said.startsWith('@') ? 2 : 1)
        .join('/'),
      m = byName.get(name);
    if (!m) return '';
    const rest = said.slice(name.length + 1);
    return rest ? find(path.posix.join(m.dir, rest)) || find(path.posix.join(m.dir, 'src', rest)) || main(m) : main(m);
  };

  const files = {},
    urls = {};
  for (const f of code) {
    const t = text.get(f),
      b = bare(t);
    const said = uniq([
      ...all(b, /\b(?:from|import)\s*['"]([^'"\n]{1,200})['"]/g),
      ...all(b, /\b(?:import|require)\(\s*['"]([^'"\n]{1,200})['"]\s*\)/g),
    ]);
    files[f] = {
      lines: t.split('\n').length - (t.endsWith('\n') ? 1 : 0),
      chars: t.length,
      home: homeOf(f),
      about: opening(t).slice(0, 1500),
      imports: uniq(
        said
          .slice(0, 300)
          .map((s) => target(f, s))
          .filter((x) => x && x !== f),
      ),
      gives: all(
        b,
        /^export\s+(?:default\s+)?(?:async\s+)?(?:function\*?|class|const|let|interface|type|enum)\s+([A-Za-z_$][\w$]{0,60})/gm,
      ).slice(0, 30),
      tables: all(b, /CREATE (?:VIRTUAL )?TABLE (?:IF NOT EXISTS )?["`]?([A-Za-z_][\w.]{0,60})/gi).slice(0, 40),
      hosts: uniq(
        b
          .split('\n')
          .filter((l) => /fetch|request|axios|api|url|endpoint|host/i.test(l))
          .flatMap((l) => all(l, /['"`]https:\/\/([a-z0-9-]+(?:\.[a-z0-9-]+)+)(?=[/'"`?:])/g)),
      )
        .filter((h) => h.length < 80 && !NOT_ASKED.test(h))
        .slice(0, 12),
      settings: all(b, /\b(?:env|cfg|config|settings)\.([A-Z][A-Z0-9_]{1,40}_(?:URL|HOST|ENDPOINT))\b/g),
    };
  }

  // Which address each setting stands for, from the example settings and the defaults in the code.
  for (const f of [...[...text.keys()].filter((x) => /\.env\.example$/.test(x)), ...code])
    for (const [, k, v] of text
      .get(f)
      .matchAll(
        /\b([A-Z][A-Z0-9_]{1,40}_(?:URL|HOST|ENDPOINT))\s*(?:=|\|\|\s*['"`]|\?\?\s*['"`])\s*(https?:\/\/[^\s'"`]{1,200})/g,
      ))
      urls[k] ||= v;
  const programs = manifests
    .filter((m) => code.some((f) => files[f].home === m.dir))
    .map((m) => {
      const said =
        typeof m.pkg.scripts?.start === 'string' ? /([\w./-]+\.[cm]?[jt]s)\b/.exec(m.pkg.scripts.start)?.[1] : '';
      const entry = (said && find(path.posix.normalize(path.posix.join(m.dir, said)))) || main(m);
      return {
        dir: m.dir,
        name: plain(m.pkg.name, 60) || m.dir || 'The program',
        entry,
        port: entry ? /PORT\s*(?:\|\||\?\?)\s*(\d{2,5})/.exec(text.get(entry))?.[1] || '' : '',
      };
    });
  if (code.some((f) => !programs.some((p) => p.dir === files[f].home)))
    programs.push({ dir: '', name: 'The program', entry: '', port: '' });
  programs.sort((a, b) => (a.dir < b.dir ? -1 : 1));

  const links = [],
    outside = new Map(),
    link = (from, to, why) => {
      if (from && to && from !== to && !links.some((l) => l.from === from && l.to === to && l.why === why))
        links.push({ from, to, why });
    };
  const seen = new Set(); // (links are many: a set, not the search above)
  for (const f of code)
    for (const to of files[f].imports) {
      const k = `${f}\n${to}`;
      if (links.length >= LIMITS.links) cut = true;
      else if (!seen.has(k)) {
        seen.add(k);
        links.push({ from: f, to, why: 'imports' });
      }
    }
  // Over the network: a setting whose address is another program's port, or a host outside.
  const goes = (f, host) => outside.set(host, uniq([...(outside.get(host) || []), f]));
  for (const f of code) {
    for (const k of files[f].settings) {
      if (!urls[k] || /PUBLIC|^BASE|^SITE|^APP_URL/.test(k)) continue;
      let u;
      try {
        u = new URL(urls[k]);
      } catch {
        continue;
      }
      if (/^(?:127\.0\.0\.1|localhost|\[::1\])$/.test(u.hostname)) {
        const p = programs.find((x) => x.port && x.port === u.port);
        if (p && p.dir !== files[f].home) link(f, p.entry, 'calls');
      } else if (!NOT_ASKED.test(u.hostname)) goes(f, u.hostname);
    }
    for (const h of files[f].hosts) goes(f, h);
  }
  for (const w of handed(programs, files, text)) link(w.from, w.to, 'is handed');

  const readme = [...text.keys()].find((f) => /^readme/i.test(f));
  return {
    files,
    programs,
    links,
    outside: [...outside]
      .map(([host, by]) => ({ host, by }))
      .sort((a, b) => b.by.length - a.by.length || (a.host < b.host ? -1 : 1)),
    readme: readme ? text.get(readme).slice(0, 4000) : '',
    cut,
    left,
  };
}

/** Parts a program gives one another as it starts, which no import shows: const store = openStore(); makeServer({ store }). */
function handed(programs, files, text) {
  const found = [];
  for (const { entry } of programs) {
    if (!entry || text.get(entry).length > 200_000) continue;
    const t = bare(text.get(entry)),
      from = {},
      made = {};
    for (const [, names, said] of t.matchAll(/^import \{([^}]{1,2000})\} from ['"](\.[^'"\n]{1,200})['"]/gm)) {
      const at = path.posix.normalize(path.posix.join(dirOf(entry), said)),
        to = files[entry].imports.find((x) => x === at || x.replace(/\.\w+$/, '') === at.replace(/\.\w+$/, ''));
      if (to)
        for (const n of names.split(',')) {
          const as = n
            .trim()
            .split(/\s+as\s+/)
            .at(-1);
          if (/^[\w$]+$/.test(as)) from[as] = to;
        }
    }
    const body = t.replace(/^import .*$/gm, '');
    for (const [, name, maker] of body.matchAll(/\b([A-Za-z_]\w{0,40}) = (?:await |new )?([A-Za-z_]\w{0,60})\(/g))
      if (Object.hasOwn(from, maker) && /^(?:make|open|create|build|new|[A-Z])/.test(maker)) made[name] = from[maker];
    for (const m of body.matchAll(/(?<![.\w])([A-Za-z_]\w{0,60})\(/g)) {
      if (!Object.hasOwn(from, m[1])) continue;
      let i = m.index + m[0].length,
        deep = 1;
      const start = i,
        end = Math.min(body.length, i + 4000);
      while (deep && i < end) {
        if ('({['.includes(body[i])) deep++;
        else if (')}]'.includes(body[i])) deep--;
        i++;
      }
      const words = new Set(body.slice(start, i - 1).match(/(?<![.\w])[A-Za-z_]\w*(?!\w|\s*:)/g) || []);
      for (const [name, to] of Object.entries(made))
        if (to !== from[m[1]] && words.has(name) && !files[from[m[1]]].imports.includes(to))
          found.push({ from: from[m[1]], to });
    }
  }
  return found;
}
