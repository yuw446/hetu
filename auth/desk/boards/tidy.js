// "Tidy up": a popup that shows the board as it is beside the way it would be, and moves nothing until they say so. Where the
// cards go is arrange.js's to know; this draws two small maps of it and asks.
import { boardMap, closeUp, drawing } from './map.js';
import { tidied } from './arrange.js';
import { insideOf, frameOf } from './folder.js';
import { shuffled } from './insides.js';
import { fadeAway } from '../shared/fading.js';
import { showWindow } from '../shared/typing.js';

export { closeUp, tidied, shuffled }; // they come together, when a board is first tidied (parts.js)

/** A map of what's in these stacks, each open by itself, one beside the other. lookOf(pane) → { title, icon, accent }. */
export function insides(layout, ids, lookOf) {
  const panes = [],
    cables = [],
    from = new Map();
  let x = 0;
  ids.forEach((id, i) => {
    const own = (k) => `${i}-${k.replaceAll('.', '-')}`, // a stack in one of the others shows there too, so each has ids of its own
      frame = frameOf(layout, id),
      mine = [layout.panes.find((p) => p.id === id), ...insideOf(layout, id)],
      here = new Set(mine.map((p) => p.id));
    for (const p of mine) {
      const q = { ...p, id: own(p.id), x: p.x - frame.x + x, y: p.y - frame.y };
      if (p.id === id) {
        q.open = true;
        delete q.folder;
      } else q.folder = own(p.folder);
      panes.push(q);
      from.set(q, p);
    }
    for (const c of layout.cables)
      if (here.has(c.from) && here.has(c.to)) cables.push({ ...c, from: own(c.from), to: own(c.to) });
    x += frame.w + 96;
  });
  return drawing({ panes, cables }, (q) => lookOf(from.get(q)));
}

/**
 * plan(): { was, now, moves, stacks, key }, the two maps, how many cards on the board move, the stacks whose cards move inside, and what the
 * plan is, to tell whether it's still the same.
 * go(): do it. tidyNow(): somebody else tidied it meanwhile. asks: the question.
 */
export function openTidy({ el, fill, iconButton, plan, go, tidyNow, asks, restore }) {
  let shown = null;
  const maps = el('div', { class: 'tidy-maps' }),
    says = el('p', { class: 'quiet', role: 'status' });
  const draw = (p) => {
    shown = p;
    fill(
      maps,
      [
        ['Now', p.was, 'How the cards lie'],
        ['Tidied', p.now, 'The cards tidied up'],
      ].map(([word, m, name]) => el('figure', {}, boardMap(m, name), el('figcaption', {}, word))),
    );
  };
  const keep = el('button', { type: 'button', class: 'plain', onclick: () => dialog.close() }, 'Keep it as it is');
  const yes = el(
    'button',
    {
      type: 'button',
      class: 'save',
      onclick: () => {
        const p = plan(); // the board can change meanwhile, on another device or by an agent
        if (!p.moves && !p.stacks.length) {
          dialog.close();
          return tidyNow();
        }
        if (p.key !== shown.key) {
          draw(p);
          says.textContent = 'The board just changed, so here is the new plan. Nothing has moved yet.';
          return;
        }
        dialog.close();
        go(p);
      },
    },
    'Tidy up',
  );
  const dialog = el(
    'dialog',
    { class: 'connect settings tidy', 'aria-labelledby': 'tidy-title', 'aria-describedby': 'tidy-says' },
    el(
      'div',
      { class: 'connect-body' },
      el(
        'header',
        {},
        el('h2', { id: 'tidy-title' }, asks),
        iconButton('close', 'Close', () => dialog.close()),
      ),
      maps,
      el('div', { class: 'tidy-end' }, says, el('div', { class: 'key-actions' }, keep, yes)),
    ),
  );
  draw(plan());
  says.id = 'tidy-says';
  const { moves, stacks } = shown,
    some = stacks.length === 1 ? 'one stack' : `${stacks.length} stacks`;
  const what = !moves
    ? `Only the cards inside ${some} move, so ${stacks.length === 1 ? 'it opens' : 'they open'} tidy. The board`
    : `${moves === 1 ? '1 card moves' : `${moves} cards move`}${stacks.length ? `, and the cards inside ${some} are tidied too` : ''}. Sizes, cords and what’s running`;
  says.textContent = `${what} ${moves ? 'stay as they are' : 'stays as it is'}, and you can put everything back.`;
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
  keep.focus(); // so that Enter right after a slip changes nothing
  return dialog;
}
