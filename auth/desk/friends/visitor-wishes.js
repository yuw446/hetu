// Requests that friends left while cards were shown to them (src/friends/visitor-wishes.js): a tag on the card's bar, and the panel where the owner accepts one for their agent, or
// declines it. Before that they can comment on it, and the friend can answer while they watch. In the code and the saved data they're called wishes. No agent hears of one before that. Its words can't be changed here: the owner's own go beside them.
import { ago } from '../agents/ais.js';
import { saidList } from '../agents/order-said.js';
import { SAYS } from '../agents/order-words.js';
import { popUp } from '../agents/wish-panel.js';

const MAX_OWN = 500, // as in src/friends/visitor-wishes.js
  MAX_NOTE = 300; // of a comment, as in src/friends/request-talk.js

/** desk: as for the owner's own wishes (agents/wishing.js). */
export function makeVisitors({ el, icon, iconButton }, desk) {
  let all = [],
    panel = null, // { node, id, redraw(w): what was said since }
    shut = () => {};
  const tags = new Map(), // a card's pane → its tag
    drafts = new Map(), // what was added to one and not sent yet
    answered = new Set(); // pressed here, which the next look may not know yet

  /** Send one press. Answers { j } with what came back, or { no } with what's wrong. */
  async function ask(id, body) {
    const r = await desk
        .api('/desk/api/visitor-wishes', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ id, ...body }),
        })
        .catch(() => null),
      j = await r?.json().catch(() => null);
    return r?.ok ? { j } : { no: j?.error || 'That didn’t work. Try again in a moment.' };
  }
  async function answer(id, body) {
    const { no } = await ask(id, body);
    if (no) return no;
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
    panel?.redraw(all.find((w) => w.id === panel.id));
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
      const replied = list.some((w) => w.notes.length && !w.notes.at(-1).mine),
        says = `${list.length > 1 ? `${list.length} visitors’ requests` : 'A visitor’s request'}${replied ? ', with a reply' : ''}`;
      if (tag.drawn === says) continue;
      tag.drawn = tag.title = says;
      tag.classList.toggle('replied', replied);
      tag.setAttribute('aria-label', says);
      tag.replaceChildren(
        icon('person'),
        el('span', {}, list.length > 1 ? `${list.length} requests` : replied ? 'Reply' : 'Request'),
      ); // on a phone and a narrow card only the icon, so that the card keeps its name (agents/wishes.css)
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
    let drawn = performance.now(),
      seen = '', // the last comment that's drawn
      asIs = ''; // a comment that wasn't sent, which the next Accept gives to the agent instead
    const back = document.activeElement,
      said = el('p', { class: 'said', role: 'status' }),
      name = w.who.split('@')[0],
      notes = el('ul', { class: 'order-notes' }),
      own = el('textarea', {
        rows: '1',
        maxlength: String(w.hears ? MAX_NOTE : MAX_OWN),
        'aria-label': w.hears ? SAYS.comment : 'Instructions',
        placeholder: w.hears ? `Comment, ${name} sees it` : 'Add instructions (optional)',
        oninput: () => drafts.set(w.id, own.value),
      }),
      send = w.hears ? iconButton('send', SAYS.send, () => comment()) : null;
    own.value = drafts.get(w.id) || '';
    const tell = (text, wrong = !!text) => {
      said.textContent = text;
      said.classList.toggle('bad', wrong);
    };
    const redraw = (now) => {
      const last = now.notes.at(-1)?.id || '';
      if (last === seen && last) return;
      if (last) drawn = performance.now(); // the buttons rest again, so that no press is for what was here before
      seen = last;
      notes.hidden = !now.notes.length;
      notes.replaceChildren(
        ...saidList(
          { el, icon, iconButton },
          now.notes.map((n) => ({ ...n, by: n.mine ? '' : 'visitor' })),
          () => ({ name, icon: 'person' }),
        ),
      );
      notes.scrollTop = notes.scrollHeight;
    };
    /** Only the friend gets it. Nothing starts. */
    async function comment() {
      if (send.disabled) return;
      if (!own.value.trim()) return own.focus();
      send.disabled = true;
      const { j, no } = await ask(w.id, { do: 'say', words: own.value });
      send.disabled = false;
      if (no) return tell(no);
      tell('');
      own.value = '';
      drafts.delete(w.id);
      const now = all.find((x) => x.id === w.id);
      if (now && j.notes) redraw(Object.assign(now, { notes: j.notes }));
      own.focus();
    }
    const run = async (button, body, then = () => {}) => {
      if (button.disabled || performance.now() - drawn < 600) return; // a press right away is meant for what was here before
      for (const b of buttons) b.disabled = true;
      const no = await answer(w.id, body());
      if (!no) {
        if (panel?.id === w.id) close();
        return then();
      }
      for (const b of buttons) b.disabled = false;
      tell(no);
    };
    const leave = el('button', { type: 'button', onclick: () => run(leave, () => ({ do: 'leave' })) }, 'Decline'),
      take = el(
        'button',
        {
          type: 'button',
          class: 'card-go',
          onclick: () => {
            const text = own.value.trim();
            if (w.hears && text && text !== asIs) {
              asIs = text;
              drawn = performance.now();
              return tell(
                `Not sent to ${name}. Press Accept again to give it to Claude Code as your instructions.`,
                false,
              );
            }
            run(
              take,
              () => ({ do: 'take', words: own.value, seen }),
              () => desk.chat(w.card),
            );
          },
        },
        'Accept',
      ),
      buttons = [leave, take];
    own.addEventListener('keydown', (e) => {
      if (e.key !== 'Enter' || !(e.metaKey || e.ctrlKey)) return;
      e.preventDefault();
      (send || take).click();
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
      notes,
      send ? el('div', { class: 'order-say' }, own, send) : own,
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
    redraw(w);
    panel = { node, id: w.id, redraw };
    shut = popUp(node, at, close, back);
  }
  return { heard, show };
}
