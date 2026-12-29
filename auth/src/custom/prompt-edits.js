// Changing passages of a card's prompt (board_set_card with prompt_edits) without sending all of it. They're made on the prompt as it is at that moment, all
// of them or none, so what Fran wrote elsewhere in it meanwhile stays.
const MOST = 40;
const short = (s) => (s.length > 80 ? `${s.slice(0, 79)}…` : s);

/** The prompt with the edits made, each { old, new }: old stands there exactly once. No: the error whose words the AI gets. */
export function promptWith(was, edits, No) {
  if (!was) throw new No('This card has no prompt yet. Give the whole of it in prompt.');
  if (!Array.isArray(edits) || !edits.length || edits.length > MOST)
    throw new No(`prompt_edits is a list of 1 to ${MOST}, each { old, new }.`);
  const now = edits
    .reduce((text, x, i) => {
      if (typeof x?.old !== 'string' || !x.old.trim() || typeof x.new !== 'string')
        throw new No(`Edit ${i + 1} of the prompt needs old, a passage of it, and new.`);
      const at = text.indexOf(x.old);
      if (at < 0)
        throw new No(
          `Edit ${i + 1}: “${short(x.old)}” isn’t in the prompt like this. Read the card again, since Fran may have changed it, and copy the passage to the letter.`,
        );
      if (text.indexOf(x.old, at + 1) >= 0)
        throw new No(
          `Edit ${i + 1}: “${short(x.old)}” is in the prompt more than once. Take in more of the text round it.`,
        );
      return text.slice(0, at) + x.new + text.slice(at + x.old.length);
    }, was)
    .trim();
  if (!now) throw new No('That would leave no prompt.');
  if (now === was.trim()) throw new No('The prompt says that already, so there’s nothing to change.');
  return now;
}
/** What a card is to be set to, with the whole prompt in place of its passages. promptOf(): the prompt it has, or null when the card is closed to agents. */
export function inPassages(a, { app }, promptOf, No) {
  if (a.prompt_edits === undefined) return a;
  if (!['ai', 'paint'].includes(app)) throw new No('prompt_edits is only for a Semantic or a Picture card.');
  if (a.prompt !== undefined) throw new No('Give prompt or prompt_edits, one of the two.');
  const was = promptOf();
  // Which passages are there would tell what it says.
  if (was === null) throw new No('That card is closed to you, so its prompt can’t be changed in passages.');
  return { ...a, prompt: promptWith(was, a.prompt_edits, No) };
}
/** What the tool answers of the prompt: the one before, and after a change in passages the one it has now. */
export const promptSays = (a, was) => ({
  prompt_before: was,
  ...(a.prompt_edits === undefined ? {} : { prompt_now: a.prompt }),
});
