// The page's own size on a touch screen. Nothing in Hetu needs the whole page magnified: a board zooms by itself. So the page asks
// not to grow, which an iPad's Home Screen app takes and Safari doesn't, for reading's sake; there it's put back as the fingers lift.
// A picture opened large is the exception (letGrow). Browsers with a mouse pay no heed to any of it.
const HELD = ', maximum-scale=1, user-scalable=no';
const MORE = 1.01; // how much bigger than it is a page has to look to count as magnified

let held = false,
  plain = null, // what the page asked for at first
  grows = 0;
const meta = () => document.querySelector('meta[name="viewport"]');
/** Say it to the browser, with more behind what the page asked for at first. */
function ask(more) {
  const m = meta();
  if (!m) return;
  plain ??= m.content;
  if (m.content !== plain + more) m.content = plain + more;
}
const say = () => ask(held && !grows ? HELD : '');

/** The page is magnified, as by a pinch. The browser's own zoom isn't that. */
export const magnified = () => (globalThis.visualViewport?.scale ?? 1) > MORE;

/** Whether the page keeps its size: not on a phone, whose column has no zoom of its own. */
export function holdPage(on) {
  held = on;
  say();
}
/** Fingers may magnify the page now. */
export const growing = () => grows > 0;

/** A magnified page back to its size. Safari takes no "at most", but it follows "at least": so the size it has now becomes the least, and then the least goes back to 1. */
export function putBack() {
  if (!held || grows || !magnified()) return;
  const now = visualViewport.scale.toFixed(4);
  ask(`, minimum-scale=${now}, maximum-scale=${now}`);
  say();
}
/** Let fingers magnify the page, for a picture that fills it. Answers how to end that, which also puts the page back. */
export function letGrow() {
  let on = true;
  grows++;
  say();
  return () => {
    if (!on) return;
    on = false;
    grows--;
    say();
    putBack();
  };
}
