// What friends may do while the owner presents, as two ticks in "Share live…" (friends-window.js): try a copy of their own, and see where everybody points. Neither is there in Work together.

/** what: what the window asks for. live(): what's shown of this board now, or null. call, news, wrong, soon: of the window. */
export function makePicks({ el, what, live, call, news, wrong, soon }) {
  const tick = () => el('input', { type: 'checkbox', checked: true }),
    copy = tick(),
    pointers = tick(),
    row = (box, name, says) =>
      el(
        'label',
        { class: 'site-pick spread show-copy' },
        box,
        el('span', { class: 'share-name' }, el('b', {}, name), el('small', {}, says)),
      ),
    rows = [
      row(copy, 'They may try it themselves', 'On a copy in their own browser. Nothing they do reaches your board.'),
      row(pointers, 'Friends’ pointers', 'You all see where each points, by name.'),
    ];
  copy.addEventListener('change', () => {
    what.copy = copy.checked;
    soon(0);
  });
  // It counts at once, also while it's shown: it shows nobody more of the board.
  pointers.addEventListener('change', async () => {
    what.pointers = pointers.checked;
    if (!live()) return;
    const r = await call('pointers', { on: what.pointers });
    if (r.ok) return news(r.now ?? null);
    what.pointers = pointers.checked = !what.pointers;
    wrong(r.error);
  });
  return {
    rows,
    /** As it was chosen before. */
    take(chosen) {
      copy.checked = chosen.copy;
      pointers.checked = chosen.pointers;
    },
    draw: () => rows.forEach((x) => (x.hidden = !!what.together)),
  };
}
