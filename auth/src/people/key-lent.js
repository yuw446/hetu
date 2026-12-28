// The keys of Settings as API call cards use them (../cards/api-calls.js): by the site they were saved for, put into a header here on the server. The card never has one.
//
// Some services repeat a request in their answer, key and all. hidden() takes a key out of such an answer: as it is, percent-encoded, escaped as in JSON, or in base64,
// also with other words around it. It's a net and not a promise, so what a card with a key was answered stays private all the same (cards/private.js).
const plain = (s) => s.replace(/[\\^$.*+?()[\]{}|/-]/g, '\\$&');
/** One character in any of the ways an answer may write it. */
function ways(c) {
  const code = c.charCodeAt(0).toString(16).padStart(2, '0'),
    any = [...code].map((x) => (/[a-f]/.test(x) ? `[${x}${x.toUpperCase()}]` : x)).join('');
  return `(?:\\\\?${plain(c)}|%${any}|\\\\u00${any})`;
}
/** The part of a key's base64 that's the same whatever goes before and after it, for each of the three places it can start at. */
const coded = (key) =>
  [0, 1, 2]
    .map((n) => {
      const all = Buffer.concat([Buffer.alloc(n), Buffer.from(key)])
          .toString('base64')
          .replace(/=+$/, ''),
        first = Math.ceil((n * 4) / 3),
        whole = Math.floor(((n + key.length) * 8) / 6);
      return all.slice(first, whole);
    })
    .filter((s) => s.length >= 8);
export function hidden(text, key) {
  if (!key) return text;
  const forms = [[...key].map(ways).join('')];
  for (const s of coded(key))
    forms.push([...s].map((c) => (c === '+' ? '(?:\\+|-|%2[bB])' : c === '/' ? '(?:\\\\?\\/|_|%2[fF])' : c)).join(''));
  return text.replace(new RegExp(forms.join('|'), 'g'), '[key]');
}

/** The parts of makeKeys (keys.js) it needs come in: all(email), its rows. */
export function lentOut({ all, who, open, take, carrying, overLimit, counted }) {
  /** The key a person saved for a host: { id, name, ends, no: why such a card can't use it }, or null. GitHub's token is only for reading there, and a key that travels in the address would show. */
  function forHost(email, host) {
    const mine = all(email).filter((r) => r.host === host && r.service !== 'github'),
      r = mine.findLast((x) => x.how !== 'query') || mine.at(-1);
    if (!r) return null;
    const no =
      r.how === 'query'
        ? `The ${r.name} key goes in the address, where it would show. An API call card can’t use it.`
        : open(r) === null
          ? `Add the ${r.name} key again in Settings.`
          : '';
    return { id: r.id, name: r.name, ends: r.ends, no };
  }
  /** That key put into the headers of a request, for a card whose yes covers it (id): { headers, hide, over(status) }, or { no }. hide(text): an answer without the key in it. */
  function lend(email, host, id, card, headers) {
    const k = forHost(email, host),
      e = who(email);
    if (!k || k.id !== id || k.no) return { no: k?.no || `There’s no key for ${host} in Settings any more.` };
    const over = overLimit(`${e} ${id}`);
    if (over) return { no: over };
    const { no, row, key } = take(e, { id }, { card });
    if (no || !key) return { no: no || `Add the ${k.name} key again in Settings.` };
    return {
      headers: carrying(row, key, '/', headers).headers,
      hide: (text) => hidden(text, key),
      over: (status) => counted(e, id, { card, failed: status && status < 400 ? 0 : 1, refused: status === 401 }),
    };
  }
  return { forHost, lend };
}
