// The switch on a Semantic card that lets its AI search the web (src/cards/web-search.js decides, at every run and every search). This shows how it stands.
import { OPEN } from '../shared/api.js';
import { icon } from '../shared/icons.js';
import { late } from '../shared/late.js';
import { sayOnce } from '../shared/same.js';

const ON = 'Its AI may search the web. Brave, a search company, gets the words it picks, about half a cent a search.';

/** ai: what ai.js lends. save(): the prompt, before the yes that's bound to it. Answers { button, line, on(), doing(), refresh(fed) }. */
export function searchSwitch({ el, call, cards, refresh: ask, addKey }, p, save) {
  let trouble = '',
    asked = false,
    busy = false,
    was = '';
  const now = () => cards.get(p.id)?.search,
    said = el('span'),
    key = el('button', { type: 'button', onclick: () => addKey('brave', p.id) }, 'Add a key'),
    line = el('p', { class: 'ai-looks', role: 'status', hidden: true }, said, ' ', key),
    button = el(
      'button',
      {
        type: 'button',
        class: 'ai-mind ask-add ai-seek',
        'data-set': '',
        'aria-label': 'Web search',
        'aria-pressed': 'false',
        onmousedown: (e) => e.preventDefault(),
        onclick: (e) => e.isTrusted && press(e),
      },
      icon('globe'),
    );
  let press = late(turn);
  async function turn() {
    if (busy) return;
    const yes = !now()?.on;
    trouble = '';
    asked = yes;
    if (yes && now()?.why) return refresh();
    busy = true;
    if (!yes || (await save())) {
      await ask(); // the prompt as the server has it now is what's switched on
      const r = await call(`/cards/${p.id}/search`, 'PUT', { on: yes, ask: cards.get(p.id)?.ask ?? '' });
      if (!r.ok) trouble = r.error || 'That didn’t save. Try again.';
    }
    busy = false;
    await ask();
    refresh();
  }
  function refresh() {
    const s = now(),
      on = !!s?.on;
    // Someone who may not search at all isn't offered it.
    button.hidden = OPEN || !s || (s.closed && !on && !s.changed);
    button.setAttribute('aria-pressed', String(on));
    button.title = on ? 'Stop its AI from searching the web' : 'Let its AI search the web';
    const stands = JSON.stringify([on, s?.changed]);
    if (stands !== was) press = late(turn);
    was = stands;
    const says =
      trouble ||
      (on || asked || s?.changed ? s?.why : '') ||
      (on
        ? ON
        : s?.changed
          ? 'The prompt or its AI has changed. Look at it, and switch Web search on again if it may.'
          : '');
    line.hidden = button.hidden || !says;
    sayOnce(said, line.hidden ? '' : says);
    key.hidden = !s?.needsKey || line.hidden;
  }
  return {
    button,
    line,
    refresh,
    on: () => !!now()?.on,
    /** What it's doing in a run that searches, such as "Searching for “bridges”". */
    doing: () => (now()?.on && cards.get(p.id)?.steps?.findLast((x) => x.state === 'live')?.text) || '',
  };
}
