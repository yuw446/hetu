// What in a text tells whose it is, for its owner to judge before a board's file (boardfile.js) or a stack's code (as-code.js) leaves.
const AT = /(?<=[\w.+-])@(?:[\w-]{1,63}\.){1,8}[a-z]{2,24}/i,
  RECORD = /\b(?:invento|garden|erb|todo|pieces):[a-z]{1,20}:[\w-]{1,80}/;
const EMAIL = {
  exec(text) {
    const m = AT.exec(text);
    if (!m) return null;
    const [name] = /[\w.+-]{1,64}$/.exec(text.slice(Math.max(0, m.index - 64), m.index));
    return Object.assign([name + m[0]], { index: m.index - name.length });
  },
};
const esc = (s) => s.replace(/[\\^$.*+?()[\]{}|/]/g, '\\$&');
export const around = (text, at, size) =>
  text
    .slice(Math.max(0, at - 20), at + size + 20)
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 90);

/** The words that tell whose Hetu this is: the start of their address, and the name of the site. */
function ownWords(email, base) {
  let host = '';
  try {
    host = new URL(base).hostname;
  } catch {}
  const site = /[a-z]/i.test(host) && host.includes('.') ? host.split('.').slice(-2) : [];
  return { domain: site.join('.'), words: [String(email).split('@')[0], site[0]].filter((w) => w && w.length > 2) };
}
/** What tells whose a text is, for its owner to judge before it leaves: [[pattern, what it is]]. */
export function whoseWords(email, base) {
  const own = ownWords(email, base);
  return [
    [new RegExp(esc(email), 'i'), 'your email address'],
    own.domain && [new RegExp(`\\b${esc(own.domain)}\\b`, 'i'), 'your site’s address'],
    ...own.words.map((w) => [new RegExp(`(?<![\\p{L}\\p{N}])${esc(w)}(?![\\p{L}\\p{N}])`, 'iu'), 'your name']),
    [EMAIL, 'an email address'],
    [RECORD, 'a link to something in an app'],
  ].filter(Boolean);
}

/** Where a text has any of those: [{ what, at }], each place once. */
export function looksIn(text, whose) {
  const looks = [];
  for (const [re, what] of whose) {
    const m = re.exec(text),
      at = m && around(text, m.index, m[0].length);
    if (m && !looks.some((x) => x.at === at)) looks.push({ what, at });
  }
  return looks;
}
