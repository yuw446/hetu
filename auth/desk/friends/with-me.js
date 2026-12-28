// "Shared with me": the boards that others share with whoever is signed in here, until they end it (src/friends/stays.js). Each opens as a page of its own, at the friends' address.
import { fadeAway } from '../shared/fading.js';
import { api } from '../shared/api.js';
import { icon } from '../shared/icons.js';
import { showWindow } from '../shared/typing.js';

/** list(): [{ id, title, by, ready }], as Hetu said last. */
export function openWithMe({ el, fill, iconButton }, { list }) {
  const rows = el('ul', { class: 'card-pick with-me' }),
    said = el('p', { class: 'said', role: 'status', hidden: true });
  /** The tab is opened with the press, or the browser would hold it back. */
  async function go(x, button) {
    const tab = window.open('about:blank', '_blank');
    button.setAttribute('aria-busy', 'true');
    said.hidden = true;
    let got = {};
    try {
      const r = await api('/desk/api/friends/shared', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ id: x.id }),
      });
      got = await r.json();
    } catch {
      got = { error: 'Hetu can’t be reached. You may be offline.' };
    }
    button.removeAttribute('aria-busy');
    if (got.link && tab) {
      tab.opener = null;
      return tab.location.replace(got.link);
    }
    if (got.link) return location.assign(got.link); // no tabs here, as in an app on the Home Screen
    tab?.close();
    said.textContent = got.error || 'That didn’t work. Try again in a moment.';
    said.hidden = false;
  }
  function draw() {
    const all = list();
    fill(
      rows,
      ...(all.length
        ? all.map((x) => {
            const open = el(
              'button',
              { type: 'button', disabled: !x.ready || null, onclick: () => go(x, open) },
              icon('board'),
              el(
                'span',
                {},
                x.title,
                el('small', {}, x.ready ? `From ${x.by}` : `From ${x.by}, who has to look at it first`),
              ),
              x.ready ? icon('open') : null,
            );
            return el('li', {}, open);
          })
        : [el('li', { class: 'none' }, 'Nothing is shared with you now.')]),
    );
  }
  const dialog = el(
    'dialog',
    { class: 'connect with-me-look', 'aria-labelledby': 'with-me-head' },
    el(
      'div',
      { class: 'connect-body' },
      el(
        'header',
        {},
        el('h2', { id: 'with-me-head' }, 'Shared with me'),
        iconButton('close', 'Close', () => dialog.close()),
      ),
      rows,
      said,
    ),
  );
  draw();
  let drawn = JSON.stringify(list());
  const looking = setInterval(() => {
    if (JSON.stringify(list()) === drawn) return;
    drawn = JSON.stringify(list());
    draw();
  }, 1500);
  dialog.addEventListener('close', () => {
    clearInterval(looking);
    fadeAway(dialog);
  });
  document.body.append(dialog);
  showWindow(dialog);
}
