// Making and filling the desk's nodes.
/** Replace a node's children, skipping the null or false a condition leaves (replaceChildren would print them). */
export const fill = (node, ...kids) =>
  node.replaceChildren(...kids.flat().filter((k) => k !== null && k !== undefined && k !== false));

/** el(tag, attributes, ...children). guard(node, act) is what a listener goes through, so a fault in it is told. */
export function makeEl(guard) {
  return function el(tag, attrs = {}, ...kids) {
    const n = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs)) {
      if (v === undefined || v === null || v === false) continue;
      if (k === 'class') n.className = v;
      // Through the style object, not the attribute: the page's CSP has no 'unsafe-inline'.
      else if (k === 'style') for (const [prop, val] of Object.entries(v)) n.style.setProperty(prop, val);
      else if (k.startsWith('on')) n.addEventListener(k.slice(2), guard(n, v));
      else n.setAttribute(k, v === true ? '' : v);
    }
    for (const k of kids.flat()) if (k !== null && k !== undefined && k !== false) n.append(k);
    return n;
  };
}
