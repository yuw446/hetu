// Where a chat's messages are scrolled to. Who reads the end goes on seeing it as more comes, as the field grows and as the chat is resized. Who scrolled
// up stays there. A long answer is shown from its beginning.

const NEAR = 40; // that close to the end is at the end

/** log: the box with the messages. beside: what takes room from it, the field. Its classes up and down say whether there's more that way.
 *  Answers { grew(): something was added, follows(): whether what's drawn next is to be shown, put(top): show the end, or from there on (top), edges() }. */
export function makeTalkPlace(log, beside) {
  let low = true, // at the end
    seen = 0, // where it was when that was last looked at
    began = null; // where the beginning of a long answer was put. Whoever is still there hasn't scrolled since
  const rest = () => log.scrollHeight - log.scrollTop - log.clientHeight;
  const edges = () => {
    log.classList.toggle('up', log.scrollTop > 2);
    log.classList.toggle('down', rest() > 2);
  };
  /** The browser tells of a scroll a moment late, so one upwards that it hasn't told of yet is seen here. */
  const atEnd = () => {
    if (log.scrollTop < seen - 2 && rest() >= NEAR) low = false;
    return low;
  };
  function grew() {
    if (atEnd()) {
      log.scrollTop = log.scrollHeight;
      seen = log.scrollTop;
    }
    edges();
  }
  log.addEventListener(
    'scroll',
    () => {
      low = rest() < NEAR;
      seen = log.scrollTop;
      edges();
    },
    { passive: true },
  );
  const sized = new ResizeObserver(grew);
  sized.observe(beside);
  sized.observe(log);
  return {
    grew,
    edges,
    follows: () => atEnd() || (began !== null && Math.abs(log.scrollTop - began) < 2),
    put(top = null) {
      low = top === null;
      log.scrollTop = low ? log.scrollHeight : top;
      seen = log.scrollTop;
      began = low ? null : seen;
    },
  };
}
