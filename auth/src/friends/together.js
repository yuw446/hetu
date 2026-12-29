// Working together on a board that's shown (shows.js): the page of whoever was let in is Hetu's own desk (desk/friends/visiting.js), and this is all it's given of the board.
//   - It's made anew from what may.js names, each time the board changes: never the board with some things taken out. A card goes by the id it has in the show, its artifact too.
//   - No name of the board, no version of it, and no word of a card or a cord that isn't shown.
//   - What they do comes back as small steps (doing.js), never as a board.
import { plainDial } from '../../desk/cards/dial-rules.js';
import { portsOf } from '../../desk/cords/patch.js';
import { filterOf } from '../../desk/video/filters.js';
import { framesOf } from './stacks.js';
import { CORDS, EVERY, SHOWS, SOCKET } from './may.js';

const only = (from, names) =>
  Object.fromEntries(names.filter((k) => from[k] !== undefined && from[k] !== null).map((k) => [k, from[k]]));

/** The sockets of a custom card, as they go out. */
export const portsFor = (ports) =>
  Object.fromEntries(['in', 'out'].map((side) => [side, (ports?.[side] || []).map((x) => only(x, SOCKET))]));

/** desk: boards/desk.js. titleOf(email, pane): a note's title as friends get it (offering.js shows it beside the tick), or ''. */
export function makeTogether({ desk, titleOf = () => '' }) {
  const boardOf = (s) => desk.list(s.email).find((b) => b.id === s.board) || null;
  function paneOf(s, c, p) {
    const pane = { id: c.id, app: p.app, ...only(p, [...EVERY, ...SHOWS[p.app]]) },
      name = p.app === 'note' ? titleOf(s.email, p) || 'Note' : c.by ? p.name : c.out.name;
    if (p.app === 'made')
      Object.assign(pane, {
        made: `card${c.id}`,
        title: name,
        ports: c.ports, // as they were when it was ticked, like its code
        ...(p.controls
          ? { controls: p.controls.map((x) => ({ name: x.name, type: x.type, label: 'A control' })) }
          : {}),
      });
    if (p.app === 'filter') pane.filter = filterOf(p);
    if (pane.dial) pane.dial = plainDial(p);
    if (name) pane.name = name;
    if (p.app === 'note') pane.piece = `note${c.id.replace(/\W/g, '')}`;
    return pane;
  }
  /** The cords between cards they see, as the board has them: [cable, by the show's own ids]. */
  function cordsOf(s, layout) {
    const shown = new Map(s.cards.map((c) => [c.real, c.id])),
      at = new Map(layout.panes.map((p) => [p.id, p])),
      by = new Map(s.cards.map((c) => [c.real, c])),
      // Only sockets that the card has on their page: an API call card's others are named after what it asks for.
      sees = (id) => paneOf(s, by.get(id), at.get(id));
    return layout.cables.flatMap((c) => {
      if (!shown.has(c.from) || !shown.has(c.to)) return [];
      const type = portsOf(sees(c.from)).out.find((x) => x.name === c.out)?.type;
      return CORDS.has(type) && portsOf(sees(c.to)).in.some((x) => x.name === c.in)
        ? [[c, { from: shown.get(c.from), out: c.out, to: shown.get(c.to), in: c.in }]]
        : [];
    });
  }
  /** The board as they get it: { panes, cables }. */
  function view(s) {
    const layout = boardOf(s)?.layout;
    if (!layout) return { panes: [], cables: [] };
    const at = new Map(layout.panes.map((p) => [p.id, p])),
      frames = framesOf(s, layout, EVERY);
    return {
      panes: [
        ...frames.panes,
        ...s.cards.flatMap((c) =>
          at.has(c.real) && Object.hasOwn(SHOWS, c.kind)
            ? [
                {
                  ...paneOf(s, c, at.get(c.real)),
                  ...(frames.inOne.has(c.real) ? { folder: frames.inOne.get(c.real) } : {}),
                },
              ]
            : [],
        ),
      ],
      cables: cordsOf(s, layout).map(([, c]) => c),
    };
  }
  /** What's there now, numbered: the number goes up when it changed. */
  function now(s) {
    const board = view(s),
      text = JSON.stringify(board);
    if (s.sees?.text !== text) s.sees = { text, n: (s.sees?.n || 0) + 1, board };
    return { n: s.sees.n, ...s.sees.board };
  }
  /** To every page, when it isn't as they had it. */
  function send(s) {
    const was = s.sees?.n,
      board = now(s);
    if (board.n !== was) s.streams.send({ board });
  }
  /** What their page knows of the custom cards: none of the code, which goes as each card's own page. */
  const madeOf = (s) =>
    s.cards
      .filter((c) => c.kind === 'made')
      .map((c) => ({
        id: `card${c.id}`,
        card: c.id,
        name: c.out.name,
        kind: c.frame,
        saves: true,
        saved: c.out.saved ?? null,
      }));
  return { boardOf, view, cordsOf, now, send, madeOf };
}
