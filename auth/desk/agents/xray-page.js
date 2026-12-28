// X-ray on a website's page: the label, a link or the picture of a Website card, pressed there or in the panel's "This card", lights the cards behind it and names
// the one where it's changed. The server follows it (src/boards/page-source.js). Where that can't tell, this says so and names the cards between which it's lost.
const keyOf = (parts, x) => (x.part === 'link' ? `link ${parts.filter((y) => y.part === 'link').indexOf(x)}` : x.part);
const HERE = {
  saved: 'Change it here',
  code: 'Change it here, in its settings or its code',
  note: 'Change it here, in the note',
  made: 'It’s made here',
};
/**
 * h: the desk's helpers. see: { sources(card) → { parts, unread } or { error }, board() → { cards: [{ id, name }] }, show(id): bring a card into view, changed(): what's lit is another }.
 * Answers { section(card) → a node for the panel, which looks anew, pick(card, key): 'label', 'link 0' or 'picture', lit(card): as in xray-now.js, or null, drop(card): nothing
 * is picked there, and whether anything was }.
 */
export function makePage({ el, fill, icon }, see) {
  const told = new Map(); // card → the server's last answer
  let picked = null, // { card, key }
    root = null, // { card, node } what the panel shows
    turn = 0,
    seek = false; // the part picked on the board still has to be brought into view in the panel
  const nameOf = (id) => see.board().cards.find((c) => c.id === id)?.name || 'A card that’s gone';
  const at = (card) => {
    const parts = (picked?.card === card && told.get(card)?.parts) || [];
    return parts.find((x) => keyOf(parts, x) === picked.key) || null;
  };
  const go = (id) => el('button', { type: 'button', class: 'xmap-go', onclick: () => see.show(id) }, nameOf(id));
  const names = (ids) => ids.flatMap((id, i) => [i ? (i === ids.length - 1 ? ' and ' : ', ') : null, go(id)]);

  function lit(card) {
    const x = at(card);
    if (!x) return null;
    const before = x.way.filter((id) => id !== card),
      extra = [...(x.address?.way || []), ...(x.unsure?.among || []), ...(x.address?.unsure?.among || [])],
      sure = !!x.from || x.part === 'picture';
    return {
      cards: new Map([...extra.map((id) => [id, 0]), ...before.map((id, i) => [id, sure ? i + 1 : 0]), [card, 0]]),
      cords: [...x.cords, ...(x.address?.cords || [])],
      inside: [],
      now: x.from ? { card: x.from.card, n: 1, name: nameOf(x.from.card) } : null,
    };
  }
  /** Why it can't be told, in a sentence with the cards in it. */
  function unsure({ at: lost, why, among }) {
    const others = among.filter((id) => id !== lost);
    if (why === 'several')
      return [
        'Hetu can’t tell which: ',
        ...names(among),
        among.length > 1 ? ' each have it.' : ' leads back to itself.',
      ];
    if (why === 'changed')
      return [
        'It’s put together in ',
        go(lost),
        others.length ? ' from what comes out of ' : null,
        ...names(others),
        '.',
      ];
    if (why === 'gone') return ['A cord into ', go(lost), ' comes from a card that’s gone.'];
    return [
      'Hetu can’t tell: it can’t read all that goes into ',
      go(lost),
      others.length ? ', from ' : null,
      ...names(others),
      '.',
    ];
  }
  function answer(card, x) {
    const steps = x.way.filter((id) => id !== card),
      sure = !!x.from || x.part === 'picture',
      says = (id, i) =>
        x.part === 'picture'
          ? null
          : i || !x.from
            ? el('span', {}, 'Passes it on')
            : el('span', { class: 'xpage-here' }, HERE[x.from.how]);
    return el(
      'div',
      { class: 'xpage-way' },
      x.part === 'picture' ? el('p', {}, 'Each card draws over the one before it.') : null,
      x.unsure ? el('p', {}, unsure(x.unsure)) : null,
      sure
        ? el(
            'ol',
            {},
            steps.map((id, i) =>
              el('li', {}, el('b', { class: 'xray-n' }, String(i + 1)), el('div', {}, go(id), says(id, i))),
            ),
          )
        : null,
      x.address
        ? el(
            'p',
            {},
            ...(x.address.from
              ? ['Its address is set on ', go(x.address.from.card), '.']
              : ['Its address: ', ...unsure(x.address.unsure)]),
          )
        : null,
    );
  }
  function draw() {
    if (!root) return;
    const { card, node } = root,
      r = told.get(card),
      held = node.contains(document.activeElement) && document.activeElement.dataset.key;
    node.toggleAttribute('aria-busy', !r);
    if (!r || r.error) return fill(node, el('p', { class: 'none', role: 'status' }, r ? r.error : 'Looking…'));
    const gone = picked?.card === card && !at(card);
    fill(
      node,
      r.unread ? el('p', { class: 'none' }, 'Hetu can’t read what ', go(r.unread), ' puts under the picture.') : null,
      gone ? el('p', { class: 'none', role: 'status' }, 'The page has changed since. Press it again.') : null,
      r.parts.length
        ? el(
            'ul',
            {},
            r.parts.map((x) => {
              const key = keyOf(r.parts, x),
                on = picked?.card === card && picked.key === key;
              return el(
                'li',
                { class: 'xpage-part' },
                el(
                  'button',
                  {
                    type: 'button',
                    class: 'xpage-row',
                    'aria-expanded': String(on),
                    'data-key': key,
                    onclick: () => pick(card, on ? '' : key, false),
                  },
                  icon({ label: 'text', link: 'link', picture: 'image' }[x.part]),
                  el('span', {}, x.part === 'picture' ? 'The picture' : x.text),
                  icon('unfold'),
                ),
                on ? answer(card, x) : null,
              );
            }),
          )
        : r.unread
          ? null
          : el('p', { class: 'none' }, 'Nothing is plugged into this page yet.'),
    );
    const row = seek && node.querySelector('[aria-expanded="true"]')?.parentNode,
      side = node.closest('.xmap-side');
    if (row && side) {
      seek = false;
      side.scrollTop += row.getBoundingClientRect().top - side.getBoundingClientRect().top;
    }
    if (held) node.querySelector(`[data-key="${held}"]`)?.focus({ preventScroll: true });
  }
  async function look(card) {
    const mine = ++turn,
      r = await see.sources(card);
    if (mine !== turn) return;
    told.set(card, r.parts || r.error ? r : { error: 'This couldn’t be looked up. Try again in a moment.' });
    draw();
    see.changed();
  }
  function pick(card, key, pressed = true) {
    seek = pressed && !!key;
    picked = key ? { card, key } : null;
    draw();
    see.changed();
    if (key) look(card); // what's on it may be otherwise by now
  }
  return {
    section(card) {
      root = { card, node: el('div', { class: 'xpage', role: 'group', 'aria-label': 'On the page' }) };
      draw();
      look(card);
      return root.node;
    },
    pick,
    lit,
    drop(card) {
      if (!at(card)) return false;
      pick(card, '');
      return true;
    },
  };
}
