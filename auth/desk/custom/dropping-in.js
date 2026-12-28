// Files held over a custom card, as its page tells it (dropped.js): the line round a card that takes them, and the way on to the board for the others. The
// browser gives what's dragged to the page under it, so a card without a use for files steps aside until they're gone, and the board gets them itself.
import { OPEN } from '../shared/api.js';

const QUIET = 700; // ms without a word before they count as gone. Firefox says every 350 that something is still held there

export function makeDroppingIn({ root, name, flash }) {
  let timer = 0;
  const done = () => {
    clearTimeout(timer);
    removeEventListener('dragover', wait, true);
    root.classList.remove('drop-here', 'files-pass');
  };
  function wait() {
    clearTimeout(timer);
    timer = setTimeout(done, QUIET);
  }
  /** what: 'mine', '', 'board' or 'no'. It comes from the card's code, so it can be anything, and at any time. */
  return (what) => {
    if (what === 'no') return flash(`${name()} doesn’t take that kind of file.`);
    if (what !== 'mine' && (what !== 'board' || OPEN)) return done();
    root.classList.toggle('drop-here', what === 'mine');
    root.classList.toggle('files-pass', what === 'board');
    if (what === 'board') addEventListener('dragover', wait, true);
    wait();
  };
}
