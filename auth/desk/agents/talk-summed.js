// The line in a Work chat where Claude Code summed the earlier messages up (src/agents/agent-sums.js): a few words, and behind the info icon what that means.
import { short } from './usage.js';

/** What the line says, and what's behind it. s: the step, with from and to in tokens, or bad. */
export function summedSays(s) {
  if (s.bad)
    return {
      text: 'Couldn’t summarize the chat',
      more: 'It went on with the whole chat, so nothing is lost.',
    };
  const size = s.from && s.to ? `, now ${short(s.to)} tokens instead of ${short(s.from)}` : '';
  return {
    text: 'Earlier messages summarized',
    more: `Claude Code goes on from a summary${size}. The messages stay here, and it gets them and your instructions once more.`,
  };
}

/** Answers line({ sum, i }, view): a line of talk-steps.js, whose view keeps what's open. */
export function makeTalkSummed({ el, icon }) {
  return ({ sum, i }, v) => {
    const at = `sum${i}`,
      open = v.open.has(at),
      { text, more } = summedSays(sum);
    return el(
      'li',
      { class: 'talk-roll talk-summed', 'data-key': at },
      el(
        'button',
        { type: 'button', 'data-step': at, 'aria-expanded': String(open) },
        el('span', { class: 'chat-mark' }, icon('shrink')),
        el('span', { class: 'talk-now', title: text }, text),
        el('span', { class: 'chat-time' }),
        icon('info'),
      ),
      open ? el('p', { class: 'talk-why' }, more) : null,
    );
  };
}
