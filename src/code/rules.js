// What of Hetu's code an agent may read (pack.js): which files, what a file mustn't hold, and what is blanked in a line. It names nothing private itself, so it
// can be in any copy of Hetu, and what makes a copy for others can go by HIDDEN too.

/** The folders and pages that may go in. What isn't named here stays out, so a new folder at the top does until someone adds it. */
const IN = [
  'src/',
  'test/',
  'auth/src/',
  'auth/desk/',
  'auth/home/',
  'auth/libs/',
  'auth/test/',
  'auth/test-browser/',
  'auth/client/',
  'auth/client-front/',
  'auth/client-go/',
  'auth/client-mac/',
  'auth/client-room/',
  'pieces/src/',
  'pieces/test/',
  'CLAUDE.md',
  'README.md',
  'package.json',
  'eslint.config.js',
  'auth/README.md',
  'auth/package.json',
  'auth/client-files/README.md',
  'pieces/README.md',
  'pieces/package.json',
];
/** Out all the same: other people's packed code, and boards, which are what's on a desk and not code. */
const OUT = [/^auth\/src\/libs\//, /\.hetu\.json$/, /(?:^|\/)package-lock\.json$/, /(?:^|\/)\./];
const KINDS = /\.(?:js|mjs|cjs|jsx|css|html|md|json|go|mod|swift|c|h|m|py|sh|plist|svg|pd|txt)$/;
export const MOST = 300_000; // bytes of a file

export const mayRead = (file) =>
  IN.some((x) => (x.endsWith('/') ? file.startsWith(x) : file === x)) &&
  KINDS.test(file) &&
  !OUT.some((x) => x.test(file));

/** What a key looks like. A file with one is left out whole. `but`: made up, for tests. */
export const KEY = {
  what: 'something that looks like a key',
  like: /AIza[\w-]{30}|sk-ant-[\w-]{12}|\bsk-[A-Za-z0-9]{30}|\bgh[pousr]_[A-Za-z0-9]{30}|github_pat_\w{40}|xox[abp]-[\w-]{10}|AKIA[0-9A-Z]{16}|-----BEGIN [A-Z ]*PRIVATE KEY-----\s*\w|\bapi-[A-F0-9]{32}|\b\d{10,}-[a-z0-9]{32}\.apps\.googleusercontent/,
  but: /sk-ant-(?:api03-not-a-real-key|api03-abcdefghijklmnop|0123456789abcdef|visitor-key-0000|secret-0123456789|env-0123456789|of-the-server)/,
};
const PART = '(?:25[0-5]|2[0-4]\\d|1?\\d?\\d)';
/** Addresses that are nobody's: this computer, a home's network, examples (RFC 5737), whole networks, public name servers, example.com's, and what's likelier the path of an icon (1.6.8.8). */
const NOBODYS =
  /^(?:0|1|10|127|255|22[4-9]|23\d|24\d|169\.254|192\.168|172\.(?:1[6-9]|2\d|3[01])|192\.0\.[02]|198\.(?:1[89]|51\.100)|203\.0\.113|8\.8\.[48]|9\.9\.9|93\.184\.\d+)\.|\.0\.0$/;
/** Blanked in the line it's in, so that the numbers of the lines stay right. */
export const HIDDEN = [
  {
    what: 'a server’s or computer’s address',
    like: new RegExp(`(?<![\\w.-])${PART}(?:\\.${PART}){3}(?![\\w-]|\\.\\d)`),
    but: NOBODYS,
  },
  { what: 'a private network', like: /\b(?:[\w-]+\.)+ts\.net\b/ },
  {
    what: 'a person’s address',
    like: /[\w.+-]+@(?:gmail|googlemail|icloud|me|hotmail|outlook|yahoo|proton)\.(?:com|me)\b/i,
    but: /^(?:jonpinhorn\.typedesign|M8ch88l|other|someone|you)@/,
  },
];
const all = ({ like }) => new RegExp(like.source, `g${like.flags}`);

/** Whether there's a key in it that isn't a made-up one. */
export const hasKey = (text) =>
  [...text.matchAll(all(KEY))].some((m) => !KEY.but.test(text.slice(m.index, m.index + 60)));
/** The text with what's private blanked. */
export const blanked = (text) =>
  HIDDEN.reduce((t, h) => t.replace(all(h), (x) => (h.but?.test(x) ? x : '[left out]')), text);
