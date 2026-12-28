// "Paste settings" for custom cards: what one card has saved, name by name, with a tick for each that goes to the others. Hetu can't tell a slider
// from a text a card keeps, so it shows them all, with what's there now, before anything changes. The rules are in paste-names.js, and
// src/custom/made-paste.js does it.

import { fadeAway } from '../shared/fading.js';
import { KEY } from '../cards/shape-rules.js';
import { showWindow } from '../shared/typing.js';

const many = (n, one, more = `${one}s`) => `${n} ${n === 1 ? one : more}`;
const WHY = {
  own: 'Tells this card from others, so each keeps its own',
  long: 'A longer text',
  secret: 'Could be a key or a password',
  private: 'May hold rows, files or people’s words',
  whole: 'All it saved, in one piece',
};
const size = (n) => (n < 1_000_000 ? `${Math.round(n / 1000)} KB` : `${(n / 1_000_000).toFixed(1)} MB`);

/** A row's second line. of: how many cards it's for. */
export function saysOf(r, of) {
  const only = of === 1 || r.comes === of ? '' : `, for ${r.comes} of ${of}`;
  if (r.why === 'big') return `${r.text}, ${size(r.size)}${only}`;
  if (r.why) return `${WHY[r.why]}: ${r.text}${only}`;
  return r.was === undefined ? `${r.text}${only}` : `${r.was} → ${r.text}`;
}
/** What stays out, in a sentence each. */
export function outOf(rows, of) {
  const names = (all) =>
      `${all
        .slice(0, 3)
        .map((r) => `“${r.label}”`)
        .join(', ')}${all.length > 3 ? ` and ${all.length - 3} more` : ''}`,
    none = rows.filter((r) => !r.comes && r.none),
    kind = rows.filter((r) => !r.comes && !r.none && r.kind),
    same = rows.filter((r) => r.same === of);
  return [
    same.length
      ? `${same.length === rows.length ? 'All' : same.length} ${same.length === 1 ? 'is' : 'are'} the same already.`
      : '',
    none.length ? `${of === 1 ? 'The other card has' : 'The others have'} no ${names(none)}.` : '',
    kind.length ? `${names(kind)} ${kind.length === 1 ? 'is' : 'are'} of another kind there.` : '',
  ].filter(Boolean);
}

/** Settings with a tick each: { all, list, chosen, draw }, all being the row that ticks them together. rows: { key, label, why, … }, those with a why not ticked at first. says(row): its second
 *  line. changed(): after a press. Also for what goes into the library (cards/library-keeps.js). */
export function tickRows({ el, rows, says, changed = () => {} }) {
  const chosen = new Set(rows.filter((r) => !r.why).map((r) => r.key)),
    usual = rows.filter((r) => r.why !== 'own' && r.why !== 'secret'),
    count = el('small'),
    every = el('input', {
      type: 'checkbox',
      onchange: () => {
        chosen.clear();
        if (every.checked) for (const r of usual) chosen.add(r.key);
        draw();
      },
    });
  const boxes = rows.map((r) => {
    const box = el('input', {
      type: 'checkbox',
      onchange: () => {
        if (box.checked) chosen.add(r.key);
        else chosen.delete(r.key);
        draw();
      },
    });
    return { r, box, row: el('label', {}, box, el('b', {}, r.label), el('small', {}, says(r))) };
  });
  function draw() {
    for (const { r, box } of boxes) box.checked = chosen.has(r.key);
    every.checked = usual.length > 0 && usual.every((r) => chosen.has(r.key));
    every.indeterminate = !every.checked && chosen.size > 0;
    count.textContent = `${chosen.size} chosen`;
    changed();
  }
  return {
    all: el('label', { class: 'compute-all' }, every, el('span', {}, 'All settings'), count),
    list: boxes.map((b) => b.row),
    chosen,
    draw,
  };
}

/** from: the name of the card it comes from. to: the names of the others. rows: what the server says (look). labelOf(name): what the card itself calls it. paste(names): do it; answers what went wrong, or ''. */
export function openPaste({ el, fill, iconButton, restore, from, to, rows, empty, labelOf, paste }) {
  const of = to.length,
    all = rows.map((r) => ({
      ...r,
      key: r.name,
      label: r.name === KEY ? 'Values for a shape' : labelOf(r.name) || r.name,
    })),
    come = all.filter((r) => r.comes).sort((a, b) => !!a.why - !!b.why),
    ticks = tickRows({ el, rows: come, says: (r) => saysOf(r, of), changed }),
    { chosen } = ticks;
  const problem = el('small', { class: 'bad', role: 'status' }),
    said = el('p', { class: 'compute-cost' }),
    go = el('button', { type: 'button', class: 'save' }, 'Paste');
  const out = [
    ...outOf(all, of),
    empty
      ? `${of === 1 ? 'It hasn’t' : `${many(empty, 'card')} ${empty === 1 ? 'hasn’t' : 'haven’t'}`} saved anything yet, so Hetu can’t tell what fits. Change something on it once, then paste again.`
      : '',
  ].filter(Boolean);
  const dialog = el(
    'dialog',
    { class: 'connect prefs compute', 'aria-labelledby': 'paste-settings-title' },
    el(
      'div',
      { class: 'compute-root' },
      el(
        'header',
        {},
        el('h2', { id: 'paste-settings-title' }, 'Paste settings'),
        iconButton('close', 'Close', () => dialog.close()),
      ),
      el('p', { class: 'quiet' }, `From “${from}” into ${of === 1 ? `“${to[0]}”` : many(of, 'card')}.`),
      come.length ? ticks.all : null,
      el(
        'div',
        { class: 'compute-cards' },
        ticks.list,
        come.length ? null : el('p', { class: 'quiet' }, 'There’s nothing to paste here.'),
      ),
      el(
        'footer',
        {},
        problem,
        said,
        el(
          'button',
          { type: 'button', class: 'plain', onclick: () => dialog.close() },
          come.length ? 'Cancel' : 'Close',
        ),
        come.length ? go : null,
      ),
    ),
  );
  function changed() {
    go.disabled = !chosen.size;
    fill(said, out.join(' '));
  }
  go.addEventListener('click', async () => {
    go.disabled = true;
    go.setAttribute('aria-busy', 'true');
    problem.textContent = '';
    const no = await paste([...chosen]);
    if (!no) return dialog.close();
    go.removeAttribute('aria-busy');
    go.disabled = false;
    problem.textContent = no;
  });
  let pressed = null;
  dialog.addEventListener('pointerdown', (e) => {
    pressed = e.target;
  });
  dialog.addEventListener('click', (e) => {
    if (e.target === dialog && pressed === dialog) dialog.close();
  });
  dialog.addEventListener('keydown', (e) => e.stopPropagation());
  dialog.addEventListener('close', () => {
    fadeAway(dialog);
    if (restore?.isConnected) restore.focus({ preventScroll: true });
  });
  ticks.draw();
  document.body.append(dialog);
  showWindow(dialog);
  if (come.length) go.focus();
  return dialog;
}
