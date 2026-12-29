// The comments on a work order, as its panels show them: who said each, when, and the words.
import { when } from './chat-bits.js';
import { SAYS } from './order-words.js';

/** notes: [{ id, by, words, at, name }], name for a person who isn't you. face(conn): an agent's { name, icon }. off(note): takes one off, or null where they only stand there. */
export const saidList = ({ el, icon, iconButton }, notes, face, off = null) =>
  notes.map((n) => {
    const who = n.by ? face(n.by) : null;
    return el(
      'li',
      { class: n.by ? 'theirs' : '' },
      el(
        'p',
        { class: 'order-who' },
        icon(n.by ? who?.icon || 'spark' : 'person'),
        el('b', {}, n.by ? who?.name || 'An AI' : n.name || 'You'),
        el('time', {}, when(n.at)),
        off ? iconButton('trash', SAYS.uncomment, () => off(n)) : null,
      ),
      el('p', {}, n.words),
    );
  });
