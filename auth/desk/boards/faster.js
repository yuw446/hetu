// Performance mode (custom/apart.js), suggested on a board where it would help: in the notice of a heavy board and in "Performance here" (boardload.js). Where this
// browser can't have it, that's said instead, with where it works. Nothing turns it on but a press.
//
// The browser remembers the boards that had their notice, and those where the mode was suggested. A board that had its notice before gets one more if the mode was
// never suggested here.
const TOLD = 'hetu-desk:heavy-told',
  SUGGESTED = 'hetu-desk:faster-told', // [board, what was said][]
  MOST = 100;
const MUCH = 300,
  STIRS = 5; // ms of code a second: what custom cards take together before it's worth it, and what a card takes that could be held up

/** Whether the mode would do something: it only keeps custom cards out of each other's way. works: ms of code a second, one for each that runs. */
export const helps = (works) => works.filter((w) => w >= STIRS).length > 1 && works.reduce((n, w) => n + w, 0) >= MUCH;

const GOOD = 'Performance mode keeps a heavy card from slowing the others';
/** What's said, and its button. chance: from custom/apart.js. */
export const WORDS = {
  off: [`${GOOD}. It uses more processor power and battery.`, 'Turn it on and reload'],
  next: ['Performance mode is on, and starts when this page loads again.', 'Reload now'],
  elsewhere: [
    `${GOOD}, but it doesn’t work in this browser. Open Hetu in Chrome, Edge or another Chromium-based browser on a computer.`,
  ],
  old: [`${GOOD}, but it needs a newer version of this browser.`],
};

export function makeTold(disk = () => localStorage) {
  const read = (key) => {
    try {
      const x = JSON.parse(disk().getItem(key));
      return Array.isArray(x) ? x : [];
    } catch {
      return [];
    }
  };
  const add = (key, x, same) => {
    try {
      disk().setItem(key, JSON.stringify([...read(key).filter((y) => !same(y)), x].slice(-MOST)));
    } catch {}
  };
  return {
    has: (board) => read(TOLD).includes(board),
    add: (board) => add(TOLD, board, (x) => x === board),
    /** Whether it was suggested on this board, and whether this was ever said in this browser. */
    suggested: (board) => read(SUGGESTED).some((x) => x?.[0] === board),
    said: (chance) => read(SUGGESTED).some((x) => x?.[1] === chance),
    suggest: (board, chance) => add(SUGGESTED, [board, chance], (x) => x?.[0] === board),
  };
}

/** The suggestion as { text, button }, or null where there's none. button is null where there's nothing to press. turn(): turns it on and loads the page again, or answers false. */
export function suggestion({ el }, chance, turn) {
  if (!Object.hasOwn(WORDS, chance)) return null;
  const [says, press] = WORDS[chance],
    text = el('p', { class: 'load-faster' }, says);
  const button =
    press &&
    el(
      'button',
      {
        type: 'button',
        class: 'dev-words',
        onclick: async () => {
          button.disabled = true;
          if (await turn()) return;
          button.disabled = false;
          text.textContent = 'This browser didn’t keep the setting, so performance mode is still off.';
        },
      },
      press,
    );
  return { text, button: button || null };
}
