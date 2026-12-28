// A repo board whose code has moved on: a popup that shows the board as it is beside the way it would be, and what's new,
// changed or gone. The server reads the repo again and works it out (src/repos/repo-renew.js). Nothing changes until they say so.
import { TOP, mostOf } from '../boards/grow-rules.js';
import { boardMap, drawing } from '../boards/map.js';
import { api } from '../shared/api.js';
import { fadeAway } from '../shared/fading.js';
import { showWindow } from '../shared/typing.js';

const call = async (path, method = 'GET') => {
  try {
    const r = await api(path, { method }),
      j = await r.json().catch(() => ({}));
    return { ...j, ok: r.ok, error: r.ok ? '' : j.error || 'That didn’t work. Try again in a moment.' };
  } catch {
    return { ok: false, error: 'You seem to be offline.' };
  }
};
const some = (n, one) => `${n.toLocaleString()} ${n === 1 ? one : `${one}s`}`;
/** "2 new, 5 changed and 1 gone file", from { new, changed, gone }. */
export function filesSaid(files) {
  const all = Object.entries(files).filter(([, n]) => n),
    last = all.at(-1)?.[1];
  return all.length
    ? `${all
        .map(([k, n]) => `${n.toLocaleString()} ${k}`)
        .join(', ')
        .replace(/, ([^,]*)$/, ' and $1')} ${last === 1 && all.length === 1 ? 'file' : 'files'}`
    : '';
}
/** What an update does, in one line. */
export function newsSaid({ news, cords }) {
  const parts = [
    ['new', news.new.length],
    ['changed', news.changed.length],
    ['gone', news.gone.length],
  ]
    .filter(([, n]) => n)
    .map(([k, n]) => `${n} ${k}`);
  return parts.length ? parts.join(', ') : cords.new || cords.gone ? 'Only cords change' : 'No card changes';
}

/**
 * id, layout: the board, and how it is now. lookOf(pane): its { title, icon, accent }. can(): nothing of theirs is unsaved.
 * room(n): asks them for room for n cards in all, true once it's made and saved. done(board, said): it's updated, and this is the board as saved. restore: what gets the focus back.
 */
export function openNews({ el, fill, iconButton, icon }, { id, layout, lookOf, can, room, done, restore }) {
  const at = `/desk/api/boards/${id}/repo`;
  const was = el('div', { class: 'news-map' }),
    now = el('div', { class: 'news-map' }),
    list = el('div', { class: 'news-list', tabindex: '0', role: 'group', 'aria-label': 'What changed' });
  const says = el('p', { class: 'quiet', id: 'news-says', role: 'status' });
  const keep = el('button', { type: 'button', class: 'plain', onclick: () => dialog.close() }, 'Not now'),
    yes = el('button', { type: 'button', class: 'save', disabled: true, onclick: go }, 'Update the board');
  const dialog = el(
    'dialog',
    { class: 'connect settings news', 'aria-labelledby': 'news-title', 'aria-describedby': 'news-says' },
    el(
      'div',
      { class: 'connect-body' },
      el(
        'header',
        {},
        el('h2', { id: 'news-title' }, 'What changed in the code'),
        iconButton('close', 'Close', () => dialog.close()),
      ),
      el(
        'div',
        { class: 'tidy-maps' },
        ...[
          ['Now', was],
          ['Updated', now],
        ].map(([word, box]) => el('figure', {}, box, el('figcaption', {}, word))),
      ),
      list,
      el('div', { class: 'tidy-end' }, says, el('div', { class: 'key-actions' }, keep, yes)),
    ),
  );
  let ready = null;

  const map = (l, name, marks) => {
    const svg = boardMap(drawing(l, lookOf), name);
    for (const [k, ids] of Object.entries(marks))
      for (const x of ids) svg.querySelector(`[data-id="${CSS.escape(x)}"]`)?.classList.add(`is-${k}`);
    return svg;
  };
  const trouble = (text) => {
    dialog.removeAttribute('aria-busy');
    says.textContent = text;
    says.classList.add('bad');
  };
  function draw(r) {
    ready = r;
    dialog.removeAttribute('aria-busy');
    const { news } = r,
      ids = (l) => l.map((x) => x.card).filter(Boolean);
    fill(was, map(layout, 'The board as it is', { changed: ids(news.changed), gone: ids(news.gone) }));
    fill(now, map(r.layout, 'The board, updated', { changed: ids(news.changed), new: ids(news.new) }));
    const row = (kind) => (x) =>
      el(
        'li',
        {},
        el('b', {}, x.name),
        x.files ? el('span', {}, kind === 'new' ? some(x.files.new, 'file') : filesSaid(x.files)) : null,
        x.says ? el('small', { title: x.says }, x.says) : null,
      );
    const group = (kind, word, all) =>
      all.length
        ? el(
            'section',
            { class: `is-${kind}` },
            el('h3', {}, `${word} (${all.length})`),
            el('ul', {}, all.map(row(kind))),
          )
        : null;
    const all = r.layout.panes.length + news.noRoom.length,
      more = news.noRoom.length > 0 && mostOf(r.layout) < TOP;
    const left = [
      news.noRoom.length
        ? `There’s no room for ${some(news.noRoom.length, 'more card')} (${news.noRoom.map((x) => x.name).join(', ')}): ${mostOf(r.layout)} is the most${more ? ' for now' : ''}.`
        : '',
      r.cords.hers
        ? `${some(r.cords.hers, 'cord')} of yours on a card that’s gone ${r.cords.hers === 1 ? 'goes' : 'go'} with it.`
        : '',
      r.guess ? 'GitHub doesn’t have the old version any more, so a file counts as changed when its length did.' : '',
    ].filter(Boolean);
    fill(
      list,
      group('new', 'New', news.new),
      group('changed', 'Changed', news.changed),
      group('gone', 'Gone', news.gone),
      !news.new.length && !news.changed.length && !news.gone.length
        ? el('p', { class: 'quiet' }, 'Only other files changed, like texts or tests, so every card stays as it is.')
        : null,
      ...left.map((t) => el('p', { class: 'quiet' }, t)),
      more
        ? el(
            'button',
            {
              type: 'button',
              class: 'plain',
              onclick: async () => {
                yes.disabled = true;
                if (await room(Math.min(all, TOP))) void look();
                else yes.disabled = false;
              },
            },
            'Make room for them',
          )
        : null,
    );
    says.textContent = `${newsSaid(r)}. Free, no AI. Your cards stay where you put them, and you can take it back.`;
    yes.disabled = false;
  }
  async function look() {
    dialog.setAttribute('aria-busy', 'true');
    says.textContent = 'Reading the code on GitHub. Nothing on the board changes yet.';
    fill(was, map(layout, 'The board as it is', {}));
    fill(now, el('span', { class: 'news-wait' }));
    let r = await call(`${at}/plan`, 'POST');
    while (r.ok && r.step === 'reading' && dialog.open) {
      await new Promise((t) => setTimeout(t, 700));
      r = await call(`${at}/plan`);
    }
    if (!dialog.open) return;
    if (!r.ok || r.step !== 'ready') return trouble(r.error || r.problem || 'That didn’t work. Try again in a moment.');
    draw(r);
  }
  async function go() {
    yes.disabled = true;
    yes.setAttribute('aria-busy', 'true');
    const r = (await can())
      ? await call(`${at}/update`, 'POST')
      : { error: 'The board couldn’t be saved just now, so nothing changed. Try again in a moment.' };
    yes.removeAttribute('aria-busy');
    if (!r.ok) {
      trouble(r.error);
      yes.disabled = false;
      return;
    }
    dialog.close();
    done(r.board, newsSaid(ready));
  }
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
  keep.focus();
  look();
  return dialog;
}
