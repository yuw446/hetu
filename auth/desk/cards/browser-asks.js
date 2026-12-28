// What the page in a Browser card asks: a list to choose from, and its alert, confirm and prompt (browser.js). It lies over the page's picture, so the page
// keeps its size. The words are the page's own, so they're text under the site's name, and nothing here looks like a question of Hetu's.
import { makeSteady } from './steady.js';

/** h: the desk's helpers. answer({ n, yes, text?, pick? }), close(): the page. */
export function makeAsks({ el, fill, iconButton }, { answer, close }) {
  const steady = makeSteady(),
    box = el('div', { class: 'web-ask', role: 'group', tabindex: '-1', hidden: true });
  let now = 0;
  const reply = (n, more) => {
    draw(null);
    answer({ n, ...more });
  };

  function list(ask, buttons) {
    const rows = ask.choices.map((c, i) => {
      const key = `${ask.n} ${i}`,
        b = el(
          'button',
          {
            type: 'button',
            'aria-pressed': String(i === ask.at),
            disabled: !!c.no,
            onclick: steady.press(key, () => reply(ask.n, { yes: true, pick: i })),
          },
          el('span', {}, c.text || '\u00a0'),
        );
      buttons.push([key, b]);
      return b;
    });
    return el('div', { class: 'card-pick' }, ...rows);
  }
  function question(ask, buttons) {
    const field =
        ask.why === 'prompt'
          ? el('input', {
              type: 'text',
              maxlength: '2000',
              value: ask.first,
              'aria-label': 'Your answer',
              autocomplete: 'off',
            })
          : null,
      yes = () => reply(ask.n, { yes: true, ...(field ? { text: field.value } : {}) }),
      button = (key, words, does, more = {}) => {
        const b = el('button', { type: 'button', ...more, onclick: steady.press(key, does) }, words);
        buttons.push([key, b]);
        return b;
      };
    const ok = button(`${ask.n} yes`, 'OK', yes);
    field?.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && !e.isComposing && !e.repeat) steady.press(`${ask.n} yes`, yes)(e);
    });
    return [
      ask.text ? el('p', { class: 'web-asks', tabindex: '0' }, ask.text) : null,
      field,
      el(
        'div',
        { class: 'web-answers' },
        ask.close ? button(`${ask.n} close`, 'Close the page', close) : null,
        ask.why === 'alert' ? null : button(`${ask.n} no`, 'Cancel', () => reply(ask.n, { yes: false })),
        ok,
      ),
    ].filter(Boolean);
  }

  /** ask: as src/cards/asked.js makes it, or null. */
  function draw(ask) {
    if ((ask?.n || 0) === now) return;
    const had = box.contains(document.activeElement),
      root = box.closest('.card-root'),
      typing = root?.contains(document.activeElement);
    now = ask?.n || 0;
    box.hidden = !ask;
    if (!ask) {
      fill(box);
      if (had) root?.querySelector('.web-type')?.focus({ preventScroll: true });
      return;
    }
    const buttons = [],
      isList = ask.why === 'list',
      says = `${ask.host || 'The page'} asks:`;
    box.setAttribute('aria-label', isList ? `Choose on ${ask.host}` : says);
    box.classList.toggle('list', isList);
    fill(
      box,
      el(
        'div',
        { class: 'web-asker' },
        el('small', {}, isList ? `Choose on ${ask.host}` : says),
        isList ? iconButton('close', 'Leave it as it is', () => reply(ask.n, { yes: false })) : null,
      ),
      ...[isList ? list(ask, buttons) : question(ask, buttons)].flat(),
    );
    steady.drawn(buttons);
    const at = box.querySelector('.card-pick [aria-pressed="true"]');
    if (at) at.parentElement.scrollTop = at.offsetTop - at.parentElement.offsetTop - at.offsetHeight;
    if (typing) (at || box.querySelector('input') || box).focus({ preventScroll: true });
  }
  box.addEventListener('keydown', (e) => {
    e.stopPropagation(); // none of the desk's own keys
    steady.held(e);
    if (e.key === 'Escape') {
      e.preventDefault();
      reply(now, { yes: false });
    }
    const row = e.target.closest?.('.card-pick button'),
      to = { ArrowDown: 'nextElementSibling', ArrowUp: 'previousElementSibling' }[e.key];
    if (!row || !to) return;
    e.preventDefault();
    let next = row[to];
    while (next?.disabled) next = next[to];
    next?.focus();
  });
  return { box, draw };
}
