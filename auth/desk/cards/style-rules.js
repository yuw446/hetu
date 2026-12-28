// What a style is made of, for its card (style.js) and the server (src/cards/styles.js).

/** How many pictures a style holds, and how many of them, the first ones, a picture maker gets: Google's takes three for a style. */
export const REFS = 12,
  PAINTS = 3;
/** Its words: the most characters of each part. */
export const MOST = { look: 1500, always: 600, never: 600 };
export const PARTS = Object.keys(MOST);
/** What its card is called: the start of its look. */
export const titled = (look) => {
  const line = look
    .replace(/[ \t]+/g, ' ')
    .trim()
    .split('\n')[0];
  return line.length > 48 ? `${line.slice(0, 47).trimEnd()}…` : line;
};
/** Where one of its pictures is. */
export const address = (id) => `/desk/api/styles/file/${id}`;

/** Its words as text. never: false leaves out what it never has, for a painter that draws whatever is named. */
export const inWords = (s, { never = true } = {}) =>
  [s.look, s.always && `Always: ${s.always}`, never && s.never && `Never: ${s.never}`].filter(Boolean).join('\n');

/** What a Semantic card is asked for to put a style's pictures in words. Its answer goes into a Style card, which takes these three parts. */
export const DESCRIBE = `Look at the pictures of the style. Put in words how they are made, so that someone who can't see them could make others that look the same: the line, the colours and their temperature, the light, the texture, the detail, the framing. Leave out the people, things and places in them.
Answer in three lines and nothing else:
Look: at most 1,000 characters
Always: what every one of them has, at most 400 characters
Never: what none of them has, at most 400 characters`;
/**
 * What to say on a Picture card about a style that its maker doesn't get whole, or ''. words: whether the style has any that a maker gets. pictures:
 * how many it has, and goes: how many of them the maker gets. own: whether the maker is on their computer. joins: how many pictures it takes.
 */
export function unseen({ name, words, pictures, goes, own, joins }) {
  if (!pictures) return words ? '' : `“${name}” has nothing to follow yet.`;
  if (goes || !own) return '';
  const why =
    joins > 1 ? 'There’s no room left for this style’s pictures' : 'Your computer can’t see this style’s pictures';
  return words ? `${why}. It gets only the words.` : `${why}, and it has no words, so it isn’t followed.`;
}

/** What to say when a prompt leans on a picture and none is plugged in, or ''. Its maker isn't told that one is missing, so it makes somebody up. */
export const unplugged = (words, joined) =>
  !joined &&
  /\b(?:same|as|like|from|shown|seen)\b[^.\n]{0,60}\b(?:the|this|that|these|those|attached)\s+(?:\w+\s+)?(?:pictures?|images?|photos?)\b/i.test(
    words,
  )
    ? 'The prompt speaks of a picture, and none is plugged into “Picture in”. What it shows will be made up.'
    : '';

/** A part's name at the start of a line. Only that much of a line is looked through, so a very long one doesn't hold up the page. */
const HEAD = /^[\s#*_>-]*(look|always|never)[ \t]*[*_]*[ \t]*(:[*_]*|$)/i,
  START = 40;
/**
 * The parts in a text that an AI wrote: what stands after "Look:", "Always:" and "Never:", each at the start of a line. What stands before the
 * first is the look, so a text without them is all look. A part it doesn't have isn't there.
 */
export function partsOf(text) {
  const out = {};
  let at = 'look';
  for (const line of String(text).split('\n')) {
    const found = HEAD.exec(line.slice(0, START)),
      m = found && (found[2] || line.trimEnd().length <= START) ? found : null;
    if (m) at = m[1].toLowerCase();
    (out[at] ||= []).push(m ? line.slice(m[0].length).trimStart() : line);
  }
  return Object.fromEntries(PARTS.map((k) => [k, (out[k] || []).join('\n').trim()]).filter(([, t]) => t));
}
