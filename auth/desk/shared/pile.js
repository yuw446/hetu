// Presses made while nothing moved. In Firefox and Safari a busy card holds up Hetu's page: the browser keeps the presses and gives them all at once. In Chrome the page may go on while the
// screen stands still, so presses work but nobody sees it. Either way a menu pressed three times opened, closed and opened again, and a press could land on what an earlier one had
// just opened. Of such presses the first counts. The others were made before
// anything showed what it did. Once a frame came they count again, however busy the page is: a press on Stop must not get lost.
// It goes for buttons and the like only: a double press on the board always counts. Keys are never touched, so nothing that was typed is lost.
export const LATE = 700, // ms from a press until the page got to it, after which the page stood still
  STILL = 200; // ms without any frame since a press that counted, after which the screen stands still
const MOST = 3000, // ms after a press that counted from which the next one always counts, whether frames come or not
  CONTROLS =
    'button, a[href], summary, label, select, input:not([type="range"]), [role="menuitem"], [role="tab"], [role="switch"]';

/** now: the clock that events have. frame: calls back with the next frame. Answers what to ask of each event of a press, in its order: whether to drop it. */
export function makePile({ now = () => performance.now(), frame = (f) => requestAnimationFrame(f) } = {}) {
  let did = -Infinity, // when the page got to the last one that counts
    unseen = null, // when it got to the first one that counted and that no frame has shown yet
    off = false;
  return (e) => {
    if (e.type !== 'pointerdown') return off && e.detail !== 0; // by a key it's a click of no presses
    const t = now();
    off =
      !!e.target?.closest?.(CONTROLS) &&
      ((t - e.timeStamp > LATE && e.timeStamp < did) ||
        (unseen !== null && t - unseen > STILL && e.timeStamp - did < MOST));
    if (off) return true;
    did = t;
    if (unseen === null) {
      unseen = t;
      frame(() => {
        unseen = null;
      });
    }
    return false;
  };
}

/** Watch this page's presses. Before anything else does, so that a dropped one reaches nothing. */
export function watchPile(page = globalThis) {
  const drop = makePile();
  for (const type of ['pointerdown', 'mousedown', 'pointerup', 'mouseup', 'click', 'dblclick', 'contextmenu'])
    page.addEventListener(
      type,
      (e) => {
        if (!e.isTrusted || !drop(e)) return;
        e.preventDefault();
        e.stopImmediatePropagation();
      },
      true,
    );
}
