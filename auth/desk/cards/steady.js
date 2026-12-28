// Buttons that come up on a Browser card where someone may be pressing already (page.js, browser-asks.js).
import { makeStanding } from '../custom/pressing.js';

/** Presses on buttons that come up where someone may be pressing already: they count once the buttons have been seen for a moment. */
export function makeSteady() {
  const standing = makeStanding();
  let mine = [];
  const seen = () =>
    standing.drawn(
      mine
        .filter(([, b]) => b.isConnected)
        .map(([key, b]) => {
          const r = b.getBoundingClientRect();
          return { key, at: [0, 0, r.width, r.height] };
        }),
    );
  return {
    /** Buttons that were just put on the card: [[what a press on it means, the button]]. */
    drawn(buttons) {
      standing.drawn([]); // so none of them counts as one that stood there before, whatever it said
      mine = buttons;
      seen();
    },
    /** does() for a press on the button with this key that was meant for it. A key held since before isn't one. */
    press: (key, does) => (e) => {
      if (standing.takes(key, e.timeStamp)) does(e);
    },
    held: (e) => {
      if (e.repeat && ['Enter', ' '].includes(e.key)) e.preventDefault();
    },
  };
}
