// What the Hetu menu says in a small box under its button, for things that are done somewhere else.
export function makeMenuSays({ el, fill, ui, S, closeConfirm }) {
  function say(label, words, ...more) {
    const r = ui.menuButton.getBoundingClientRect();
    fill(
      ui.confirm,
      ...words.map((w) => el('p', {}, ...w)),
      el(
        'div',
        { class: 'confirm-actions' },
        el('button', { type: 'button', class: 'quiet', onclick: closeConfirm }, more.length ? 'Not now' : 'Close'),
        ...more,
      ),
    );
    Object.assign(ui.confirm.style, { left: `${Math.max(8, r.left)}px`, top: `${r.bottom + 8}px` });
    ui.confirm.setAttribute('aria-label', label);
    ui.confirm.hidden = false;
    ui.confirm.querySelector('.quiet').focus();
  }
  /** The file is a board from someone's Hetu, which goes on a desk of one's own: say how. */
  const sayShared = () =>
    say(
      'Sign in to install this board',
      [
        [
          'This board comes from someone’s Hetu. To install it, sign in with the Google account that was invited. Then choose ',
          el('b', {}, 'Install a board from a file…'),
          ' in the Hetu menu.',
        ],
      ],
      el('button', { type: 'button', onclick: () => (location.href = '/login') }, 'Sign in'),
    );
  /** Boards open without internet from the Mac app, which a page can't start: say where that is. */
  function sayOffline() {
    const all = S.keepers || [],
      kept = all.filter((c) => c.boards.length),
      names = (list) => new Intl.ListFormat('en', { type: 'disjunction' }).format(list.map((c) => c.name));
    say('Open boards without internet', [
      kept.length
        ? [
            `On ${names(kept)}, click the Hetu icon in the Mac’s own menu bar, at the top right of the screen. Then choose `,
            el('b', {}, 'Open Hetu Offline'),
            '.',
          ]
        : [
            'No board is kept on a computer yet. Right-click a board’s tab and choose ',
            el('b', {}, `Keep on ${names(all)}`),
            '.',
          ],
      ['Cards on Claude or another online AI can’t answer there. A model on that computer, such as gemma, can.'],
    ]);
  }
  return { sayShared, sayOffline };
}
