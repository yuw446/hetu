// What someone who listens to the page hears, when something shows that they can't see come: a notice, or where a card went. A screen reader only
// tells what changes in a place that it already knew, so there's one such place, and the words go into it a moment later.
const SOON = 120, // ms after the place is there, or was emptied, so that the same words twice are said twice
  STAYS = 6000; // then it's empty again, so nobody comes across old words while reading on
let place = null, // in the page, and words, inside it
  words = null,
  timer = 0,
  waits = [];

/** A window that's open hides all that's outside it from a screen reader too, so the words are said inside the one on top. */
function here() {
  const top = [...document.querySelectorAll('dialog:modal')].at(-1) || document.body;
  if (!place) {
    place = document.createElement('div');
    place.className = 'said-aloud';
    words = document.createElement('div');
    words.setAttribute('role', 'status');
    place.attachShadow({ mode: 'closed' }).append(words); // out of the page's own text, or whatever looks for a notice finds it twice
  }
  if (place.parentElement !== top) top.append(place);
}
const put = (text) => {
  words.textContent = text;
  place.dataset.says = text; // for a test, which can't look inside
};
/** Say it, after what's being said. Only for what isn't said by the page itself: text in a role="status" already is. */
export function say(text) {
  if (!text) return;
  here();
  if (!waits.length) put('');
  if (waits.at(-1) !== text) waits.push(text);
  clearTimeout(timer);
  timer = setTimeout(() => {
    here();
    put(waits.map((w) => w.replace(/[.\s]+$/, '')).join('. '));
    waits = [];
    timer = setTimeout(() => {
      put('');
    }, STAYS);
  }, SOON);
}
/** A card's name for who can't see its icon: its own, and what kind it is where the name doesn't say. */
export const spoken = (own, kind) => (own.includes(kind) ? own : `${own}, ${kind}`);
