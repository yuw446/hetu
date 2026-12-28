// What keeps the Claude Code on a computer from answering in a card's chat, and what to do about it there.

/** What a person does at that computer before Claude Code can answer, by what it needs (src/clients.js). It's named by where its installer puts it, since a terminal may not look there. */
export const NEEDS = {
  missing: [
    'isn’t installed',
    'The Claude app doesn’t count: this is the program for the terminal. Open one there and run these, one after the other:',
    ['curl -fsSL https://claude.ai/install.sh | bash', '~/.local/bin/claude auth login'],
  ],
  old: ['is too old for this', 'Open a terminal there and run:', ['~/.local/bin/claude update || claude update']],
  signin: [
    'isn’t signed in with a Claude plan',
    'Open a terminal there and run this. Your browser opens to sign in:',
    ['~/.local/bin/claude auth login || claude auth login'],
  ],
};

/** wrong(words): a notice, as every problem in a chat is shown. on: the computer's name. asked: a message waits for it. */
export function makeNeeds({ el, icon, iconButton }) {
  /** What someone has to do at that computer first, with the lines to copy. */
  return function needs(wrong, there, on, asked) {
    const [what, how, lines] = NEEDS[there];
    return wrong(`Claude Code ${what} on ${on}. ${how}`).appendChild(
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
