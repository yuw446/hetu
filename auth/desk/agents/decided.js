import { listed, waysOf } from '../cords/switch-rules.js';
// What a Switch decided, in words: for the card (ai-ways.js) and for an agent that reads the board.

/** c: the card as the server has it, { way, by, chose: the question and options it chose from }. Answers { way, picked: the option's number or 0, says: the
 *  option in its own words, sure: how sure it was of that, 0 to 1, or null, who: the AI that decided, lean: when it wasn't sure enough, what it leaned to,
 *  changed: whether the options are others now }, or null when nothing was decided yet. The words are those it chose from, also when they changed since. */
export function decidedOf(pane, c) {
  if (!c?.way) return null;
  const changed = !!c.chose && c.chose !== listed(pane),
    had = changed ? [...c.chose.matchAll(/^(\d+)\. (.*)$/gm)] : null,
    count = had ? Math.max(1, ...had.map((m) => Number(m[1]))) : waysOf(pane).length,
    one = count < 2,
    picked = Number(/^r(\d+)$/.exec(c.way)?.[1] || 0),
    [, who, percent, little, leant] =
      /^(.*?)(?:, (\d+)% sure( of (?:way (\d+)|none), too little)?)?$/s.exec(c.by || '') || [],
    text = (n) => {
      if (one) return 'Yes';
      // The last line with that number: a question can begin with one too.
      const its = had ? had.findLast((m) => Number(m[1]) === n)?.[2] : waysOf(pane)[n - 1];
      return its?.trim() || `Way ${n}`;
    };
  return {
    way: c.way,
    picked,
    says: c.way === 'unsure' ? 'Not sure' : picked ? text(picked) : one ? 'No' : 'Otherwise',
    sure: percent === undefined ? null : Number(percent) / 100,
    who: who || '',
    lean: leant ? text(Number(leant)) : little ? (one ? 'No' : 'Otherwise') : '',
    changed,
  };
}
