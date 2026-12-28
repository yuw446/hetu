// Files dragged onto a card that takes files. It takes the ones that fit, over its whole face, with a line round it while they're over it. What it can't take is
// left to the board, which gives each file a card (boards/gestures.js).

/** Whether what's dragged is files. */
export const hasFiles = (e) => !!e.dataTransfer?.types.includes('Files');

/** The types of the files on their way. The browser tells no names before they're let go, and '' for a type it doesn't know. */
const typesOf = (e) => [...e.dataTransfer.items].filter((x) => x.kind === 'file').map((x) => x.type);

/** Have a card take files. fits(type, name): whether it's one for this card; name is '' while it's still in the hand. most: how many at once.
 *  may(): whether the card can take one now. take(files): they were let go. */
export function takeDrop(root, { fits = () => true, most = Infinity, may = () => true, take }) {
  const mark = (on) => root.classList.toggle('drop-here', on),
    can = (e) => !e.defaultPrevented && hasFiles(e) && may() && !root.closest('.clamped');
  root.addEventListener('dragover', (e) => {
    const types = can(e) ? typesOf(e) : [],
      ok = types.some((type) => !type || fits(type, ''));
    mark(ok);
    if (!ok) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = 'copy';
  });
  root.addEventListener('dragleave', (e) => {
    if (!root.contains(e.relatedTarget)) mark(false);
  });
  root.addEventListener('drop', (e) => {
    mark(false);
    if (!can(e)) return;
    const all = [...e.dataTransfer.files],
      mine = all.filter((f) => fits(f.type, f.name)).slice(0, most);
    if (!mine.length) return;
    e.preventDefault();
    take(mine);
    const files = all.filter((f) => !mine.includes(f));
    if (files.length) root.dispatchEvent(new CustomEvent('files-left', { bubbles: true, detail: files }));
  });
}
