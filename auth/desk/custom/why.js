// What a card's maker says it needs something for, beside the question (src/custom/reasons.js keeps it). It's a claim that Hetu hasn't checked, so it always stands in quotes, after
// Hetu's own words and never in place of them.

/** Without double quotes of its own, or what follows them would read as Hetu's words. A card's "about" may have some; reasons.js takes them out of a reason. */
const unquoted = (x) => x.replace(/[“„‟«〝]/g, '‘').replace(/["”»〞〟＂″]/g, '’');

/** The words themselves: what the maker says, '' when nothing was said, or null when no one has to say it, since the code is their own. */
export const inQuotes = (why) => (why === null ? '' : why ? `“${unquoted(why)}”` : 'No reason given.');
/** The same where nothing around it says whose words they are. */
export const makerSays = (why) => `${why ? 'Its maker says: ' : ''}${inQuotes(why)}`;
/** As a line with a question on a card, or null. */
export const whyLine = (el, why) =>
  why === null ? null : el('p', { class: why ? 'made-why' : 'made-why none' }, makerSays(why));
/** The class of those words in Access. */
export const whyClass = (why) => (why ? 'a-why' : 'a-why none');
/** What a custom card (v) says of one thing it asks for: a site, 'storage' or 'microphone'. */
export const whyOf = (v, what) => (v.whose?.by === 'you' ? null : v.reasons?.[what] || '');
/** What the card is for, which is why its code runs. */
export const whyRun = (v) => v.about || (v.whose?.by === 'you' ? null : '');
