// "Connect your AI": the popup that says how to add Hetu (or the apps this person has) to their AI, over MCP.
// The addresses come from the server (APP_<NAME>_RESOURCES), so they are always the ones sign-in accepts.
//
// Sign-in accepts Claude's own return addresses and programs on this computer (okRedirect in src/people/core.js), so the steps
// are for Claude. An AI allowed there later gets its own section here.
import { fadeAway } from '../shared/fading.js';
import { showWindow } from '../shared/typing.js';

const CLAUDE_CONNECTORS = 'https://claude.ai/customize/connectors';

/** The Claude Code command that adds one connector, for every project on that computer. */
export const claudeCodeCommand = (c) =>
  `claude mcp add --transport http --scope user ${c.work ? 'hetu-work' : c.name} ${c.url}`;

/** Text to copy, with its button. If the browser won't copy, the text is selected so the keyboard can. */
export function copyRow(el, text, what) {
  const code = el('code', { tabindex: '0' }, text);
  const button = el('button', { type: 'button', 'aria-label': `Copy ${what}` }, 'Copy');
  const said = el('span', { class: 'sr-only', role: 'status' });
  let timer = 0;
  button.addEventListener('click', async () => {
    let done = 'Copied';
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      getSelection().selectAllChildren(code);
      done = 'Selected';
    }
    button.textContent = done;
    said.textContent = done === 'Copied' ? 'Copied' : 'Selected. Copy it with your keyboard.';
    clearTimeout(timer);
    timer = setTimeout(() => {
      button.textContent = 'Copy';
      said.textContent = '';
    }, 2000);
  });
  return el('div', { class: 'copy-row' }, code, button, said);
}

/** Opens the popup. connectors: [{ name, url }], at least one. A person's own Hetu also has { own: true, apps: [names] }, and Work's { work: true }, which goes by a name of its own, since Personal's may be on the same AI. It's removed from the page when it closes. */
export function openConnect({ el, iconButton, labelFor, connectors, email, restore }) {
  const one = connectors.length === 1 ? connectors[0] : null,
    own = connectors.find((c) => c.own); // own: this person's boards, and the apps it names (src/agents/own.js)
  const work = !!one?.work,
    nameOf = (c) => (c.work ? 'Hetu Work' : labelFor(c.name));
  const as = own?.apps?.length
    ? ` It can also use ${new Intl.ListFormat('en-GB').format(own.apps.map(labelFor))} as you, and change or delete things there.`
    : '';
  const whole = connectors.some((c) => c.name === 'hetu'); // Hetu's own address reaches the boards too; an app's reaches that app
  const dialog = el('dialog', { class: 'connect to-ai', 'aria-labelledby': 'connect-title' });
  const link = (href, text) => el('a', { href, target: '_blank', rel: 'noopener noreferrer' }, text);
  dialog.append(
    el(
      'div',
      { class: 'connect-body' },
      el(
        'header',
        {},
        el('h2', { id: 'connect-title' }, 'Connect your AI'),
        iconButton('close', 'Close', () => dialog.close()),
      ),
      el(
        'p',
        {},
        work
          ? 'Claude can look at the boards in Work, add cards to them, change them and plug them in. It can’t reach Work’s notes, keys or custom cards, or anything in Personal.'
          : one?.own
            ? `Claude can look at your boards here, add cards to them, change them and plug them in.${as}`
            : one?.name === 'hetu'
              ? 'Claude can search across your apps, and add, change or delete things in them as you.'
              : one
                ? `Claude can look things up in ${labelFor(one.name)}, and use its tools as you.`
                : `Claude can look things up in your apps, and use their tools as you.${own ? ` It can also work on your boards here.${as && ` Through Hetu’s address it uses ${new Intl.ListFormat('en-GB').format(own.apps.map(labelFor))} too.`}` : ''}`,
      ),
      whole
        ? null
        : el(
            'p',
            {},
            one
              ? `This connects your AI to ${labelFor(one.name)} only. It can’t see or change your boards here.`
              : 'Your AI reaches only the apps you add. It can’t see or change your boards here.',
          ),
      el('h3', {}, one ? 'Address' : 'Addresses'),
      one ? null : el('p', { class: 'quiet' }, 'Each is a connector of its own.'),
      connectors.flatMap((c) => [
        one ? null : el('p', { class: 'copy-label' }, labelFor(c.name)),
        copyRow(el, c.url, `the ${labelFor(c.name)} address`),
      ]),
      own
        ? el(
            'p',
            { class: 'quiet' },
            work
              ? 'Keep Work open in this browser until you’ve pressed Allow. A card that uses an AI waits until you press Start.'
              : 'Hetu’s address reaches your own boards, and nobody else’s. A card that uses an AI waits until you press Start.',
          )
        : null,
      el(
        'div',
        { class: 'connect-ways' },
        el(
          'section',
          {},
          el('h3', {}, 'Claude'),
          el(
            'ol',
            {},
            el('li', {}, 'Open ', link(CLAUDE_CONNECTORS, 'Claude’s connectors'), ' in a browser.'),
            el(
              'li',
              {},
              'Press ',
              el('b', {}, 'Add custom connector'),
              '. It may be under ',
              el('b', {}, '+ Add'),
              '.',
            ),
            el(
              'li',
              {},
              one
                ? ['Name it ', el('b', {}, nameOf(one)), ' and paste the address.']
                : 'Name it after the app and paste that app’s address.',
            ),
            el('li', {}, 'Sign in as ', el('b', {}, email), ' and press ', el('b', {}, 'Allow'), '.'),
          ),
          el(
            'p',
            { class: 'quiet' },
            'It then works in Claude’s phone and desktop apps too. The Free plan holds one custom connector. On a Team or Enterprise plan, an Owner adds it first.',
          ),
        ),
        el(
          'section',
          {},
          el('h3', {}, 'Claude Code'),
          el('p', {}, 'Run this in a terminal:'),
          connectors.map((c) => copyRow(el, claudeCodeCommand(c), `the ${labelFor(c.name)} command`)),
          el(
            'p',
            {},
            'Then type ',
            el('code', {}, '/mcp'),
            ' in Claude Code, choose ',
            one ? el('b', {}, work ? 'hetu-work' : one.name) : 'the app',
            ' and sign in.',
          ),
        ),
      ),
      el('h3', {}, 'ChatGPT, Gemini and others'),
      el('p', {}, 'These can’t connect yet. Hetu’s sign-in only accepts Claude for now.'),
      el('footer', {}, el('a', { href: '/account' }, 'See or end your connections')),
    ),
  );
  // A press on the backdrop closes it (the body covers the rest). Selecting text and letting go outside doesn't.
  let pressed = null;
  dialog.addEventListener('pointerdown', (e) => {
    pressed = e.target;
  });
  dialog.addEventListener('click', (e) => {
    if (e.target === dialog && pressed === dialog) dialog.close();
  });
  dialog.addEventListener('close', () => {
    fadeAway(dialog);
    if (restore?.isConnected) restore.focus({ preventScroll: true });
  });
  document.body.append(dialog);
  showWindow(dialog);
  return dialog;
}
