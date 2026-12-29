// The stacks of a board that somebody works on together (together.js): a frame round the cards they see, by a name that the window showed. What's in it that they don't see is never hinted at:
// not how many there are, not what it's called there, and a piece of its front that belongs to one is left out.
import { foldersAround, insideOf, isFolder } from '../../desk/boards/folder.js';
import { repointed } from '../../desk/boards/front-rules.js';

const FRONT = ['view', 'front', 'around'];
const PIECE = ['card', 'sheet', 'show', 'control', 'type', 'w']; // not what its owner called it: the window didn't show that

/** Those of the ticked ids that are stacks: [{ id, real, name }]. name(pane): what friends get for its name, or ''. */
export const stacksOf = (layout, ticked, name) =>
  layout.panes
    .filter((p) => isFolder(p) && ticked.includes(p.id))
    .map((p, i) => ({ id: `s${i + 1}`, real: p.id, name: name(p) || 'Stack' }));

/** The stacks as they go out, and which one each card is in. every: the fields of any card that go (may.js). Answers { panes, inOne: real id → the show's id of its stack }. */
export function framesOf(s, layout, every) {
  const stacks = new Map((s.stacks || []).map((x) => [x.real, x])),
    cards = new Map(s.cards.map((c) => [c.real, c.id])),
    has = [...stacks.keys()].filter((id) => insideOf(layout, id).some((p) => cards.has(p.id))),
    around = (p) => stacks.get(foldersAround(layout, p).find((f) => has.includes(f.id))?.id)?.id,
    panes = has.flatMap((real) => {
      const p = layout.panes.find((x) => x.id === real),
        { id, name } = stacks.get(real),
        shows = repointed(
          Object.fromEntries(FRONT.filter((k) => p[k]).map((k) => [k, p[k]])),
          (x) => cards.get(x) || null,
        ),
        within = around(p);
      if (shows.front)
        shows.front = shows.front.map((r) => ({
          ...(r.h ? { h: r.h } : {}),
          pieces: r.pieces.map((x) => Object.fromEntries(PIECE.filter((k) => x[k]).map((k) => [k, x[k]]))),
        }));
      return [
        {
          ...{ id, app: 'folder', name },
          ...Object.fromEntries(every.filter((k) => p[k] !== undefined && p[k] !== null).map((k) => [k, p[k]])),
          ...shows,
          ...(p.view && !shows.view ? { view: 'none' } : {}),
          ...(p.open ? { open: true } : {}),
          ...(within ? { folder: within } : {}),
        },
      ];
    });
  return {
    panes,
    inOne: new Map(layout.panes.filter((p) => cards.has(p.id) && around(p)).map((p) => [p.id, around(p)])),
  };
}
