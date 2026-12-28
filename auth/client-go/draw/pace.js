// How many pictures a second the card may draw: as many as are sent and shown, and none while nobody sees it. Whatever is slowest sets it: turning them into video,
// the network, or the other screen.
export const MOST = 60;
const LEAST = 15,
  ENOUGH = 0.85, // of what's drawn that has to arrive
  STILL = 12, // fewer a second than this is a card that hardly moves, and says nothing about the line
  WAIT = 3, // looks that went well before it tries a little more, longer each time that was too much
  LONGEST = 30;

/** look({ drawn, sent, shown }), once a second, each a rate (shown: null until the other screen tells it), and seen(on) give how many it may draw now. */
export function makePace() {
  let pace = MOST,
    seen = true,
    short = 0,
    well = 0,
    wait = WAIT;
  const now = () => (seen ? pace : 0);
  return {
    seen(on) {
      seen = !!on;
      short = well = 0;
      return now();
    },
    look({ drawn, sent, shown = null }) {
      if (!seen || !(drawn > STILL)) return now();
      const got = Math.min(sent, shown ?? sent);
      if (got < drawn * ENOUGH) {
        well = 0;
        if (++short < 2) return now(); // one second may be the card that began or stopped
        short = 0;
        const less = Math.max(LEAST, Math.min(pace, Math.round(got * 1.05)));
        if (less < pace) wait = Math.min(LONGEST, wait * 2);
        pace = less;
      } else {
        short = 0;
        if (pace < MOST && ++well >= wait) {
          well = 0;
          pace = Math.min(MOST, Math.ceil(pace * 1.15));
          if (pace === MOST) wait = WAIT;
        }
      }
      return now();
    },
  };
}
