// "Translate to code…" in a stack's menu: a window that says which of its cards go along as objects in code, and what stays and why, and saves the
// folder as a zip. The server puts it together (src/boards/as-code.js).
import { typeIcon } from '../cards/dress.js';
import { accentFor } from '../cards/kinds.js';
import { fadeAway } from '../shared/fading.js';
import { icon } from '../shared/icons.js';
import { api } from '../shared/api.js';
import { showWindow } from '../shared/typing.js';

const FAILED = 'That didn’t work. Try again in a moment.';
const ask = async (path, options) => {
  try {
    const r = await api(path, options);
    if (r.ok) return { r };
    return { status: r.status, error: (await r.json().catch(() => ({}))).error || FAILED };
  } catch {
    return { error: 'You seem to be offline.' };
  }
};

/** Show what the folder of this stack would hold, and save it. Answers an error in words, or ''. */
export async function openAsCode({ el, fill, iconButton, board, stack, restore }) {
  const at = `/desk/api/boards/${encodeURIComponent(board.id)}/stacks/${encodeURIComponent(stack.id)}/code`;
  const look = async () => {
    const { r, error } = await ask(at);
    return error ? { error } : r.json();
  };
  let now = await look();
  if (now.error) return now.error;

  const body = el('div', {
      class: 'code-lists',
      tabindex: '0',
      role: 'region',
      'aria-label': 'What goes in the folder',
    }),
    says = el('p', { role: 'status' });
  const row = (name, small, app) =>
    el(
      'li',
      app ? { style: { '--accent': accentFor(app) } } : {},
      app ? icon(typeIcon(app)) : null,
      el('b', {}, name),
      small ? el('span', { class: 'code-note' }, small) : null,
    );
  const part = (head, about, rows, cls = '') =>
    rows.length
      ? el('section', { class: cls }, el('h3', {}, head), about ? el('p', {}, about) : null, el('ul', {}, rows))
      : null;
  /** What to look at in a card before the folder goes to someone else. */
  const seen = ({ name, app, found }) => {
    const all = [...new Map(found.map((f) => [f.what + f.where, f])).values()];
    return row(
      name,
      all.map((f) => `${f.what[0].toUpperCase()}${f.what.slice(1)}, in ${f.where}: “${f.at}”`).join('\n'),
      app,
    );
  };
  function draw() {
    const { goes, stays, left, openings, cords, looked } = now,
      given = goes.filter((c) => c.given),
      also = [cords ? 'the cords between them' : '', goes.some((c) => c.saved) ? 'what they saved' : '']
        .filter(Boolean)
        .join(' and ');
    fill(
      body,
      part(
        'Look before you pass it on',
        '',
        [
          ...looked.map(seen),
          ...given.map((c) => row(c.name, 'From someone else’s file. Ask its maker first.', c.app)),
        ],
        'look-first',
      ),
      part(
        goes.length === 1 ? '1 card goes along' : `${goes.length} cards go along`,
        also ? `With ${also}.` : '',
        goes.map((c) => row(c.name, c.kept ? `Without what it saved, which has ${c.kept} in it.` : '', c.app)),
        'goes-along',
      ),
      part(
        stays.length === 1 ? '1 card stays here' : `${stays.length} cards stay here`,
        '',
        stays.map((c) => row(c.name, c.why, c.app)),
      ),
      part(
        left.length === 1 ? '1 cord stays here' : `${left.length} cords stay here`,
        '',
        left.map((c) => row(`${c.from} to ${c.to}`, c.why)),
      ),
      part(
        'Comes in from outside',
        'In the folder these are open ends, for something of your own.',
        openings.map((o) => row(o.name, o.last ? 'Starts with what came in last.' : 'Starts empty.', o.app)),
      ),
    );
    save.disabled = !goes.length;
    says.textContent = goes.length
      ? `${stays.length ? `${stays.length === 1 ? '1 card stays' : `${stays.length} cards stay`} here. ` : ''}The folder is a zip, and runs with Node, without Hetu.`
      : 'None of these cards can be translated yet.';
  }
  const save = el(
    'button',
    {
      type: 'button',
      class: 'save',
      onclick: async () => {
        save.disabled = true;
        const { r, status, error } = await ask(at, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ stamp: now.stamp }),
        });
        if (status === 409) {
          const again = await look();
          if (!again.error) {
            now = again;
            draw();
            says.textContent = 'The stack just changed, so here is what goes along now.';
            return;
          }
        }
        save.disabled = false;
        if (error) {
          says.textContent = error;
          return;
        }
        const url = URL.createObjectURL(await r.blob());
        el('a', { href: url, download: now.file }).click();
        setTimeout(() => URL.revokeObjectURL(url), 60_000);
        says.textContent = `Saved as ${now.file}. Its README says how to run it.`;
      },
    },
    'Download',
  );
  const dialog = el(
    'dialog',
    { class: 'connect settings as-code', 'aria-labelledby': 'as-code-title' },
    el(
      'div',
      { class: 'connect-body' },
      el(
        'header',
        {},
        el('h2', { id: 'as-code-title' }, `Translate “${now.name}” to code`),
        iconButton('close', 'Close', () => dialog.close()),
      ),
      body,
      el('div', { class: 'tidy-end' }, says, el('div', { class: 'key-actions' }, save)),
    ),
  );
  draw();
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
  showWindow(dialog);
  return '';
}
