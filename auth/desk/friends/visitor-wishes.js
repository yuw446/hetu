// Requests that friends left while cards were shown to them (src/friends/visitor-wishes.js): a tag on the card's bar, and the panel where the owner accepts one for their agent, or
// declines it. In the code and the saved data they're called wishes. No agent hears of one before that. Its words can't be changed here: the owner's own go beside them.
import { ago } from '../agents/ais.js';
import { popUp } from '../agents/wish-panel.js';

const MAX_OWN = 500; // as in src/friends/visitor-wishes.js

/** desk: as for the owner's own wishes (agents/wishing.js). */
export function makeVisitors({ el, icon, iconButton }, desk) {
  let all = [],
    panel = null, // { node, id }
    shut = () => {};
  const tags = new Map(), // a card's pane → its tag
    drafts = new Map(), // what was added to one and not sent yet
    answered = new Set(); // pressed here, which the next look may not know yet

  async function answer(id, body) {
    const r = await desk
        .api('/desk/api/visitor-wishes', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ id, ...body }),
        })
        .catch(() => null),
      j = await r?.json().catch(() => null);
    if (!r?.ok) return j?.error || 'That didn’t work. Try again in a moment.';
    answered.add(id);
    drafts.delete(id);
    all = all.filter((w) => w.id !== id);
    show();
    return '';
  }
  /** What waits now, with each look for changes. */
  function heard(list) {
    all = list.filter((w) => !answered.has(w.id));
    for (const id of answered) if (!list.some((w) => w.id === id)) answered.delete(id);
    if (panel && !all.some((w) => w.id === panel.id)) close({ refocus: false }); // answered on another page
    show();
  }

  // ---------- the tags ----------
  function show() {
    const groups = new Map();
    for (const w of all) {
      const node = w.board === desk.board() && desk.node(w.card),
        bar = node && node.querySelector(':scope > .pane-bar');
      if (bar) groups.set(bar, [...(groups.get(bar) || []), w]);
    }
    for (const [bar, tag] of tags)
      if (!groups.has(bar)) {
        tag.remove();
        tags.delete(bar);
      }
    for (const [bar, list] of groups) {
      let tag = tags.get(bar);
      if (!tag) {
        tag = el('button', {
          type: 'button',
          class: 'wish waiting barred from-visitor',
          'aria-haspopup': 'dialog',
          onclick: (e) => {
            e.stopPropagation();
            press(tag);
          },
        });
        for (const type of ['pointerdown', 'dblclick']) tag.addEventListener(type, (e) => e.stopPropagation()); // on a card's bar a press picks the card up
        tags.set(bar, tag);
      }
      tag.wishes = list;
      if (tag.parentNode !== bar) {
        const tools = bar.querySelector(':scope > .tools');
        if (tools) tools.before(tag);
        else bar.append(tag);
      }
      const says = list.length > 1 ? `${list.length} visitors’ requests` : 'A visitor’s request';
      if (tag.drawn === says) continue;
      tag.drawn = tag.title = says;
      tag.setAttribute('aria-label', says);
      tag.replaceChildren(icon('person'), el('span', {}, list.length > 1 ? `${list.length} requests` : 'Request')); // on a phone and a narrow card only the icon, so that the card keeps its name (agents/wishes.css)
    }
  }
  const press = (tag) =>
    tag.wishes.length === 1
      ? open(tag.wishes[0], tag)
      : desk.menu(
          tag,
          tag.wishes.map((w) => ({ label: w.words, icon: 'person', onSelect: () => open(w, tag) })),
        );

  // ---------- the panel ----------
  function close({ refocus = true } = {}) {
    const was = panel;
    panel = null;
    was?.node.remove();
    shut(refocus);
    shut = () => {};
  }
  function open(w, at) {
    close({ refocus: false });
    const drawn = performance.now(),
      back = document.activeElement,
      said = el('p', { class: 'said', role: 'status' }),
      own = el('textarea', {
        rows: '1',
        maxlength: String(MAX_OWN),
        'aria-label': 'Instructions',
        placeholder: 'Add instructions (optional)',
        oninput: () => drafts.set(w.id, own.value),
      });
    own.value = drafts.get(w.id) || '';
    const run = async (button, body, then = () => {}) => {
      if (button.disabled || performance.now() - drawn < 600) return; // a press right away is meant for what was here before
      for (const b of buttons) b.disabled = true;
      const no = await answer(w.id, body());
      if (!no) {
        if (panel?.id === w.id) close();
        return then();
      }
      for (const b of buttons) b.disabled = false;
      said.textContent = no;
      said.classList.add('bad');
    };
    const leave = el('button', { type: 'button', onclick: () => run(leave, () => ({ do: 'leave' })) }, 'Decline'),
      take = el(
        'button',
        {
          type: 'button',
          class: 'card-go',
          onclick: () =>
            run(
              take,
              () => ({ do: 'take', words: own.value }),
              () => desk.chat(w.card),
            ),
        },
        'Accept',
      ),
      buttons = [leave, take];
    own.addEventListener('keydown', (e) => {
      if (e.key !== 'Enter' || !(e.metaKey || e.ctrlKey)) return;
      e.preventDefault();
      take.click();
    });
    const node = el(
      'div',
      { class: 'card-root wish-panel visitor', role: 'dialog', 'aria-labelledby': 'visitor-title' },
      el(
        'header',
        {},
        icon('mail'),
        el('span', { id: 'visitor-title' }, `A visitor’s request for ${desk.name(w.card)}`),
        iconButton('close', 'Close', () => close()),
      ),
      el('p', { class: 'wish-text' }, w.words),
      el('p', { class: 'wish-by' }, icon('person'), el('span', {}, `${w.who}, ${ago(w.at, Date.now())}`)),
      own,
      said,
      el(
        'div',
        { class: 'wish-row' },
        icon('spark'),
        el(
          'small',
          { title: 'Claude Code on your computer gets it as a visitor’s words, not yours' },
          'Changes need your approval',
        ),
        leave,
        take,
      ),
    );
    panel = { node, id: w.id };
    shut = popUp(node, at, close, back);
  }
  return { heard, show };
}
