// The panel of a planted wish: its chat (talks.js) in a small panel at its tag. What Claude Code suggests stands in it with Apply, as in every chat. Beside
// that it has "Create card" for a new card that Claude Code asks for, what was said before it was started, and the bin, which takes the wish off.
import { goWith } from '../cards/dress.js';
import { late } from '../shared/late.js';
import { askTwice } from './chat-bits.js';
import { saidList } from './order-said.js';
import { SAYS } from './order-words.js';
import { spots } from './planted.js';

const GAP = 10,
  WORDS = 156, // the widest tag with one of the states on it
  TALL = 416; // what a suggestion with its buttons takes, more or less

/** Under the tag or over it where there's room, and otherwise beside it. The side is chosen as it opens, so that it stays there while the talk grows. */
function stand(root, tag) {
  const at = tag.getBoundingClientRect(),
    stem = tag.matches('.place') ? 24 : 0,
    width = root.offsetWidth,
    side =
      at.bottom + stem + GAP + TALL <= innerHeight
        ? 'under'
        : at.top - GAP - TALL >= 0
          ? 'over'
          : at.right + GAP + width <= innerWidth - 8
            ? 'right'
            : 'left',
    along = Math.max(at.width, WORDS) + GAP; // the tag's words change, and the panel stays where it was
  const place = () => {
    const r = tag.getBoundingClientRect(),
      high = root.offsetHeight,
      x = { right: r.left + along, left: r.left - GAP - width }[side] ?? r.left,
      y = { under: r.bottom + stem + GAP, over: r.top - GAP - high }[side] ?? r.top;
    root.style.left = `${Math.max(8, Math.min(innerWidth - width - 8, x))}px`;
    root.style.top = `${Math.max(8, Math.min(innerHeight - high - 8, y))}px`;
  };
  goWith(root, tag, place);
  new ResizeObserver(place).observe(root);
}

/** desk: { tag(id): its tag, call(body): press one of its buttons, answers what's wrong or '', face(conn), phone(), refresh(): the chats as they are now }.
 *  Answers { open(id, make), show(): the wishes or their chats changed, close() }. */
export function makePlantedPanel({ el, fill, icon, iconButton }, desk) {
  let open = null; // { id, root, close, draw }
  async function put(id, make) {
    open?.close(false);
    const tag = desk.tag(id);
    let mine = null;
    const its = await make((refocus) => {
      if (open === mine) open = null;
      its.root.remove();
      if (refocus) desk.tag(id)?.focus({ preventScroll: true });
    });
    if (!spots.get(id) || !tag) return;
    const said = its.root.querySelector('.talk-foot > .said'),
      tell = (words, bad = false) => {
        said.textContent = words;
        said.classList.toggle('bad', bad && !!words);
      },
      ask = el('div', { class: 'planted-ask' }),
      who = desk.face(spots.get(id).by),
      // What an agent wished for stays over the talk, as that agent's words.
      theirWords = spots.get(id).by
        ? el(
            'div',
            { class: 'planted-words' },
            el('p', {}, spots.get(id).words),
            el('p', { class: 'wish-by' }, icon(who?.icon || 'spark'), el('span', {}, SAYS.by(who?.name || 'an AI'))),
          )
        : null;
    /** One press, sent once however often it's pressed. */
    const send = async (what) => {
      const no = await desk.call({ spot: id, press: crypto.randomUUID(), ...what });
      if (!no) await desk.refresh();
      return no;
    };
    const button = (name, what, look = '', since) =>
      el(
        'button',
        {
          type: 'button',
          class: look || 'plain',
          onclick: late(async (e) => {
            const both = [...e.currentTarget.parentNode.children];
            for (const b of both) b.disabled = true;
            const no = await send(what);
            tell(no, true);
            if (no) for (const b of both) b.disabled = false;
          }, since),
        },
        name,
      );
    const off = askTwice(iconButton, SAYS.remove, SAYS.sure, tell, () => send({ do: 'away' }));
    its.root.querySelector('.leaf-bar').lastElementChild.before(off);
    const { notes = [] } = spots.get(id);
    const before = notes.length
      ? el(
          'details',
          { class: 'order-before' },
          el('summary', {}, SAYS.comments(notes.length)),
          el('ul', { class: 'order-notes' }, ...saidList({ el, icon, iconButton }, notes, desk.face)),
        )
      : null;
    its.root.querySelector('.leaf-bar').after(...[theirWords, before].filter(Boolean));
    its.root.querySelector('.talk-foot').before(ask);
    let drawn = '';
    function draw() {
      const s = spots.get(id);
      if (!s) return its.close(false);
      const now = JSON.stringify(s.wants || null);
      if (now === drawn) return;
      drawn = now;
      const since = performance.now();
      fill(
        ask,
        s.wants
          ? el(
              'section',
              { class: 'card-root talk-next', 'data-asks': '', 'aria-label': 'A new card' },
              el('b', {}, SAYS.newCard(s.wants.name)),
              el('p', {}, s.wants.why),
              el(
                'div',
                { class: 'talk-yes' },
                button(SAYS.decline, { do: 'not-this' }, '', since),
                button(SAYS.create, { do: 'make', wants: s.wants.id }, 'card-go', since),
              ),
            )
          : null,
      );
    }
    its.root.classList.add('of-spot');
    document.body.append(its.root);
    mine = open = { id, root: its.root, close: its.close, draw };
    draw();
    if (!desk.phone()) stand(its.root, tag);
    its.begin('', desk.phone());
  }
  return {
    open: put,
    toggle: (id) => (open?.id === id ? (open.close(), true) : false),
    show: () => open?.draw(),
    close: () => open?.close(false),
  };
}
