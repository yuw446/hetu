// Files let go over the board, and notes shown as files.
//
// The desk hands over what it needs, by the names it has there. What's made later there, or changes, is read and set as desk.name.
import { portsOf, refusal } from '../cords/patch.js';
import { wayIn } from '../cords/file-ports.js';
import { OPEN } from '../shared/api.js';
import { grows, roomLeft } from '../boards/growing.js';
import { ownId } from '../boards/nest.js';
import { foldersAround, isFolder, roomsOf } from '../boards/folder.js';
import { makeOpening } from './opening.js';

export function makeDropping(desk) {
  const {
    PHONE,
    S,
    board,
    touch,
    offerUndo,
    flash,
    addPane,
    redraw,
    held,
    refused,
    titleOf,
    showTitle,
    showDress,
    noteText,
    paneById,
    filed,
  } = desk;
  /** Keep something with a card, whether its board is open or not. */
  function setAnywhere(id, change) {
    const laid = paneById(id),
      b = laid ? board() : boardWith(id),
      p = laid || b?.layout.panes.find((x) => x.id === ownId(id));
    if (!p || refused(p, change)) return;
    const were = portsOf(p).out.map((x) => x.name);
    for (const [k, v] of Object.entries(change))
      if (v === undefined) delete p[k];
      else p[k] = v;
    const gone = were.filter((name) => !portsOf(p).out.some((x) => x.name === name)); // a file of another kind gives out other things
    if (gone.length) b.layout.cables = b.layout.cables.filter((c) => c.from !== p.id || !gone.includes(c.out));
    touch(b);
    if (laid) {
      showDress(p);
      showTitle(id, titleOf(p));
      desk.newPorts(p);
      desk.flowSoon();
    }
  }
  const FILE_W = 408,
    FILE_H = 336,
    FILES = 10; // files let go at once
  /** The board a card is on, open or not. */
  const boardWith = (id) => S.boards.find((b) => b.layout.panes.some((p) => p.id === ownId(id)));
  /** Files let go on a card that can take them: each goes into it by a cord, from its own card above. This is once a file is kept, so its sockets are known. */
  function plugInto(made, over, file) {
    const from = paneById(made.id),
      to = paneById(over.id),
      layout = board().layout;
    if (!from || !to || held(to.id)) return;
    const cord = (out, inn) => ({ from: from.id, out, to: to.id, in: inn }),
      way = wayIn(
        from.file,
        portsOf(to).in,
        (name) => layout.cables.some((c) => c.to === to.id && c.in === name),
        (out, inn) => !refusal(layout, cord(out, inn)),
      );
    if (way) return desk.plug(cord(...way));
    const end = /\.([a-z0-9]{1,10})$/i.exec(file.name)?.[1].toLowerCase();
    flash(
      `${titleOf(to)} has no free socket for ${end ? `a .${end} file` : 'this file'}, so it’s on a card beside it.`,
    );
  }
  /** Whether no AI reads a card, by its own mark, its stack's, or because another private card closes it. */
  const closedToAi = (p) =>
    [p, ...foldersAround(board().layout, p)].some((x) => {
      const id = ownId(x.id),
        marks = desk.sensitive();
      return marks?.kind(id) === 'private' || marks?.isClosed(id);
    });
  const opening = makeOpening({
    ...desk,
    closedToAi,
    ...{ FILE_W, FILE_H, justFile: (p) => justFile(p), noteToFile: (p) => noteToFile(p) },
  });
  /** Files let go over the board: one into the empty File card under it, and each other on a card of its own. On a stack they go in it, and on a card
   *  that has sockets they land above it, plugged in. */
  async function dropFiles(list, spot, over) {
    const all = [...list],
      into = over?.app === 'file' && !over.piece ? over : null,
      stack = isFolder(over) ? (over.board ? null : over) : null,
      near = over && !into && !isFolder(over) ? over : null, // files land above a card they were let go on, not over it
      onto = near && near.app !== 'file' && portsOf(near).in.length ? near : null,
      home = stack?.id || (!into && over?.folder),
      made = [];
    if (into) filed.bring(into.id, all.shift());
    if (all.length && held()) return;
    const most = Math.min(FILES, Math.max(1, roomLeft())),
      n = Math.min(all.length, most);
    if (!n || !(await grows(n))) return;
    if (all.length > n)
      flash(
        most < FILES
          ? 'The board is full now, so not every file has a card.'
          : `${FILES} files at a time. The rest aren’t added.`,
      );
    const kept = []; // those that are in Hetu now: once all are, each opens in the card for its type
    let left = onto ? -1 : n;
    for (const file of all.slice(0, n)) {
      const at = near
        ? { x: near.x + near.w / 2, y: near.y - 48 - FILE_H / 2, free: roomsOf(board().layout) }
        : made.length || into
          ? null
          : spot;
      const p = addPane('file', {}, { at, w: FILE_W, h: FILE_H });
      made.push(p);
      if (home) desk.shift([p.id], home);
      filed.bring(p.id, file, null, () => {
        if (onto) return plugInto(p, onto, file);
        kept.push({ id: p.id, file });
        if (--left === 0) opening.openAll(kept);
      });
    }
    if (made.length && !PHONE.matches) offerUndo(made, made.length > 1 ? `${made.length} files` : 'File');
  }
  /** A note with nothing but a file in it can be shown as the file. */
  const justFile = (p) =>
    p.app === 'note' &&
    !OPEN &&
    /^!?\[[^\n]*\]\(\/desk\/files\/[0-9a-f]{16}\/[^\s()]+\)$/.test(noteText.get(p.piece)?.trim() ?? '');
  function noteToFile(p) {
    if (held()) return;
    const b = board();
    p.app = 'file';
    b.layout.cables = b.layout.cables.filter((c) => c.from !== p.id && c.to !== p.id); // what it takes in and gives out is known once it's open
    touch(b);
    redraw(p);
    desk.drawCords();
    desk.flowSoon();
  }
  /**
   * Show this note's file on a card beside that one. One that shows it already is drawn again, for its new version. missing: only answer whether none does.
   * only: whether it could be shown now.
   */
  function fileBeside(id, piece, title, { only = false, missing = false } = {}) {
    const p = paneById(id),
      all = S.boards.flatMap((b) => b.layout.panes).filter((x) => x.piece === piece);
    if (missing) return !all.length;
    if (all.length) {
      if (!only) for (const x of all) if (paneById(x.id)) redraw(paneById(x.id));
      return true;
    }
    if (!p || !board().layout.panes.includes(p) || OPEN || (!only && held())) return false;
    if (only) return roomLeft() > 0;
    return !!addPane(
      'file',
      { piece, title, file: 'image' },
      {
        at: { x: p.x + p.w + 24 + FILE_W / 2, y: p.y + FILE_H / 2, free: roomsOf(board().layout) },
        w: FILE_W,
        h: FILE_H,
      },
    );
  }
  return { setAnywhere, FILE_W, FILE_H, boardWith, dropFiles, fileBeside, opening };
}
