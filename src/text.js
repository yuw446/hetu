// Small text helpers shared by the adapters and the linker.

/** The key two labels share when they mean the same thing: lower case, single spaces, trimmed. */
export const norm = (s) =>
  String(s ?? '')
    .normalize('NFKC')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();

/** Node id for a tag. Tags are shared across apps, so "Light bars" in Invento and in the garden are one node. */
export const tagId = (t) => `tag:${norm(t)}`;
/** Node id for a place (a box's location, for now). Shared across apps like tags. */
export const placeId = (p) => `place:${norm(p)}`;
/** Node id for a web page a thought cites. */
export function urlId(u) {
  try {
    const x = new URL(u);
    x.hash = '';
    return `url:${x.origin.toLowerCase()}${x.pathname.replace(/\/$/, '')}${x.search}`;
  } catch {
    return null;
  }
}

const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** True when `phrase` appears in `text` as whole words, ignoring case. */
export function mentions(text, phrase) {
  if (!text || !phrase) return false;
  return phraseMatcher(phrase)(text);
}

/** A reusable test for `phrase` as whole words: a cheap substring check first, the regex only when that hits. */
export function phraseMatcher(phrase) {
  const lower = String(phrase).toLowerCase();
  const re = new RegExp(`(^|[^\\p{L}\\p{N}])${escapeRe(String(phrase))}($|[^\\p{L}\\p{N}])`, 'iu');
  return (text, textLower = String(text).toLowerCase()) => textLower.includes(lower) && re.test(text);
}

/** Box codes written in a piece of text, like B-001. */
export const boxCodes = (text) => [...String(text ?? '').matchAll(/\b([A-Z][A-Z0-9]{0,3}-\d{3,})\b/g)].map((m) => m[1]);

/** Titles written as [[Title]] in a piece of text. A link kept on a version, [[Title@v3]], is to Title (or to a thing that's really called so). */
export const wikiLinks = (text) =>
  [...String(text ?? '').matchAll(/\[\[([^\[\]\n]{1,300})\]\]/g)]
    .map((m) => m[1].trim())
    .filter(Boolean)
    .flatMap((t) => {
      const to = t.replace(/@v\d{1,6}$/, '');
      return to && to !== t ? [to, t] : [t];
    });
