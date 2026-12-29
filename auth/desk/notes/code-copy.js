// The button in the corner of a code block that copies the code: in notes, read and written, in chats and in AI answers.
// It sits inside the <pre>, beside the <code>, so a block stays one node, as what draws and compares them counts on (note-card.css).
import { setIcon } from '../shared/icons.js';
import { render } from './markdown.js';

const SAID = 1600; // ms that it says it's copied

/** The button for one block. code: its <code>, read at the press. */
function copyButton(iconButton, code) {
  let timer = 0;
  const copy = iconButton('copy', 'Copy code', async (e) => {
    e.stopPropagation(); // a press on a note's text opens it to write in
    let how = ['check', 'Copied'];
    try {
      await navigator.clipboard.writeText(code.textContent);
    } catch {
      getSelection().selectAllChildren(code);
      how = ['warn', 'Couldn’t copy. The code is selected instead.'];
    }
    setIcon(copy, ...how);
    clearTimeout(timer);
    timer = setTimeout(() => setIcon(copy, 'copy', 'Copy code'), SAID);
  });
  copy.classList.add('code-copy');
  return copy;
}

/** Gives every code block on a page that's read its button. Answers the same page. */
export function withCopy(page, iconButton) {
  for (const code of page.querySelectorAll('pre > code')) code.parentNode.append(copyButton(iconButton, code));
  return page;
}

/** Markdown to read, as render() draws it, with those buttons. */
export const renderWithCopy = (iconButton, text, opts) => withCopy(render(text, opts), iconButton);

/** A code block in the writing box, for its editor. The button is no part of the text, and a press on it leaves the caret where it is. */
export const codeView = (iconButton) => () => {
  const dom = document.createElement('pre'),
    contentDOM = document.createElement('code'),
    copy = copyButton(iconButton, contentDOM);
  copy.contentEditable = 'false';
  copy.tabIndex = -1; // Tab stays the text's
  copy.addEventListener('mousedown', (e) => e.preventDefault());
  dom.append(contentDOM, copy);
  return {
    dom,
    contentDOM,
    stopEvent: (e) => copy.contains(e.target),
    ignoreMutation: (m) => m.type !== 'selection' && !contentDOM.contains(m.target),
  };
};
