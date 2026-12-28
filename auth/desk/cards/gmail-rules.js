// Which emails a Gmail card writes, from its words, the guests and their links. No page in here, only the rules, so the card
// (gmail.js), the server (src/cards/gmail.js) and the tests run the same ones.
export const MAX_MAILS = 200,
  AT_ONCE = 20; // guests of one card, and drafts in one request
export const FIELDS = { subject: 200, words: 10_000, guests: 24_000 };
export const FIRST = {
  subject: 'You’re invited, {name}',
  words: 'Hi {name},\n\nI’d love to see you there. Everything is on your own page:\n{link}',
  guests: '',
};

/** Text cut between two characters, without characters that hide, or turn the direction of what follows. */
export const plain = (s, most) =>
  String(s ?? '')
    .replace(/\r\n?/g, '\n')
    .replace(/[\u0000-\u0009\u000b-\u001f\u007f\u202a-\u202e\u2066-\u2069]/g, '')
    .slice(0, most)
    .replace(/[\ud800-\udbff]$/, '')
    .toWellFormed();
export const oneLine = (s, most) => plain(String(s ?? '').replace(/\s+/g, ' '), most).trim();
/** One plain address, and nothing that could name a second one or start another line of the email's head. */
export const isMail = (s) =>
  typeof s === 'string' &&
  s.length <= 254 &&
  /^[^\s@<>()[\],;:"\\\u0000-\u001f\u007f]{1,64}@[a-z0-9](?:[a-z0-9-]*[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]*[a-z0-9])?)+$/i.test(
    s,
  );

const listOf = (text) => {
  try {
    const all = JSON.parse(text);
    return Array.isArray(all) ? all.filter((r) => r && typeof r === 'object') : [];
  } catch {
    return [];
  }
};
const pick = (row, names) => {
  const k = Object.keys(row).find((x) => names.test(x.trim()));
  return typeof row[k] === 'string' ? row[k].trim() : '';
};
/** The rows of a Records card: { key, name, to }. It reads the columns Name (or Guest) and Email (or Mail, Address with an @ in it). */
export const rowGuests = (text) =>
  listOf(text)
    .map((r, i) => ({
      key: `row:${String(r.id ?? i).slice(0, 40)}`,
      name: oneLine(pick(r, /^(name|guest)$/i), 60),
      to: pick(r, /^(e-?mail|mail)( address)?$/i),
    }))
    .filter((g) => g.name || g.to);
/** Guests typed one to a line, with the address last: "Bao bao@example.com", "Bao <bao@example.com>". */
export const typedGuests = (text) =>
  String(text ?? '')
    .split('\n')
    .map((l) => oneLine(l, 400))
    .filter(Boolean)
    .map((l) => {
      const [, name, to] = /^(.*?)[\s,;:<]*([^\s<>,;:]+@[^\s<>,;:]+)>?$/.exec(l) || [null, l, ''];
      return { key: `mail:${(to || name).toLowerCase()}`.slice(0, 100), name: oneLine(name, 60), to };
    });
/** The links an Invite page card gives out. One guest's link is found by the row both came from, or else by the name. One with no name is everyone's. */
function linkFor(links, g) {
  const id = g.key.startsWith('row:') ? g.key.slice(4) : '',
    same = links.filter((l) => oneLine(l.Name, 60).toLowerCase() === g.name.toLowerCase());
  const found =
    links.find((l) => id && String(l.id) === id) ||
    (g.name && same.length === 1 ? same[0] : null) ||
    (links.length === 1 && !links[0].Name ? links[0] : null);
  return /^https?:\/\/\S+$/.test(found?.Link || '') ? found.Link : '';
}
/** Every email as it will be: { key, name, to, subject, text, no }. no: why there can't be a draft for this one, or ''. links: null when nothing is plugged in there. */
export function mailsOf({ subject, words, guests, links = null }) {
  const all = links === null ? [] : listOf(links),
    seen = new Set(),
    once = new Set();
  return guests
    .filter((g) => !once.has(g.key) && once.add(g.key))
    .slice(0, MAX_MAILS)
    .map((g) => {
      const link = linkFor(all, g),
        wants = links !== null || /\{link\}/.test(subject + words),
        again = seen.has(g.to.toLowerCase()),
        put = (s) => s.replace(/\{(name|link)\}/g, (_, k) => (k === 'name' ? g.name : link));
      if (g.to) seen.add(g.to.toLowerCase());
      const text = put(links !== null && !words.includes('{link}') ? `${words.trimEnd()}\n\n{link}` : words);
      return {
        ...g,
        subject: oneLine(put(subject), FIELDS.subject),
        text: plain(text, FIELDS.words + 500).trim(),
        no: !g.to
          ? 'No email'
          : !isMail(g.to)
            ? 'Not an email address'
            : again
              ? 'Same address as above'
              : !g.name && /\{name\}/.test(subject + words)
                ? 'No name'
                : wants && !link
                  ? 'No link yet'
                  : '',
      };
    });
}
/** What tells whether a draft is still the same as the card's email. */
export const signOf = (m) => JSON.stringify([m.to, m.subject, m.text]);
