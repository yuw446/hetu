// "Paste an artifact": brings in an artifact from Claude or a page from ChatGPT's canvas, as copied or downloaded.
import { guardDialog } from '../shared/leaf.js';
import { fadeAway } from '../shared/fading.js';
import { showWindow } from '../shared/typing.js';

export function openPaste({ el, iconButton, restore, paste, added }) {
  const dialog = el('dialog', { class: 'connect settings paste', 'aria-labelledby': 'paste-title' });
  const said = el('p', { class: 'said', role: 'status' });
  const code = el('textarea', {
    rows: '9',
    required: true,
    spellcheck: 'false',
    autocapitalize: 'off',
    autocomplete: 'off',
    placeholder: 'A page (HTML) or a React file',
  });
  const name = el('input', {
    type: 'text',
    maxlength: '60',
    autocomplete: 'off',
    placeholder: 'From its code, if left empty',
  });
  const file = el('input', { type: 'file', accept: '.html,.htm,.jsx,.tsx,.js,.ts,.txt,.svg' });
  const save = el('button', { type: 'submit', class: 'save' }, 'Add to the board');
  const say = (text, bad = false) => {
    said.textContent = text;
    said.classList.toggle('bad', bad);
  };
  async function read(f) {
    if (!f) return;
    if (f.size > 1024 * 1024) return say('That file is too long for a card.', true);
    code.value = await f.text();
    name.value ||= f.name.replace(/\.\w+$/, '').slice(0, 60);
    say('');
  }
  file.addEventListener('change', () => read(file.files[0]));
  const form = el(
    'form',
    {
      class: 'key-form',
      onsubmit: async (e) => {
        e.preventDefault();
        say('Adding it…');
        save.disabled = true;
        const r = await paste(code.value, name.value);
        save.disabled = false;
        if (!r.ok) {
          say(r.error || 'That didn’t work. Try again.', true);
          return code.focus();
        }
        dialog.close();
        added(r.made);
      },
    },
    el('label', {}, el('span', {}, 'Its code'), code),
    el(
      'div',
      { class: 'paste-two' },
      el('label', {}, el('span', {}, 'Or a file'), file),
      el('label', {}, el('span', {}, 'Name'), name),
    ),
    el('div', { class: 'key-actions' }, save),
  );
  dialog.append(
    el(
      'div',
      { class: 'connect-body' },
      el(
        'header',
        {},
        el('h2', { id: 'paste-title' }, 'Paste an artifact'),
        iconButton('close', 'Close', () => leave()),
      ),
      el(
        'p',
        { class: 'quiet' },
        'In Claude or ChatGPT, open the artifact or canvas, copy its code and paste it here. It becomes a card that keeps what you do in it. To plug cords into it, ask Claude to give it inlets and outlets.',
      ),
      form,
      said,
    ),
  );
  dialog.addEventListener('dragover', (e) => {
    if (e.dataTransfer?.types.includes('Files')) e.preventDefault();
  });
  dialog.addEventListener('drop', (e) => {
    if (e.dataTransfer?.files.length) {
      e.preventDefault();
      read(e.dataTransfer.files[0]);
    }
  });
  const leave = guardDialog({ el, iconButton }, dialog, () =>
    code.value.trim() && !save.disabled
      ? {
          title: 'Add this to the board?',
          text: 'It isn’t on a board yet. If you close now, the code you put in here is gone.',
          save: 'Add to the board',
          go: () => {
            form.requestSubmit();
            return false;
          },
        }
      : null,
  ); // the form says how it went
  dialog.addEventListener('keydown', (e) => e.stopPropagation()); // the board's own keys stay out of it
  dialog.addEventListener('close', () => {
    fadeAway(dialog);
    if (restore?.isConnected) restore.focus({ preventScroll: true });
  });
  document.body.append(dialog);
  showWindow(dialog, code);
  return dialog;
}
