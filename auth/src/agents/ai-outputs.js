import { askAgain, unfit, unfitSaid } from '../../desk/agents/given-outputs.js';
// Whether an answer has the outputs its card always gives. One that doesn't fit is asked for once more, and if that doesn't either, nothing of it goes on.

export function makeFitting({ Trouble, afford, patiently }) {
  /** got: the answer that came. wrote(text): it's kept with the run, whatever comes of it. again(): one more call is about to be made. Answers the one that fits, or throws Trouble. */
  return async function fitting({ mind, what, how, outputs, got, signal, run, wrote, again }) {
    const check = (it) => {
      wrote(it.answer);
      return unfit(it.answer, outputs);
    };
    const first = check(got);
    if (!first.length) return got;
    const no = (list, cut, why = '') =>
      new Trouble(
        `${cut ? `${mind.name} reached the length limit, and ` : ''}${unfitSaid(list)}. Nothing went on.${why ? ` ${why}` : ''}`,
      );
    if (got.cut) throw no(first, true);
    try {
      afford(run.chain, run.id);
    } catch (err) {
      throw no(first, false, err.message);
    }
    again();
    const next = await patiently(mind, { ...what, prompt: askAgain(what.prompt, got.answer, first) }, signal, how),
      still = check(next);
    if (still.length) throw no(still, next.cut, 'It was asked twice.');
    return next;
  };
}
