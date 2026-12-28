const REST = 600;
let moved = -Infinity; // when a press last brought a card to where they look

/** A press brought a card into view: what asks something there may now lie under the second half of a double press. */
export const cameIntoView = () => (moved = performance.now());

/** A question can take the place of something else just as a press lands there: its buttons take no press for a moment.
 *  since: when it came, for one that's drawn again while it stands.
 *  What counts is when they pressed, not when a busy page gets to it. */
export const late = (go, since = performance.now()) => {
  return (e) => {
    if ((e?.timeStamp || performance.now()) - Math.max(since, moved) > REST) return go(e); // its promise too: the button stays held until then (trouble.js)
  };
};
