// What a custom card may do with a note that's plugged into it (made.js): tick a box in it, and say where Hetu draws one of its pictures.
// Both name a line of the text the card was given. Only text here, so nothing needs a page.
import { FILE_URL, parts } from './markdown.js';

const BOX = /^(\s*(?:[-*+]|\d{1,9}[.)])\s+\[)([ xX])(?=\](?:\s|$))/,
  FENCE = /^\s{0,3}(`{3,}|~{3,})/;
/** The lines, with those inside a code block as null: a box there is only an example of one. */
function outside(lines) {
  let open = '';
  return lines.map((line) => {
    const f = FENCE.exec(line)?.[1];
    if (open) {
      if (f && f[0] === open[0] && f.length >= open.length) open = '';
      return null;
    }
    if (f) {
      open = f;
      return null;
    }
    return line;
  });
}
/** A text as it is but for its ticks, to tell whether anything else in it changed. */
export function unticked(text) {
  const lines = text.split('\n'),
    out = outside(lines);
  return lines.map((l, i) => (out[i] === null ? l : l.replace(BOX, '$1 '))).join('\n');
}

/**
 * A note's text with one box ticked, or not. seen: the text as the card was given it, which begins with the note's own (patch.js, texts) and
 * goes on with what the note passes along. body: the note as it is now. line: counted from 0 in seen.
 * Answers { body }, { same: true } when it's so already, { changed: true } when more than ticks changed since, or { no: why }.
 */
export function tickIn(seen, body, line, on) {
  const text = String(body).replace(/\r\n?/g, '\n'),
    own = text.trim(),
    now = unticked(own),
    had = unticked(String(seen));
  if (!own || (had !== now && !had.startsWith(`${now}\n\n`))) return { changed: true };
  if (!Number.isInteger(line) || line < 0 || line >= own.split('\n').length)
    return { no: 'That line isn’t in the note itself.' };
  const at = line + text.slice(0, text.length - text.trimStart().length).split('\n').length - 1,
    lines = text.split('\n'),
    box = BOX.exec(outside(lines)[at] ?? '');
  if (!box) return { no: 'There’s no tick box on that line.' };
  if ((box[2] !== ' ') === on) return { same: true };
  lines[at] = `${box[1]}${on ? 'x' : ' '}${lines[at].slice(box[0].length)}`;
  return { body: lines.join('\n') };
}

/** The lines of a note's own text that have a tick box, in order: { line, on }. A line is counted as tickIn does. */
export const boxesIn = (body) =>
  outside(String(body).replace(/\r\n?/g, '\n').trim().split('\n')).flatMap((l, line) => {
    const b = BOX.exec(l ?? '');
    return b ? [{ line, on: b[2] !== ' ' }] : [];
  });

/** A [[link]]'s text: { title, v }, where v is the version it's kept on ([[Title@v3]]), or 0 when it follows the note. */
export const linkIn = (text) => {
  const m = /^(.*\S)@v(\d{1,6})$/.exec(String(text).trim());
  return m && Number(m[2]) ? { title: m[1], v: Number(m[2]) } : { title: String(text).trim(), v: 0 };
};
/** A note's text with its links to a title, those on version from (0: that follow it), put on version to. What's in code stays. */
export function keepLinks(body, title, from, to) {
  const lines = String(body).replace(/\r\n?/g, '\n').split('\n'),
    out = outside(lines),
    same = (a, b) =>
      a.normalize('NFKC').replace(/\s+/g, ' ').trim().toLowerCase() ===
      b.normalize('NFKC').replace(/\s+/g, ' ').trim().toLowerCase();
  return lines
    .map((l, i) =>
      out[i] === null
        ? l
        : l.replace(/(`+)(?!`).*?[^`]\1(?!`)|\[\[([^[\]\n]{1,300})\]\]/g, (all, code, text) => {
            if (code) return all;
            const x = linkIn(text);
            return x.v === from && same(x.title, title) ? `[[${x.title}${to ? `@v${to}` : ''}]]` : all;
          }),
    )
    .join('\n');
}

/** The same for its links to a card on a board, by address: was gives way to now. */
export function keepAddress(body, was, now) {
  const lines = String(body).replace(/\r\n?/g, '\n').split('\n'),
    out = outside(lines);
  return lines
    .map((l, i) =>
      out[i] === null
        ? l
        : l.replace(/(`+)(?!`).*?[^`]\1(?!`)|\]\((https?:[^\s()]+)\)/g, (all, code, url) =>
            !code && url === was ? `](${now})` : all,
          ),
    )
    .join('\n');
}

/** The picture on a line of a note: { name, url }, or null. */
export function pictureOn(text, line) {
  const said = Number.isInteger(line) ? String(text).split('\n')[line] : undefined;
  const f =
    said === undefined ? null : parts(said.trim()).find((x) => x.is === 'file' && x.shown && FILE_URL.test(x.href));
  return f ? { name: f.name, url: f.href.split('#')[0] } : null;
}

/** Whether someone just pressed in this card's frame. For the browser, a press anywhere on the page or in any frame counts for a few seconds,
 *  so the frame also has to be where the focus is, which a press in it brings. Code that ticks by itself has neither. */
export const pressedIn = (frame, doc = document, nav = navigator) =>
  !!frame && doc.activeElement === frame && (!nav.userActivation || nav.userActivation.isActive);

/** The tags in a line of text, between commas. */
export const tagsFrom = (s) => [
  ...new Set(
    String(s)
      .split(',')
      .map((t) => t.trim())
      .filter(Boolean),
  ),
];
