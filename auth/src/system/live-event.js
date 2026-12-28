// Something that happened in a live job, as the computer said it: cut to size and cleaned before anything here sees it (clients.js).

const MOST_CHOICES = 300;
/** Without the characters that don't show, such as those that turn the direction of what follows. */
const plain = (s) => s.replace(/[\p{Cc}\p{Cf}]+/gu, ' ').trim();
const word = (v, most) => (typeof v === 'string' ? plain(v.slice(0, 4 * most)).slice(0, most) : '');
/** Words that keep their lines. */
const words = (v, most) =>
  typeof v === 'string'
    ? v
        .slice(0, 4 * most)
        .split(/\r\n?|\n/)
        .map(plain)
        .join('\n')
        .replace(/\n{3,}/g, '\n\n')
        .trim()
        .slice(0, most)
    : '';
/** A piece of a page's own text, with its lines and indents, but without what doesn't show. */
const piece = (v, most) =>
  typeof v === 'string'
    ? v
        .slice(0, 2 * most)
        .replace(/\r\n?/g, '\n')
        .replace(/(?![\n\t\u200c\u200d])[\p{Cc}\p{Cf}]/gu, '')
        .slice(0, most)
        .toWellFormed()
    : '';
/** A piece of a picture, in base64. */
const bytes = (v, most) => (typeof v === 'string' && v.length <= most && /^[A-Za-z0-9+/]*={0,2}$/.test(v) ? v : '');
const whole = (v, least) => (Number.isSafeInteger(v) && v >= least ? v : least);

/** { kind, text, on, host, why }, and of what a page asks (../client/CONTRACT.md, "A browser") also n, first, choices and at. */
export function eventOf(e) {
  const asks = e.kind === 'ask',
    is = {
      kind: word(e.kind, 20),
      text: asks
        ? words(e.text, 1000)
        : ['copied', 'taken', 'read'].includes(e.kind)
          ? piece(e.text, 20_000)
          : e.kind === 'pictured'
            ? bytes(e.text, 48_000)
            : word(e.text, 2000),
      on: e.on === true,
      host: word(e.host, 253),
      why: word(e.why, 40),
    };
  if (['asked', 'copied', 'taken', 'read', 'pictured'].includes(e.kind)) is.n = whole(e.n, 0);
  if (asks)
    Object.assign(is, {
      n: whole(e.n, 0),
      first: word(e.first, 2000),
      choices: (Array.isArray(e.choices) ? e.choices : [])
        .slice(0, MOST_CHOICES)
        .map((c) => ({ text: word(c?.text, 200), ...(c?.no === true ? { no: true } : {}) })),
      at: whole(e.at ?? 0, -1), // Go leaves a 0 out
    });
  return is;
}
