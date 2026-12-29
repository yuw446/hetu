// Work's own computers, in Settings with Work open: one has Claude Code for the chats on Work's cards, and nothing else (src/system/work-computers.js).
// What's different there from Personal's page (computers.js), and Personal's row that takes Work's computers away.
import { api } from '../shared/api.js';

/** Before the code: what pairing one means. */
const BEFORE = [
  'Claude Code there then answers in the chats of Work’s cards, on the Claude account you choose at that computer. No other account answers, and Hetu isn’t told which one it is.',
  'What you write in those chats, and what’s on the cards you ask about, goes to Anthropic under your employer’s agreement. Your employer may be able to see it. Ask them if you aren’t sure that’s fine.',
  'The conversations stay on that computer. If your employer wants work kept apart from everything else there, use an account on the computer that’s only for work.',
];
const LAST = [
  'Click its icon, the five dots, and open Settings. Under AI, choose your account for work and switch on Claude Code in chats. If Claude Code isn’t there yet, it says how to get it.',
];
/** How its Claude Code stands, in a few words, and what to do about it there. */
const STANDS = {
  on: ['Ready in your chats'],
  away: ['Claude Code answers once it’s connected'],
  off: ['Claude Code is off', 'Switch it on there, in Settings under AI.'],
  limit: ['Today’s answers are used up'],
  missing: ['No Claude Code', 'Settings there says how to install it.'],
  old: ['Claude Code needs an update', 'Settings there says how.'],
  signin: ['Claude Code isn’t signed in', 'Sign in there with your account for work.'],
  account: ['Waits for your account for work', 'Choose it there, in Settings under AI, or sign in with it again.'],
};

/** For computersPart, in place of its own words. */
export const WORK = {
  about:
    'Claude Code on a computer of yours answers in the chats of Work’s cards. Work can use nothing else there, and Personal’s computers stay with Personal.',
  none: 'No computers yet. Add one to have Claude Code answer in the chats of your cards here.',
  gone: 'Remove this computer? Claude Code there then answers no more chats in Work.',
  paired: 'Paired. Choose your account for work there.',
  before: BEFORE,
  /** A system's steps, as they are for Work: a computer has either Personal or Work, and what's chosen there is an account. */
  steps: (all) => [
    ...all
      .slice(0, -1)
      .map(([say, code]) => [
        say.replace(
          / If the app is there already .*$/,
          ' A computer that’s paired with Personal can’t be in Work too.',
        ),
        code,
      ]),
    LAST,
  ],
  /** { facts, todo } of a computer, c.agent as the server gives it. */
  stands(c) {
    const [facts, todo] = STANDS[c.on ? c.agent : 'away'] ?? STANDS.off;
    return { facts: c.on ? facts : '', todo: c.on ? todo : '' };
  },
};

/** In Personal's page: how many computers Work has, and taking them all away. No name comes here. count: how many there were as the desk loaded. */
export function workComputersRow({ el, fill, words, line, hear }, count) {
  if (!count) return null;
  const { node: under, say } = line(
      el(
        'small',
        { class: 'card-fade' },
        `${count === 1 ? 'One computer is' : `${count} computers are`} paired with Work`,
      ),
    ),
    actions = el('div', { class: 'set-actions' });
  const usual = () => fill(actions, words(count === 1 ? 'Remove it…' : 'Remove them…', ask));
  function ask() {
    say(
      `${count === 1 ? 'It then answers' : 'They then answer'} no more chats in Work, until you pair a computer there again.`,
      {
        stay: true,
      },
    );
    const keep = words('Keep', () => {
      say(`${count === 1 ? 'It stays' : 'They stay'} paired.`);
      usual();
      actions.firstChild.focus();
    });
    fill(
      actions,
      words(
        'Remove',
        async (e) => {
          e.currentTarget.disabled = keep.disabled = true;
          const r = await api('/desk/api/computers/work', { method: 'DELETE' }).catch(() => null);
          if (!r?.ok) {
            usual();
            return say('That didn’t work. Try again.', { bad: true });
          }
          const gone = 'Removed. Work has no computer any more.';
          fill(actions);
          say(gone, { stay: true });
          hear(gone);
        },
        { class: 'plain danger' },
      ),
      keep,
    );
    keep.focus();
  }
  usual();
  return el(
    'div',
    { class: 'set-row' },
    el('span', { class: 'set-what' }, el('span', { class: 'set-name' }, 'In Work'), under),
    actions,
  );
}
