// The library on the desk: the popup that names what's kept, for saving cards and for renaming. What's in the library, and
// new cards made from it, are src/cards/library.js's.
import { fadeAway } from '../shared/fading.js';
import { showWindow } from '../shared/typing.js';

const call = async (path = '', method = 'GET', body) => {
  try {
    const r = await fetch(`/desk/api/library${path}`, {
      method,
      headers: body ? { 'content-type': 'application/json' } : {},
      body: body ? JSON.stringify(body) : undefined,
    });
    const j = await r.json().catch(() => ({}));
    return {
      ...j,
      ok: r.ok,
      gone: r.status === 404,
      error: r.ok ? '' : j.error || 'That didn’t work. Try again in a moment.',
    };
  } catch {
    return { ok: false, error: 'You seem to be offline.' };
  }
};
export { call };

const TIP =
  'A copy goes in the library: settings, prompts, code and the cords between the cards. Answers, notes, permissions and what isn’t ticked stay out. A Locked or Private mark goes along. Changing the card later doesn’t change the copy.';

/**
 * Asks for a name. title: the popup's. name: to start with. ways: what can be done with it, the main one first, as
 * [words, go(name)]; go answers { ok, error }. about: whether to explain what's kept. restore: where the focus goes after.
 * asks: more to choose, under the name (library-keeps.js). note: what to know before saying yes. most: how long the name may be.
 */
export function openName({
  el,
  iconButton,
  title,
  name,
  ways,
  about = true,
  restore = null,
  asks = null,
  note = '',
  most = 60,
}) {
  const dialog = el('dialog', { class: 'connect settings keep', 'aria-labelledby': 'keep-title' }),
    said = el('p', { class: 'said', role: 'status' });
  const input = el('input', {
    type: 'text',
    maxlength: String(most),
    required: true,
    autocomplete: 'off',
    enterkeyhint: 'done',
    value: name,
  });
  const say = (text, bad = false) => {
    said.textContent = text;
    said.classList.toggle('bad', bad);
  };
  async function go(how) {
    if (!input.reportValidity()) return;
    if (!input.value.trim()) {
      input.value = '';
      input.reportValidity();
      return;
    }
    for (const b of buttons) b.disabled = true;
    say('Saving…');
    const r = await how(input.value.trim());
    for (const b of buttons) b.disabled = false;
    if (!r.ok) {
      say(r.error, true);
      return input.focus();
    }
    dialog.close();
  }
  const buttons = ways.map(([words, how], i) =>
    el(
      'button',
      i ? { type: 'button', class: 'plain', onclick: () => go(how) } : { type: 'submit', class: 'save' },
      words,
    ),
  );
  dialog.append(
    el(
      'div',
      { class: 'connect-body' },
      el(
        'header',
        {},
        el('h2', { id: 'keep-title' }, title),
        iconButton('close', 'Close', () => dialog.close()),
      ),
      el(
        'form',
        {
          class: 'keep-form',
          novalidate: true,
          onsubmit: (e) => {
            e.preventDefault();
            go(ways[0][1]);
          },
        },
        el('label', {}, el('span', {}, 'Name'), input),
        asks,
        note ? el('p', { class: 'keep-note' }, note) : null,
        el(
          'div',
          { class: 'keep-row' },
          buttons,
          said,
          about
            ? el(
                'span',
                { class: 'card-info' },
                iconButton('info', 'What’s kept', () => {}, {
                  'aria-expanded': 'false',
                  'aria-describedby': 'keep-tip',
                }),
                el('span', { class: 'card-tip', id: 'keep-tip', role: 'tooltip' }, TIP),
              )
            : null,
        ),
      ),
    ),
  );
  let pressed = null;
  dialog.addEventListener('pointerdown', (e) => {
    pressed = e.target;
  });
  dialog.addEventListener('click', (e) => {
    if (e.target === dialog && pressed === dialog) dialog.close();
  });
  dialog.addEventListener('keydown', (e) => e.stopPropagation()); // the board's own keys stay out of it
  dialog.addEventListener('close', () => {
    fadeAway(dialog);
    if (restore?.isConnected) restore.focus({ preventScroll: true });
  });
  document.body.append(dialog);
  showWindow(dialog, input);
  if (document.activeElement === input) input.select(); // in Safari choosing the text gives it the focus
  return dialog;
}
