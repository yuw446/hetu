// The privacy notice and the user agreement on the desk: a card with the short summary, on the board a new person starts with
// (src/boards/welcome.js), and a page in Settings. The texts themselves are pages of their own (src/people/terms.js).
const PAGES = [
  ['privacy', '/privacy', 'Privacy notice', 'shield'],
  ['agreement', '/terms', 'User agreement', 'book'],
];
const said = (el, tag, text) =>
  el(
    tag,
    {},
    text.split('**').map((t, i) => (i % 2 ? el('b', {}, t) : t)),
  );
const dayOf = (at) => new Date(at).toLocaleDateString(undefined, { dateStyle: 'medium' });
/** When they agreed, or that the owner isn't asked. '' when there's no record of either. */
const agreedOn = (terms) =>
  terms.owner
    ? 'You run this Hetu, so you’re not asked to agree.'
    : terms.agreed
      ? `You agreed on ${dayOf(terms.agreed)}.`
      : '';

/** Without the first point, which is for people who haven't signed in. terms: what the server gives (forDesk in src/people/terms.js), or null. */
export function termsView({ el, icon }, terms) {
  if (!terms)
    return el('div', { class: 'gone' }, el('p', {}, 'There’s no privacy notice here yet. You can close this card.'));
  const links = el(
    'ul',
    { class: 'card-pick' },
    PAGES.map(([, href, name, sign]) =>
      el(
        'li',
        {},
        el(
          'button',
          { type: 'button', role: 'link', onclick: () => window.open(href, '_blank', 'noopener') },
          icon(sign),
          el('span', {}, name),
        ),
      ),
    ),
  );
  return el(
    'div',
    { class: 'card-root terms-card' },
    el(
      'div',
      { class: 'card-look text', tabindex: '0', role: 'group', 'aria-label': 'Your privacy, in short' },
      terms.short.privacy.slice(1, -1).map((l) => said(el, 'p', l)),
      links,
    ),
  );
}
/** The rows of the page in Settings. */
export const termsRows = ({ el, icon }, terms) =>
  el(
    'div',
    { class: 'set-page' },
    PAGES.map(([, href, name]) =>
      el(
        'div',
        { class: 'set-row' },
        el('span', { class: 'set-what' }, el('span', { class: 'set-name' }, name)),
        el(
          'div',
          { class: 'set-actions' },
          el('a', { class: 'plain', href, target: '_blank', rel: 'noopener' }, 'Read', icon('open')),
        ),
      ),
    ),
    el('p', { class: 'quiet win-note' }, `Last changed ${dayOf(`${terms.date}T12:00:00`)}. ${agreedOn(terms)}`.trim()),
  );
