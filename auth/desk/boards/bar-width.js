// How wide the side bar is on this device: there from the start, so that nothing moves once its edge can be pulled (bar-edge.js, which comes after the board).
export const KIND = 'side-bar', // what its size is kept as (shared/leaf.js)
  USUAL = 240;

/** What this device has kept, or the usual width. */
export function keptWidth() {
  try {
    const w = JSON.parse(localStorage.getItem('hetu-desk:windows'))?.[KIND]?.[0];
    return w > 0 && Number.isFinite(w) ? w : USUAL;
  } catch {
    return USUAL;
  }
}

/** The rule in tabs.css that says it. Changing that one leaves the cards' styles alone, which a value on the page wouldn't. */
export const widthRule = () =>
  [...document.styleSheets]
    .filter((s) => !s.href || s.href.startsWith(location.origin))
    .flatMap((s) => [...s.cssRules])
    .find((r) => r.style?.getPropertyValue('--bar-wide'));

/** Half the window at most. */
export const giveWidth = (rule, w) => rule?.style.setProperty('--bar-wide', `min(${w}px, 50vw)`);
