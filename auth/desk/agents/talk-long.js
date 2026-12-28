// Long texts in a chat. What was sent to a card or an agent shows as a short note, with the whole message folded under "Details". A long message of the
// owner's shows its first lines, and a press shows the rest. Both stay as the owner left them while the page is open. An AI's answers aren't cut.

const LINE = 44, // letters on a line of the panel, about
  MOST = 10; // lines that show whole
const lines = (text) => text.split('\n').reduce((n, x) => n + Math.max(1, Math.ceil(x.length / LINE)), 0);
export const isLong = (text) => lines(text) > MOST;

/** Answers long(key, node, text): the node, with a button after it where the text is long. key: what it's remembered by. */
export function makeLong({ el }) {
  const open = new Set();
  return (key, node, text) => {
    if (!isLong(text)) return node;
    const more = el('button', { type: 'button', class: 'talk-word talk-more-of' });
    const turned = () => {
      node.classList.toggle('talk-cut', !open.has(key));
      more.textContent = open.has(key) ? 'Show less' : 'Show all';
      more.setAttribute('aria-expanded', String(open.has(key)));
    };
    more.addEventListener('click', () => {
      if (!open.delete(key)) open.add(key);
      turned();
      if (!open.has(key)) node.scrollIntoView({ block: 'nearest' }); // its beginning can be far above by then
    });
    turned();
    return [node, more];
  };
}

const SHORT = 140;
/** What stands for a text that came without a note: its own first sentence, cut where that's long. Never a guess at what it means. */
export function firstOf(text) {
  const line = text
      .trim()
      .split('\n')[0]
      .replace(/^(?:#+|[-*])\s+/, ''),
    first = line.match(/^.+?(?:[.!?](?=\s)|[。！？])/)?.[0] ?? line;
  return first.length > SHORT ? `${first.slice(0, SHORT).replace(/\s+\S*$/, '')}…` : first;
}
/** Answers brief(key, { note, text, open, of }): the note, and "Details" with the whole text. open: unfolded until the owner folds it. of: whose details, for who can't see them. */
export function makeBrief({ el, icon }) {
  const left = new Map(); // key → open or folded, by the owner's press
  return (key, { note, text, open = false, of }) => {
    const says = note || firstOf(text),
      line = el('p', { class: 'brief-note' }, says);
    if (says === text.trim()) return [line];
    const whole = el('p', { class: 'brief-whole' }, text),
      more = el('button', { type: 'button', class: 'brief-more', 'aria-label': `Details: ${of}` }, 'Details'),
      turned = (is) => {
        whole.hidden = !is;
        more.setAttribute('aria-expanded', String(is));
        more.replaceChildren('Details', icon(is ? 'fold' : 'unfold'));
      };
    more.addEventListener('click', () => {
      left.set(key, whole.hidden);
      turned(whole.hidden);
    });
    turned(left.get(key) ?? open);
    return [line, more, whole];
  };
}
