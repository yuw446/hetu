// What keeps the Claude Code on a computer from answering in a card's chat, and what to do about it there.

const EXE = '& "$env:USERPROFILE\\.local\\bin\\claude.exe"';
/** What a person does at that computer before Claude Code can answer, by what it needs (src/clients.js): what's wrong, what to do, and the lines for a terminal,
 *  on a Mac or Linux and on Windows. It's named by where its installer puts it, since a terminal may not look there. */
export const NEEDS = {
  missing: [
    'isn’t installed on',
    'The Claude app doesn’t count: this is the program for the terminal. Open one there and run these, one after the other:',
    ['curl -fsSL https://claude.ai/install.sh | bash', '~/.local/bin/claude auth login'],
    ['irm https://claude.ai/install.ps1 | iex', `${EXE} auth login`],
  ],
  old: [
    'is too old for this on',
    'Open a terminal there and run:',
    ['~/.local/bin/claude update || claude update'],
    [`${EXE} update`],
  ],
  signin: [
    'isn’t signed in with a Claude plan on',
    'Open a terminal there and run this. Your browser opens to sign in:',
    ['~/.local/bin/claude auth login || claude auth login'],
    [`${EXE} auth login`],
  ],
  account: [
    'isn’t signed in with your account for work on',
    'There, open Settings from the five dots and choose the account under AI. If it was another one before, sign in with that again in Claude Code.',
    [],
    [],
  ],
};

/** Under a chat that only Claude Code answers, with no computer for it. desk: { work: it's in Work, computers(): opens their page in Settings }. */
export const nobody = ({ el }, desk) =>
  desk.work
    ? [
        el('span', {}, 'Claude Code on a computer paired with Work answers here, and none is yet.'),
        el('button', { type: 'button', class: 'talk-word', onclick: () => desk.computers() }, 'Add a computer…'),
      ]
    : el('span', {}, 'Only Claude Code on a computer of yours answers here, and none is connected.');

/** wrong(words): a notice, as every problem in a chat is shown. { there, on, windows }: what it needs, on which computer. asked: a message waits for it. */
export function makeNeeds({ el, icon, iconButton }) {
  /** What someone has to do at that computer first, with the lines to copy. */
  return function needs(wrong, { there, on, windows }, asked) {
    const [what, how, unix, win] = NEEDS[there],
      lines = windows ? win : unix;
    return wrong(`Claude Code ${what} ${on}. ${how}`).appendChild(
      el(
        'div',
        { class: 'talk-do' },
        lines.map((x) => {
          const b = iconButton('copy', 'Copy this line', async () => {
              try {
                await navigator.clipboard.writeText(x);
                b.replaceChildren(icon('check'));
                setTimeout(() => b.replaceChildren(icon('copy')), 1600);
              } catch {
                getSelection().selectAllChildren(code);
              }
            }),
            code = el('code', { tabindex: '0' }, x);
          return el('div', { class: 'talk-line' }, code, b);
        }),
        el(
          'p',
          {},
          asked
            ? 'After that, your message goes by itself in a minute or two.'
            : 'After that, it’s ready here in a minute or two.',
        ),
      ),
    ).parentNode;
  };
}
