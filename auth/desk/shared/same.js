// Changing a card only where something is new. Setting a text to the words it has already still makes the browser take it as a change, and look up the styles
// of what's around it again: on a large board that can be thousands of parts, for every card, each time anything flows.

/** Put these words in a part, unless they're there. */
export function sayOnce(node, words) {
  if (node.textContent !== words) node.textContent = words;
}
/** Set a part's property (title, placeholder...), unless it has that value. */
export function setOnce(node, name, value) {
  if (node[name] !== value) node[name] = value;
}

const filled = new WeakMap(); // a part → what it was filled for
/** Whether a part is filled for just this already. If not, it's taken down that it will be now. */
export function sameFor(node, why) {
  const key = JSON.stringify(why);
  if (node.childNodes.length && filled.get(node) === key) return true;
  filled.set(node, key);
  return false;
}
