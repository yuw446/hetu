// Whatever goes from the page fades out first, at the pace of everything else (--fade in guide/card.css). What comes fades in by its styles
// (shared/fading.css). So a window, a menu or a notice is taken away with fadeAway(node), not with node.remove().

/** How long a fade takes, in ms: 0 on a device that asks for less motion. */
const pace = () => {
  const s = getComputedStyle(document.documentElement).getPropertyValue('--fade').trim();
  return parseFloat(s) * (s.endsWith('ms') ? 1 : 1000) || 0;
};

/**
 * Take this from the page. What's seen to fade is a copy that nothing can press or read out: the thing itself is gone at once, with the keyboard and
 * the mouse's :hover it had. While it stayed, the browser went on saying that the mouse was over it and not over the card beneath, and safe.js, which
 * goes by that, stopped the card. Only a window that closed (a <dialog>) fades itself, with the shade behind it: a copy couldn't lie over the page.
 */
export function fadeAway(node) {
  if (!node?.isConnected) return;
  const ms = document.hidden ? 0 : pace();
  if (!ms) return node.remove();
  let seen = node;
  if (node.tagName !== 'DIALOG') {
    const at = node.scrollTop,
      from = getComputedStyle(node).opacity;
    seen = node.cloneNode(true);
    // It doesn't come in again.
    Object.assign(seen.style, { animation: 'none', transition: 'none', opacity: from });
    node.replaceWith(seen);
    seen.scrollTop = at;
  } else if (node.contains(document.activeElement)) document.activeElement.blur();
  seen.inert = true;
  seen.classList.add('fading');
  seen.setAttribute('aria-hidden', 'true');
  seen.animate([{}, { opacity: 0 }], { duration: ms, easing: 'ease', fill: 'forwards' });
  setTimeout(() => seen.remove(), ms);
}

/**
 * Draw a panel anew and let what it was fade into what it is: a row that came or went, or one that's folded. change(): draw it; it's done when this returns.
 * times: of the usual pace. Only opacity moves, so a busy board keeps up. What stays where it was looks still, since both show it, and nothing slides. A picture of how it was lies over it
 * and goes, or under it while the new one comes, when that's larger. The panel itself takes presses all along. It needs a solid background and `position: fixed`.
 * Answers a promise that it's over, or null when nothing fades: the panel wasn't there, isn't now, or is still coming.
 */
export function fadeOver(node, change, times = 1) {
  const ms = document.hidden ? 0 : pace() * times,
    was = node.getBoundingClientRect(),
    style = getComputedStyle(node);
  if (!ms || !was.height || +style.opacity < 1) {
    change();
    return null;
  }
  const old = node.cloneNode(true),
    looked = [...node.querySelectorAll('*')].map((n) => ({
      top: n.scrollTop,
      ...(n.matches(':hover') ? { under: getComputedStyle(n).backgroundColor } : {}),
    })),
    under = String((parseInt(style.zIndex, 10) || 0) - 1);
  change();
  const is = node.getBoundingClientRect();
  if (!is.height) return null;
  const grows = is.height > was.height + 1 || is.width > was.width + 1;
  for (const n of old.querySelectorAll('[id]')) n.removeAttribute('id');
  old.inert = true;
  old.classList.add('fading');
  old.setAttribute('aria-hidden', 'true');
  Object.assign(old.style, {
    inset: `${was.top}px auto auto ${was.left}px`,
    width: `${was.width}px`,
    height: `${was.height}px`,
    maxWidth: 'none',
    maxHeight: 'none',
    translate: 'none',
    transition: 'none',
    ...(grows ? { zIndex: under } : { boxShadow: 'none' }), // two shadows over each other would darken at once
  });
  node.after(old);
  [...old.querySelectorAll('*')].forEach((n, i) => {
    if (looked[i].top) n.scrollTop = looked[i].top;
    if (looked[i].under) n.style.backgroundColor = looked[i].under; // no mouse is over a picture
  });
  const goes = { duration: ms, easing: 'ease', fill: 'forwards' };
  // Under the new one it stays until that's whole, so the board doesn't show through the two.
  const away = old.animate([{}, { opacity: 0 }], grows ? { ...goes, duration: ms / 2, delay: ms } : goes);
  away.finished.catch(() => {}).then(() => old.remove());
  const over = grows ? node.animate([{ opacity: 0 }, {}], { duration: ms, easing: 'ease' }) : away;
  return over.finished.catch(() => {});
}
