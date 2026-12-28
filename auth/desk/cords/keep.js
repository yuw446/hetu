// Cords drawn over what was drawn before, so that only what's different touches the page.
//
// A node put into the page, or taken out, makes the browser look again at every style rule that says :has(), and with that many cords, at each frame
// of a drag, that costs more than everything else the board does. So a drawing is a plain list first: { key, tag, attrs, style, kids }.

import { sliding } from '../boards/slides.js';

const NS = 'http://www.w3.org/2000/svg';
const MANY = 24; // cords at a time that still fade
const last = new WeakMap(); // a node → what it was drawn from

/** A new node from its description. */
export function build(want) {
  const node = document.createElementNS(NS, want.tag);
  for (const [k, v] of Object.entries(want.attrs || {})) node.setAttribute(k, v);
  for (const [k, v] of Object.entries(want.style || {})) node.style.setProperty(k, v);
  if (want.kids?.length) node.append(...want.kids.map(build));
  last.set(node, want);
  return node;
}
const set = (now = {}, was = {}, put, drop) => {
  for (const [k, v] of Object.entries(now)) if (was[k] !== v) put(k, v);
  for (const k of Object.keys(was)) if (!(k in now)) drop(k);
};
/** Whether two drawings have the same nodes in them, so that one can become the other by its attributes alone. */
const alike = (a, b) =>
  a.tag === b.tag &&
  (a.kids?.length || 0) === (b.kids?.length || 0) &&
  (a.kids || []).every((x, i) => alike(x, b.kids[i]));
function change(node, want) {
  const was = last.get(node);
  set(
    want.attrs,
    was.attrs,
    (k, v) => node.setAttribute(k, v),
    (k) => node.removeAttribute(k),
  );
  set(
    want.style,
    was.style,
    (k, v) => node.style.setProperty(k, v),
    (k) => node.style.removeProperty(k),
  );
  const kids = [...node.childNodes].filter((x) => last.has(x)); // not what others put in it since
  want.kids?.forEach((x, i) => change(kids[i], x));
  last.set(node, want);
}
/** What was taken out of the drawing fades: a copy of it, which keepDrawn leaves alone. */
function fadeOut(root, node, ms) {
  const old = node.cloneNode(true);
  old.dataset.gone = '1';
  old.removeAttribute('data-i');
  for (const x of old.querySelectorAll('clipPath, .cord-hit')) x.remove();
  for (const x of old.children) x.removeAttribute('clip-path');
  old.style.pointerEvents = 'none';
  root.append(old);
  old.animate([{}, { opacity: 0 }], { duration: ms, easing: 'ease', fill: 'forwards' });
  setTimeout(() => old.remove(), ms);
}
/** The bumps in a socket, one for each cord, each this far along (name: '--x' or '--y'). Those there move over: a node for a node taken out would cost a restyle of the page. */
export function putBumps(port, name, at) {
  const had = [...port.querySelectorAll('.bump')];
  for (const old of had.splice(at.length)) old.remove();
  at.forEach((v, i) => had[i]?.style.setProperty(name, `${v}px`));
  port.prepend(
    ...at.slice(had.length).map((v) => {
      const node = document.createElement('span');
      node.className = 'bump';
      node.style.setProperty(name, `${v}px`);
      return node;
    }),
  );
}
/** Make what's in root this list, in this order. moving: cards are on their way, and those there keep their order until they've arrived. The same key keeps its node. ms: how long what's new fades in, and what's gone
 *  fades out: a cord that was plugged in or pulled. 0 for at once, and so are many together, as when a board opens. */
export function keepDrawn(root, list, ms = 0, moving = false) {
  const had = new Map([...root.childNodes].filter((x) => last.has(x)).map((x) => [last.get(x).key, x])),
    fresh = [],
    now = list.map((want) => {
      const old = had.get(want.key);
      if (!old || !alike(last.get(old), want)) {
        const node = build(want);
        if (!old) fresh.push(node);
        had.delete(want.key);
        return node;
      }
      had.delete(want.key);
      change(old, want);
      return old;
    });
  const stay = new Set(now);
  for (const x of [...root.childNodes]) if (!stay.has(x) && !x.dataset?.gone) x.remove();
  let at = root.firstChild;
  for (const x of now)
    if (moving && x.parentNode === root) continue;
    else if (x === at) at = at.nextSibling;
    else root.insertBefore(x, at);
  if (!ms || !(fresh.length + had.size) || fresh.length + had.size > MANY) return;
  for (const x of fresh) x.animate([{ opacity: 0 }, {}], { duration: ms, easing: 'ease' });
  for (const x of had.values()) fadeOut(root, x, ms);
}
/** Keep the cords on their cards while cards glide to their places. cordsMoving is then 'glide', unless a hand drags something meanwhile: where all of them end is known (steady.js). */
export function makeFollowing(desk, drawCords) {
  let until = 0,
    following = false;
  const how = () => document.body.classList.contains('dragging') || 'glide';
  function step() {
    following = performance.now() < until || sliding();
    desk.cordsMoving = following && how();
    drawCords();
    if (following) requestAnimationFrame(step);
  }
  function followCords(ms = 280) {
    until = Math.max(until, performance.now() + ms);
    if (following) return; // one loop for them all, however many cards move at once
    following = true;
    desk.cordsMoving = how();
    requestAnimationFrame(step);
  }
  return { followCords, isFollowing: () => following };
}
