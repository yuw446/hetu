// One line under what Claude Code suggests in a Work chat: why it asks, with the switch beside it where that would have let it through. The server says
// why (src/agents/why-waits.js). The press on the switch is no yes to what waits.
import { WAITS } from './user-levels.js';

const BOARD = {
  ...WAITS,
  off: 'It asks because Auto allow is off.',
  before: 'This came before you turned Auto allow on, so it still asks.',
  busy: 'Hetu couldn’t put this in by itself just now, so it asks you.',
  itself: 'This work began without a message from you, so it asks.',
  moves: 'Settings that go to another card always ask.',
  code: 'New code for cards always asks here.',
  heard: 'This chat has read text from outside Hetu, so it asks you. Clear the chat to begin without it.',
};
const row = (el, icon, says, name, go) =>
  el(
    'p',
    { class: 'talk-reach' },
    icon('info'),
    el(
      'span',
      {},
      says,
      name
        ? [
            ' ',
            el(
              'button',
              {
                type: 'button',
                class: 'talk-word',
                onclick: async (e) => {
                  const b = e.currentTarget;
                  b.disabled = true;
                  await go();
                  b.disabled = false;
                },
              },
              name,
            ),
          ]
        : null,
    ),
  );

/** For changes to the board. asks: { why, on }. turnOn(): as the tab at the text box does. */
export function boardAsks({ el, icon }, asks, turnOn) {
  if (!asks) return null;
  if (asks.why === 'other')
    return row(
      el,
      icon,
      `Auto allow is on for ${asks.on}, and another computer answers here.`,
      'Turn it on here instead',
      turnOn,
    );
  return row(el, icon, BOARD[asks.why], asks.why === 'off' ? 'Turn it on' : '', turnOn);
}
/** For a new version of a card. asks: { off } or { because }. turnOn(): the switch in Settings, for all cards. */
export function codeAsks({ el, icon }, asks, turnOn) {
  if (!asks) return null;
  return asks.off
    ? row(el, icon, 'It asks because “Use new card versions at once” is off.', 'Turn it on', turnOn)
    : row(el, icon, `It asks because ${asks.because}.`);
}
