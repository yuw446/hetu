// The note an agent left for the next one (src/agents/agent-note.js), under the answer it came with: one line, and what it says behind a press. The owner's
// own messages stand in it as theirs, and what the agent made of them as the agent's.

/** el, icon: as everywhere. chip(title): a card's name as a button, for [[card:ID]]. wipe(does): the button that takes it out. when(at): a time in words. */
export function makeTalkNote({ el, icon }, { chip, wipe, when }) {
  let open = false;
  /** Plain words. Nothing in them is a link or a picture, but for a card's name. */
  const words = (text) => text.split(/\[\[(card:[\w-]{1,64})\]\]/).map((x, i) => (i % 2 ? chip(x) : x));
  const part = (name, ...all) => el('div', {}, el('dt', {}, name), el('dd', {}, ...all));
  const decided = ({ what, fran, at }) =>
    el(
      'li',
      {},
      fran === undefined
        ? [words(what), el('small', {}, ' Its own choice')]
        : [el('q', {}, fran), el('small', {}, ` You, ${when(at)}`), el('p', {}, 'It took from that: ', words(what))],
    );
  function view(n) {
    const body = el(
        'dl',
        { hidden: !open },
        n.tried ? part('Tried', words(n.tried)) : null,
        n.decided.length ? part('Decided', el('ul', {}, n.decided.map(decided))) : null,
        n.left ? part('Left to do', words(n.left)) : null,
        n.saw ? part('Hetu saw', n.saw) : null,
      ),
      fold = el('span', {}, icon(open ? 'fold' : 'unfold')),
      line = el(
        'button',
        {
          type: 'button',
          class: 'talk-word',
          'aria-expanded': String(open),
          onclick: () => {
            open = !open;
            body.hidden = !open;
            line.setAttribute('aria-expanded', String(open));
            fold.replaceChildren(icon(open ? 'fold' : 'unfold'));
            if (open) root.scrollIntoView({ block: 'nearest' }); // it opens downwards, often past the end of what's in view
          },
        },
        icon('next'),
        el('span', {}, 'Note for the next agent'),
        fold,
      ),
      root = el('div', { class: 'talk-note' }, el('div', { class: 'talk-by' }, line, wipe()), body);
    return root;
  }
  /** The note where it belongs: under the answer it came with, or under the message when that wasn't answered. m: a message; note: the chat's, or nothing. */
  return (m, note) => (note && (note.done ? m.id && m.to === note.wish : m.wish === note.wish) ? view(note) : null);
}
