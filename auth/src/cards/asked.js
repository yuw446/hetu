// What a page in a Browser card asks, and what Hetu says about it (browsers.js). The page's own words come cleaned (../system/live-event.js). They go to the
// card that shows the page and nowhere else: not into a log, the board or what an agent reads.

/** What the page tried and didn't get, in Hetu's words. */
export const SAID = {
  download: 'Downloads stay off here. To get the file, open the page in your own browser.',
  file: 'Files can’t be sent from here. To send one, open the page in your own browser.',
  program: 'That link opens another program, so it stays closed here.',
  again: 'The page stopped answering, so it was opened again.',
};
const WHY = new Set(['list', 'alert', 'confirm', 'prompt']);

/** For the card: { n: its number, why, host, text, first: what the field begins with, choices, at: the one it's on, close: offer to close the page }, or null. */
export const askOf = (e) =>
  e.n > 0 && WHY.has(e.why)
    ? {
        n: e.n,
        why: e.why,
        host: e.host,
        text: e.text,
        first: e.first,
        choices: e.why === 'list' ? e.choices : [],
        at: e.at,
        close: e.on,
      }
    : null;

/** Their answer on its way to the computer, or null. It counts only for the question with that number. */
export const answerOf = (e) =>
  Number.isSafeInteger(e.n) && e.n > 0
    ? {
        type: 'answer',
        n: e.n,
        yes: e.yes === true,
        ...(typeof e.text === 'string' ? { text: e.text.slice(0, 2000) } : {}),
        ...(Number.isSafeInteger(e.pick) && e.pick >= 0 && e.pick < 300 ? { pick: e.pick } : {}),
      }
    : null;
