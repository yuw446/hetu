// The sealed page a repository's own file runs in (desk/repos/repo-code.js opens it). A repository is a stranger's, so:
// - its code runs only in a worker, never in this page, so code that never ends can be stopped from here;
// - this page holds the time, takes one answer of a limited size, and ends the worker either way. One worker at a time;
// - the page has no origin, and its policy, which the worker gets too, reaches no address. Only this page may start a worker:
//   the policy of custom cards (made.js) stays as it is.
// What it can't limit is memory: in those two seconds code can fill gigabytes, and the browser may end the page for it.
// It's the same page for everyone and holds nothing: the desk hands it the files over a channel.
import crypto from 'node:crypto';
import fs from 'node:fs';
import zlib from 'node:zlib';

const LIB = zlib.gunzipSync(fs.readFileSync(new URL('../../desk/libs/apart.js.gz', import.meta.url))).toString('utf8');

/** In the worker. job: { files: [{ file, text, imports }], fn, args }, the first file being the one that's asked. */
const work = () => {
  const MOST = 40,
    LONG = 1500,
    { plain } = self.__libs.apart,
    tell = self.postMessage.bind(self);
  const say = (v, deep = 0) => {
    if (v === null || v === undefined || v === '') return '–';
    if (typeof v === 'string') return v;
    if (typeof v === 'function') return 'a function';
    if (typeof v !== 'object') return String(v);
    if (v instanceof Date) return String(v);
    const list = v instanceof Map ? [...v] : v instanceof Set ? [...v] : v;
    if (deep > 1) return (JSON.stringify(list) ?? String(list)).slice(0, LONG);
    if (Array.isArray(list))
      return (
        list
          .slice(0, 100)
          .map((x) => (x && typeof x === 'object' ? (JSON.stringify(x) ?? String(x)) : say(x, deep + 1)))
          .join(', ') || '–'
      );
    return (
      Object.entries(list)
        .slice(0, MOST)
        .filter(([, x]) => x !== null && x !== undefined)
        .map(([k, x]) => `${k} ${say(x, deep + 1)}`)
        .join(', ') || '–'
    );
  };
  self.onmessage = async ({ data: { files, fn, args } }) => {
    self.onmessage = null;
    let answer;
    try {
      const by = new Map(files.map((f) => [f.file, f])),
        done = new Map();
      // As Node does it: a file that's still being read gives what it has so far, so files may import each other.
      const load = (name) => {
        if (done.has(name)) return done.get(name).exports;
        const f = by.get(name),
          module = { exports: {} },
          to = new Map(f.imports);
        done.set(name, module);
        new Function('require', 'module', 'exports', `${plain(f.text)}\n//# sourceURL=${encodeURI(name)}`)(
          (said) => load(to.get(said)),
          module,
          module.exports,
        );
        return module.exports;
      };
      const does = load(files[0].file)[fn];
      if (typeof does !== 'function') throw new Error(`There’s no ${fn} in it.`);
      const v = await does(...args),
        many =
          v &&
          typeof v === 'object' &&
          !Array.isArray(v) &&
          !(v instanceof Date) &&
          !(v instanceof Map) &&
          !(v instanceof Set);
      answer = {
        rows: (many ? Object.entries(v).slice(0, MOST) : [['', v]]).map(([k, x]) => [
          String(k).slice(0, 80),
          say(x).slice(0, LONG),
        ]),
      };
    } catch (e) {
      answer = { error: String(e?.message ?? e).slice(0, 500) };
    }
    tell(JSON.stringify(answer));
  };
};

/** In the page. Both of these go in as text. */
const page = (lib, work) => {
  const { port1: wire, port2: far } = new MessageChannel(),
    MOST = 200_000;
  let worker = null,
    timer = 0;
  const stop = () => {
    clearTimeout(timer);
    if (worker) {
      worker.onmessage = worker.onerror = null;
      worker.terminate();
      worker = null;
    }
  };
  wire.onmessage = ({ data }) => {
    stop();
    if (!data?.job) return;
    const { n, job, ms } = data,
      end = (answer) => {
        stop();
        wire.postMessage({ n, ...answer });
      };
    try {
      const at = URL.createObjectURL(new Blob([lib, '\n;(', work, ')();'], { type: 'text/javascript' }));
      worker = new Worker(at);
      URL.revokeObjectURL(at);
      timer = setTimeout(() => end({ late: true }), Math.min(Number(ms) || 0, 5000));
      worker.onmessage = ({ data: said }) =>
        end(typeof said === 'string' && said.length <= MOST ? { said } : { failed: true });
      worker.onerror = (e) => {
        e.preventDefault();
        end({ failed: true });
      };
      worker.postMessage(job);
    } catch {
      end({ failed: true });
    }
  };
  parent.postMessage({ hetu: 'code-run' }, '*', [far]);
};

const safe = (s) =>
  JSON.stringify(s)
    .replace(/</g, '\\u003c')
    .replace(/\u2028|\u2029/g, (c) => `\\u${c.charCodeAt(0).toString(16)}`);
const SCRIPT = `(${page})(${safe(`var window=self;${LIB}`)},${safe(String(work))})`;
export const RUN_PAGE = `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Sealed</title></head><body><script>${SCRIPT}</script></body></html>`;
/** Its address changes with it, so a browser may keep it. */
export const RUN_PATH = `/desk/code-run/${crypto.createHash('sha256').update(RUN_PAGE).digest('hex').slice(0, 12)}`;
export const RUN_HEADERS = {
  'Content-Type': 'text/html; charset=utf-8',
  'Cache-Control': 'private, max-age=31536000, immutable',
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer',
  'X-DNS-Prefetch-Control': 'off',
  // The one script here is named by its hash. unsafe-eval is for the worker, which has no other way to run text.
  'Content-Security-Policy': `sandbox allow-scripts; default-src 'none'; script-src 'sha256-${crypto.createHash('sha256').update(SCRIPT).digest('base64')}' 'unsafe-eval'; worker-src blob:; connect-src 'none'; frame-src 'none'; form-action 'none'; base-uri 'none'; frame-ancestors 'self'`,
  'Connection-Allowlist': '()',
};
