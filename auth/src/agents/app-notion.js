// What of a change in Notion reaches further than the page, so that Fran is asked each time (app-checked.js, weighs). Two things do: naming a person, who is
// told of it, and an address outside Notion that is loaded when the page is seen, since that site gets the address with whatever is written in it.
//
// - Notion's own markup is read by what is known to do neither (PLAIN, harmless). Any other tag, picture, embed or mail weighs, and so does what can't be read.
// - A link may pass: someone has to press it.
// - A small edit is judged by the page it makes: one sign can turn a link that's there already into a picture, or change what a picture's address says.
//   So the page is read first. Without it, or when the text to replace isn't there just once, it weighs.
// - A tag for a page that is there already may move it here, where others see it. It weighs, unless this page had it before.
// - A page's properties don't say what kind they are. So there a bare id weighs, which may be a person's, and any address outside Notion, which may be a file's.
//   A relation can be written as links to the pages.
//
// Notion's markup and its fields are as Notion described them on Dec 26, 2026 (notion://docs/notion-flavored-markdown-spec).
import { clean } from './app-net.js';

export const HOSTS = ['notion.so', 'notion.com', 'notion.site'];
const SOMEONE = /(?:user|agent|group):[\\/]|<mention-(?:user|agent)|space_permission_group/gi,
  MOST = 500; // pieces that are looked at: more than that weighs
/** Tags that only lay out words. */
const PLAIN = new Set(
  'b i s u span date br p h1 h2 h3 h4 quote toggle li ul ol columns column tabs tab callout todo equation table-of-contents table colgroup col tr th td'.split(
    ' ',
  ),
);
/** Tags that name a page or a database there is: written on a page, they may bring it in from elsewhere, for others to see. */
const BRINGS = /^<(?:page|database)\b/i;
/** One of those with an address for its name. */
const NAMED = /<(?:page|database)\b[^<>]*>(?=[^<]*(?:\/\/|notion\.(?:so|com|site)))[^<]*/iy;
const TAG = /<([a-z][a-z0-9-]*)((?:\s+[a-z-]+(?:="[^"<>]*")?)*)\s*\/?>/iy,
  CLOSED = /<\/[a-z][a-z0-9-]*>/iy,
  LINK = /<https?:\/\/[^\s<>]*>/iy,
  PICTURE = /!\[[^[\]\n]*\]\(([^\s()<>]*)\)/y,
  MARK = /!\[|\[\^|<(?=[a-z/!?])/gi;

/** Whether an address is Notion's own, and not one by which Notion fetches from somewhere else. */
export function inNotion(v) {
  if (/[\s\\]/.test(v)) return false;
  let u = null;
  try {
    u = new URL(v);
  } catch {
    return false;
  }
  return (
    u.protocol === 'https:' &&
    !u.port &&
    !u.username &&
    !u.password &&
    HOSTS.some((h) => u.hostname === h || u.hostname.endsWith(`.${h}`)) &&
    !/https?:|https?%|\/\/|%2f|\/image\//i.test(u.pathname + u.search + u.hash)
  );
}
const at = (re, text, i) => {
  re.lastIndex = i;
  return re.exec(text);
};
const quiet = (value) => !/[\\/]{2}|:[\\/]|[&\\]/.test(value);
/** Whether a tag, as TAG reads it, does neither. */
function harmless([, tag, all]) {
  const name = tag.toLowerCase(),
    has = [...all.matchAll(/([a-z-]+)(?:="([^"]*)")?/gi)].map(([, k, v = '']) => [k.toLowerCase(), v]),
    urls = has.filter(([k]) => /url|source|href/.test(k)),
    rest = has.filter((x) => !urls.includes(x)).every(([, v]) => quiet(v));
  if (name === 'mention')
    return (
      rest &&
      urls.length === 1 &&
      urls[0][0] === 'url' &&
      (inNotion(urls[0][1]) || /^collection:\/\/[0-9a-f-]{32,36}$/i.test(urls[0][1]))
    );
  // A new page inside this one: nothing on it says which, or it may be one that's there already.
  if (name === 'page' || name === 'database')
    return rest && has.every(([k]) => ['color', 'icon', 'inline'].includes(k));
  return rest && !urls.length && PLAIN.has(name);
}

/** The pieces of a text that weigh, each as it stands there. */
export function piecesOf(raw) {
  const text = clean(raw, Infinity, true),
    out = [];
  for (const { index: i, 0: mark } of text.matchAll(MARK)) {
    let its = null;
    if (mark === '![') {
      its = at(PICTURE, text, i);
      if (its && inNotion(its[1])) continue;
    } else if (mark === '<') {
      if (at(CLOSED, text, i) || at(LINK, text, i)) continue;
      its = at(TAG, text, i);
      const named = at(NAMED, text, i);
      if (its && harmless(its) && !named) continue;
      its = named ?? its;
    }
    // One that can't be read to its end counts with all that follows in its paragraph.
    const end = text.indexOf('\n\n', i);
    out.push(its ? its[0] : text.slice(i, end < 0 ? undefined : end));
    if (out.length > MOST) break;
  }
  return out;
}
const names = (text) => (clean(text, Infinity, true).match(SOMEONE) ?? []).length,
  weighty = (text) => names(text) > 0 || piecesOf(text).length > 0;

/** Whether a page's properties, by name, hold something that may be a person or a file from elsewhere. */
function inValues(values = {}) {
  return Object.values(values)
    .flat()
    .filter((v) => typeof v === 'string')
    .some((v) => {
      const rest = clean(v, Infinity, true).replace(/https:\/\/[^\s"'<>()[\],\\]+/gi, (x) => (inNotion(x) ? '' : x));
      return weighty(v) || /[\\/]{2}|https?:|\\u|file_upload/i.test(rest) || /(?:[0-9a-f]-?){32}/i.test(rest);
    });
}
/** The page after its edits, or null when that can't be told. */
function edited(page, updates) {
  let now = page;
  for (const { old_str: old, new_str: next, replace_all_matches: all } of updates) {
    const bits = old && typeof next === 'string' ? now.split(old) : [];
    if (bits.length < 2 || (bits.length > 2 && !all)) return null;
    now = bits.join(next);
  }
  return now;
}
/** What a page has now that weighs and that it didn't have before. */
function added(before, after) {
  const had = piecesOf(before),
    has = piecesOf(after);
  if (Math.max(had.length, has.length) > MOST || names(after) > names(before)) return true;
  return has.some((x) => {
    const i = had.indexOf(x);
    if (i >= 0) had.splice(i, 1);
    return i < 0;
  });
}

/** For new pages. */
export const newPagesWeigh = ({ pages }) =>
  pages.some((p) => inValues(p.properties) || weighty(p.content ?? '') || weighty(p.icon ?? ''));
/** For a change of a page. page: its text as it is now, whole, or '' when that isn't known. */
export function editWeighs({ properties, content, new_str: whole, content_updates: updates }, page = '') {
  if (inValues(properties) || weighty(content ?? '')) return true;
  // The pages inside have to be named again: those that are there already may be.
  const more = (text) => names(text) > 0 || piecesOf(text).some((x) => !BRINGS.test(x));
  if (whole !== undefined && (more(whole) || added(page, whole))) return true;
  if (!updates) return false;
  if (!page || updates.some((x) => more(x.new_str ?? ''))) return true;
  const after = edited(page, updates);
  return after === null || added(page, after);
}
