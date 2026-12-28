// "Files" in Settings: which card each type of file opens in when it's let go on a board (cards/open-rules.js), and the custom cards that ask to open some.
// files: what opening.js gives: rows(), asks() and choose(change).
import { typeName } from '../cards/open-rules.js';

const listed = (all) => (all.length < 2 ? all.join('') : `${all.slice(0, -1).join(', ')} and ${all.at(-1)}`);

export function openersPage({ el, fill, info, hear }, files) {
  const asks = el('div', {}),
    rows = el('section', { class: 'set-group', 'aria-label': 'Files open in' });
  const bad = 'That didn’t save. Try again in a moment.';
  function askRow(x) {
    const problem = el('small', { class: 'bad', hidden: true }, bad),
      buttons = [];
    const answer = (change, says) => async () => {
      for (const b of buttons) b.disabled = true;
      if (await files.choose(change)) {
        hear(says);
        return draw();
      }
      for (const b of buttons) b.disabled = false;
      problem.hidden = false;
    };
    buttons.push(
      el(
        'button',
        { type: 'button', class: 'plain', onclick: answer({ no: x.id }, `${x.name} opens nothing by itself.`) },
        'Not now',
      ),
      el(
        'button',
        {
          type: 'button',
          class: 'card-go',
          onclick: answer(
            { types: x.types, opener: `made:${x.id}` },
            `${listed(x.types.map(typeName))} open in ${x.name}.`,
          ),
        },
        'Allow',
      ),
    );
    return el(
      'div',
      { class: 'set-row opener-ask', 'data-asks': '' },
      el(
        'span',
        { class: 'set-what' },
        el('span', {}, `${x.name} wants to open ${listed(x.ends)} files.`),
        el('small', {}, `Its code can read each file you drop${x.asksWeb ? ', and it asks a web service' : ''}.`),
        problem,
      ),
      el('div', { class: 'set-actions' }, buttons),
    );
  }
  function typeRow(r) {
    const id = `set-opens-${r.type}`,
      problem = el('small', { class: 'bad', hidden: true }, bad);
    const pick = el(
      'select',
      {
        id,
        onchange: async () => {
          problem.hidden = true;
          pick.disabled = true;
          const ok = await files.choose({ types: [r.type], opener: pick.value });
          pick.disabled = false;
          problem.hidden = ok;
          if (ok) r.now = pick.value;
          else pick.value = r.now;
          hear(ok ? 'Saved.' : bad);
        },
      },
      r.can.map((c) => el('option', { value: c.to }, c.name)),
    );
    pick.value = r.now;
    return row(el('label', { for: id }, r.name), pick, problem);
  }
  const row = (name, side, ...under) =>
    el(
      'div',
      { class: 'set-row' },
      el('span', { class: 'set-what' }, el('span', { class: 'set-name' }, name), ...under),
      side,
    );
  function draw() {
    const wait = files.asks(),
      all = files.rows();
    fill(
      asks,
      wait.length
        ? el(
            'section',
            { class: 'set-group', 'aria-label': 'Cards that ask' },
            el('p', { class: 'set-name opener-head' }, 'Asking to open files'),
            wait.map(askRow),
          )
        : null,
    );
    fill(
      rows,
      el(
        'p',
        { class: 'set-name opener-head' },
        'A dropped file opens in',
        info(
          'set-opens-tip',
          'About the cards files open in',
          '“Open with” in a card’s menu changes it for one file. The file is kept once, so changing its card loses nothing.',
        ),
      ),
      all.filter((r) => r.can.length > 1).map(typeRow),
      row(el('span', {}, 'Everything else'), el('span', { class: 'set-fixed' }, 'File card')),
    );
  }
  draw();
  return el('div', { class: 'set-page' }, asks, rows);
}
