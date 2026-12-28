// How an agent sets up an API call card (made-settings.js), and what it reads of one (made-showing.js). It can ask by setting one up; only Fran lets the request out, on the
// card (src/agents/ai-api.js). An answer is never told: an agent sees which parts have an outlet, and how many more there are.
import {
  DOES,
  HEADS,
  LIMITS,
  apiFields,
  blanksOf,
  inletsFor,
  readAt,
  readHeads,
  wrongSetup,
} from '../../desk/cards/api-rules.js';

const WORDS = { read: 'GET', send: 'POST', change: 'PUT', change_part: 'PATCH', delete: 'DELETE' },
  MAY = ['does', 'address', 'sends', 'headers', 'key', 'takes', 'outlets'];
const word = (does) => Object.keys(WORDS).find((k) => WORDS[k] === does);

/** The card's own fields from what an agent gave, over those it has (was): { set }, or { why } they can't be. */
export function callFrom(given, was = {}) {
  if (!given || typeof given !== 'object' || Array.isArray(given))
    return { why: 'call is an object, like { "address": "api.example.com/now?city={{city: Boston}}" }.' };
  const odd = Object.keys(given).find((k) => !MAY.includes(k));
  if (odd) return { why: `call has no ${odd.slice(0, 40)}. It has: ${MAY.join(', ')}.` };
  const p = { does: 'GET', ...apiFields(was) };
  if (given.does !== undefined) {
    if (!Object.hasOwn(WORDS, String(given.does))) return { why: `does is one of: ${Object.keys(WORDS).join(', ')}.` };
    p.does = WORDS[given.does];
  }
  if (given.address !== undefined) p.at = String(given.address).trim();
  if (given.sends !== undefined)
    p.sends = typeof given.sends === 'string' ? given.sends : JSON.stringify(given.sends, null, 2);
  if (p.sends?.length > LIMITS.body) return { why: `sends has at most ${LIMITS.body} characters.` };
  if (given.key !== undefined) p.keyed = given.key === true;
  if (given.headers !== undefined) {
    const r = readHeads(
      Object.entries(given.headers || {})
        .map(([k, v]) => `${k}: ${v}`)
        .join('\n'),
    );
    if (r.error)
      return { why: `${r.error} The ones there are: ${HEADS.join(', ')}. A key goes in by itself, with key: true.` };
    p.heads = r.heads;
  }
  const no = wrongSetup(p);
  if (no) return { why: no };
  p.blanks = inletsFor(p);
  if (given.takes !== undefined)
    p.fills = Object.entries(given.takes || {}).map(([name, is]) =>
      Array.isArray(is) ? { name, is: 'one', of: is.map(String) } : { name, is },
    );
  if (given.outlets !== undefined)
    p.picks = (Array.isArray(given.outlets) ? given.outlets : []).map((o, i) => ({
      port: `p${i + 1}`,
      name: o?.name,
      path: o?.path,
    }));
  const safe = apiFields(p);
  if (given.takes !== undefined && (safe.fills?.length || 0) !== p.fills.length)
    return { why: 'takes names placeholders of this card, each "number" or a list of up to 20 texts.' };
  if (given.outlets !== undefined && (safe.picks?.length || 0) !== p.picks.length)
    return { why: `outlets is a list of at most ${LIMITS.picks} of { name, path }, the path like ["now", "temp"].` };
  // Whatever it had and has no more has to go from the card too.
  return {
    set: Object.fromEntries(
      ['does', 'at', 'sends', 'blanks', 'fills', 'heads', 'keyed', 'picks'].map((k) => [k, safe[k]]),
    ),
  };
}

/** What an agent reads of one: api as the server has it (apiState). The address without what fills it, since that can be theirs. */
export function callTold(p, api) {
  return {
    does: word(p.does) || 'read',
    site: readAt(p.at).host || '',
    placeholders: blanksOf(p).map((b) => b.name),
    outlets: (p.picks || []).map((k) => k.name),
    ...(api?.parts ? { more_parts: Math.max(0, api.parts.length - (p.picks?.length || 0)) } : {}),
    ...(p.keyed ? { key: true } : {}),
    allowed: !!api?.yes,
    changes_things: !!DOES[p.does]?.changes,
  };
}
