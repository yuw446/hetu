// For a finger, card.css lets a button be pressed a little past its edge, with a part laid over it that keeps to the button's place. A card whose own
// style takes that place away (all: unset) would have the part cover the whole card, where it takes every press and lets the page scroll under
// its bar. Such a button goes without. src/custom/made.js puts this into the cards written for Hetu.
(() => {
  const finger = matchMedia('(pointer: coarse)'),
    news = new Set();
  let next = 0;
  const look = () => {
    next = 0;
    const all = new Set([...news].flatMap((n) => [n, ...n.querySelectorAll('button')]));
    news.clear();
    const flat = [...all].filter((b) => b.matches('button') && getComputedStyle(b).position === 'static');
    for (const b of flat) b.dataset.flat = '';
  };
  const soon = (nodes) => {
    if (!finger.matches) return;
    for (const n of nodes) news.add(n);
    if (news.size) next ||= requestAnimationFrame(look);
  };
  const every = () => soon([document.documentElement]);
  new MutationObserver((all) => {
    const came = all.flatMap(({ addedNodes }) => [...addedNodes]).filter((n) => n.nodeType === 1);
    if (came.some((n) => n.matches('style') || n.querySelector('style'))) every();
    else soon(came.filter((n) => n.matches('button') || n.querySelector('button')));
  }).observe(document, { subtree: true, childList: true });
  addEventListener('load', every);
  finger.addEventListener('change', every);
})();
