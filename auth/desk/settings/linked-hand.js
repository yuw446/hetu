// For an app whose maker wants to know Hetu first (Google, for Gmail): what to set up there once, and the ID and secret it gives, in the form that
// connects an app (linked.js). Once Hetu has them the form is a single line. They go to the server and are never shown again.
import { icon } from '../shared/icons.js';
import { copyRow } from './connect.js';

/** Answers { node, draw(its), value() }. its: { page, at, back, set } of the chosen app, or null when it wants nothing of the kind. */
export function handForm({ el, words, field, input }) {
  const node = el('div', { class: 'app-hand', hidden: true }),
    id = input({ maxlength: '200', placeholder: '….apps.googleusercontent.com' }),
    secret = input({
      type: 'password',
      autocomplete: 'new-password',
      maxlength: '200',
      placeholder: 'Paste the secret',
      'data-1p-ignore': true,
      'data-lpignore': 'true',
    });
  let open = false;
  function draw(its, anew = false) {
    node.hidden = !its;
    open = !!its && (!its.set || anew);
    id.required = secret.required = open;
    if (!its) return node.replaceChildren();
    if (!open)
      return node.replaceChildren(
        el(
          'p',
          { class: 'quiet win-note' },
          `${its.at} knows this Hetu already. `,
          words('Use another ID', () => {
            draw(its, true);
            id.focus();
          }),
        ),
      );
    node.replaceChildren(
      el(
        'ol',
        { class: 'app-steps' },
        el(
          'li',
          {},
          el(
            'a',
            { href: its.page, target: '_blank', rel: 'noopener noreferrer' },
            `Open the setup page at ${its.at}`,
            icon('open'),
          ),
          el('small', {}, 'Make a new project there, for a web application.'),
        ),
        el('li', {}, 'Add this as the redirect URI:', copyRow(el, its.back, 'the address')),
        el(
          'li',
          {},
          'Paste the ID and secret it gives you:',
          el('div', { class: 'key-other' }, field('Client ID', id), field('Client secret', secret)),
        ),
      ),
    );
  }
  return {
    node,
    draw,
    value: () => (open ? { client: { id: id.value.trim(), secret: secret.value.trim() } } : {}),
  };
}
