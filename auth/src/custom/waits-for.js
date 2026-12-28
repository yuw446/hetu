/**
 * What an agent hears of code that waits on a card for Fran. always: for a reason that isn't told, in the same words whatever it is (kept-agents.js).
 * reach: what the card can change or see, as in made-tools.js. Neither: something else waits already.
 */
export function waitsForFran(always, reach) {
  const why = always
    ? 'a change like this always passes Fran'
    : reach
      ? `this card can ${reach.rows.size ? 'change rows that Fran keeps' : 'see items of Fran’s'}, so new code for it has to pass Fran`
      : 'an earlier change still waits for Fran';
  return `Not saved yet: ${why}. Yours waits on the card, where Fran presses “Use the new version”. Ask for that, and say in a sentence what it changes. artifact_get shows whether it still waits: once it’s used, there’s a new version. Another artifact_update takes its place.`;
}
/** The same for a change that goes in by itself once it passes the card's tests. */
export const WAITS_FOR_TESTS =
  'Not in use yet: this card keeps tests, and new code goes in once it passes them. artifact_get shows whether it still waits.';
