// Draw something again without taking away what hasn't changed. What stays keeps its fade, its place, the keyboard and any text that's selected in it.
// A node that stays keeps its own handlers too, so these look up what they need when they're pressed, or the node has a data-key: another key is another node.

const KEEPS = 'data-keeps'; // on a node whose inside someone else looks after

const keyOf = (n) => n.dataset?.key;
function attributes(old, fresh) {
  for (const { name } of [...old.attributes]) if (!fresh.hasAttribute(name)) old.removeAttribute(name);
  for (const { name, value } of fresh.attributes)
    if (old.getAttribute(name) === value) continue;
    else if (name === 'style')
      old.style.cssText = fresh.style.cssText; // the page's rules let no style in as an attribute
    else old.setAttribute(name, value);
}
function text(old, fresh) {
  if (old.data === fresh.data) return;
  if (fresh.data.startsWith(old.data)) old.appendData(fresh.data.slice(old.data.length));
  else old.data = fresh.data;
}
/** Make what's in node the same as kids (nodes, and nothing for null, undefined and false), one by one from the first. */
export function settle(node, kids) {
  const all = kids.flat().filter((k) => k !== null && k !== undefined && k !== false);
  all.forEach((fresh, i) => {
    const old = node.childNodes[i];
    if (!old) node.append(fresh);
    else if (old.nodeType !== fresh.nodeType || old.nodeName !== fresh.nodeName || keyOf(old) !== keyOf(fresh))
      old.replaceWith(fresh);
    else if (fresh.nodeType === Node.TEXT_NODE) text(old, fresh);
    else if (fresh.nodeType === Node.ELEMENT_NODE) {
      attributes(old, fresh);
      if (!old.hasAttribute(KEEPS)) settle(old, [...fresh.childNodes]);
    }
  });
  while (node.childNodes.length > all.length) node.lastChild.remove();
}
