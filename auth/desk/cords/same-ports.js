// Drawing a card's sockets again without taking away those that stay. A new one starts out empty and fades to its colour, so sockets that were all made
// anew at each key typed in a Switch's options flashed. One that stays also keeps the keyboard, and a cord that's being pulled from it.

const PORTS = ':scope > :is(.port, .port-row)';
const shapes = new WeakMap(); // a socket on the page → its shape when it was made: cords and the pointer change its classes later

const keyOf = (x) =>
  x.matches('.port-row') ? x.className : `${x.dataset.side} ${x.dataset.card || ''} ${x.dataset.port}`;
/** What can't be changed on a socket that's there: its kind, whether it streams, and its other parts. Its word and what it's called can. */
const shapeOf = (x) =>
  [
    x.className,
    x.dataset.also || '',
    ...[...x.children].map((part) => (part.matches('.port-word') ? 'word' : part.outerHTML)),
  ].join('\n');

/** Remember how a socket was made, before a cord or the pointer changes it. */
export function asMade(x) {
  if (x.matches('.port')) shapes.set(x, shapeOf(x));
  return x;
}

/** Give a socket that stays its new words. Answers whether it may need another width. */
function reword(old, now) {
  for (const { name, value } of now.attributes)
    if (name !== 'class' && name !== 'style' && name !== 'data-word' && old.getAttribute(name) !== value)
      old.setAttribute(name, value);
  const [was, word] = [old, now].map((x) => x.querySelector('.port-word'));
  if (word && was.textContent !== word.textContent) was.textContent = word.textContent;
  if (old.dataset.word === now.dataset.word) return false;
  old.dataset.word = now.dataset.word;
  return true;
}
/** The same for the names under or over the sockets. How wide each is, is worked out anew. */
function rename(old, now) {
  const said = (row) => [...row.children].map((x) => [x.textContent, x.dataset.more, 'under' in x.dataset].join('\n'));
  if (said(old).join('\n\n') === said(now).join('\n\n')) return false;
  old.replaceChildren(...now.children);
  return true;
}

/** Bring a card's sockets and their names up to date with these, just made. Answers whether any came, went, or may lie elsewhere now. */
export function renewPorts(node, fresh) {
  const had = new Map([...node.querySelectorAll(PORTS)].map((x) => [keyOf(x), x])),
    before = [...had.values()];
  let moved = false;
  const now = fresh.map((x) => {
    if (x.matches('.port-row')) {
      const old = [...had.values()].find((o) => o.matches(`.port-row.${x.matches('.in') ? 'in' : 'out'}`));
      if (!old) return x;
      moved = rename(old, x) || moved;
      return old;
    }
    const old = had.get(keyOf(x));
    if (!old || shapes.get(old) !== shapeOf(x)) return asMade(x);
    moved = reword(old, x) || moved;
    return old;
  });
  if (now.length !== before.length || now.some((x, i) => x !== before[i])) {
    moved = true;
    const stay = new Set(now);
    for (const x of before) if (!stay.has(x)) x.remove();
    // Only what isn't in its place is put there: moving one that stays would take the keyboard from it.
    const left = before.filter((x) => stay.has(x));
    for (const x of now) {
      if (x === left[0]) left.shift();
      else if (left.length) {
        left[0].before(x);
        if (left.includes(x)) left.splice(left.indexOf(x), 1);
      } else node.append(x);
    }
  }
  if (moved) for (const x of now) delete x.dataset.spread; // drawCords gives each its room again
  return moved;
}
