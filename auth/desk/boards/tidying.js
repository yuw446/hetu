// Tidying up a board on the desk: asking first with a map of before and after, moving the cards there, and putting them back. The places come from
// arrange.js, and the question is tidy.js.
//
// The desk hands over what it needs, by the names it has there (makeTidying's call in desk.js). What's made later there is read as desk.name.
import { routes, roundPaths } from '../cords/route.js';
import { GRID, roomOf } from './space.js';
import { isFolder, coverOf, frameOf, roomsOf, OUT } from './folder.js';
import { icon } from '../shared/icons.js';
import { OPEN } from '../shared/api.js';
import { ownId } from './nest.js';
import { fleeting } from './fleeting.js';
import { slideTo } from './slides.js';
import { boxOf } from '../cords/boxes.js';

export function makeTidying(desk) {
  const {
    iconOf,
    accentOf,
    PHONE,
    fill,
    el,
    iconButton,
    S,
    board,
    here,
    laidOut,
    touch,
    ui,
    endUndo,
    nameStep,
    boardsHere,
    takeStep,
    placed,
    flash,
    heroRoom,
    paneEls,
    openPart,
    held,
    nameOn,
    place,
    paneById,
    portPoint,
    cordEnds,
    followCords,
    flowSoon,
    clearSelected,
    FADE,
    STILL,
    endTrace,
    applyCamera,
    wholeView,
  } = desk;
  // ---------- tidying up: the places come from arrange.js, and tidy.js asks first ----------
  // How a board lay before it was last tidied, kept in this browser until it's put back or the board is tidied again: pane id → [x, y].
  const BEFORE = OPEN ? 'hetu-open:before' : 'hetu-desk:before';
  const befores = () => {
    try {
      return JSON.parse(localStorage.getItem(BEFORE)) || {};
    } catch {
      return befores.here || {};
    }
  };
  function keepBefore(id, how) {
    const all = Object.fromEntries(
      Object.entries({ ...befores(), [id]: how }).filter(([k, v]) => v && S.boards.some((b) => b.id === k)),
    );
    befores.here = all; // private browsing or full: until the page closes
    try {
      localStorage.setItem(BEFORE, JSON.stringify(all));
    } catch {}
  }
  const beforeTidy = () => {
    const how = befores()[here().id];
    return how && laidOut().some((p) => how.places?.[ownId(p.id)]) ? how : null;
  };

  /** What tidying would do to the open board: where the panes go, and the maps of it before and after. */
  function tidyPlan({ closeUp, tidied, shuffled, insides }, only, within) {
    const l = board().layout,
      stands = (id) => coverOf(l, paneById(id)) || paneById(id);
    const at = tidied(l, {
      only,
      within,
      avoid: heroRoom(),
      portAt: (id, side, name) => {
        const q = portPoint(id, side, name);
        return q && !q.side ? Math.round(q.x - boxOf(paneEls.get(stands(id).id)).x) : GRID;
      },
    });
    const then = { ...l, panes: l.panes.map((p) => ({ ...p, ...at.get(p.id) })) },
      ends = cordEnds();
    const boxes = (x) =>
      new Map(
        x.panes
          .filter((p) => p.id !== OUT && !coverOf(x, p))
          .map((p) => [
            p.id,
            { p, ...(({ x, y, w, h }) => ({ x, y, w, h }))(isFolder(p) && p.open ? frameOf(x, p.id) : roomOf(p)) },
          ]),
      );
    const was = boxes(l),
      now = boxes(then),
      close = only && closeUp(was, now, only);
    const drawn = (rooms) => {
      const move = (id, q) => {
        const s = stands(id).id;
        return { ...q, x: q.x + rooms.get(s).x - was.get(s).x, y: q.y + rooms.get(s).y - was.get(s).y };
      };
      const list = [...rooms.values()].map(({ p, ...r }) => ({
        ...r,
        title: nameOn(p),
        icon: iconOf(p),
        accent: accentOf(p),
        frame: !!p.open,
        still: close?.still.has(p.id),
      }));
      return {
        rooms: list.toSorted((a, b) => !!b.still - !!a.still), // what moves lies over what stays
        ...(close ? { view: close.view } : {}),
        cords: roundPaths(
          routes(
            list.filter((r) => !r.frame),
            ends.map((c) => ({ from: c.from, to: c.to, live: c.live, a: move(c.from, c.a), b: move(c.to, c.b) })),
          ),
        ).map((d, i) => ({ d, still: close?.still.has(ends[i].from) && close.still.has(ends[i].to) })),
      };
    };
    // What only moves inside folded stacks can't be seen on the board, so then the maps show the insides of those.
    const moves = [...at.keys()].filter((id) => !paneById(id).open && !coverOf(l, paneById(id))).length,
      stacks = shuffled(l, at),
      look = (p) => ({ title: nameOn(p), icon: iconOf(p), accent: accentOf(p) });
    const [before, after] =
      moves || !stacks.length ? [drawn(was), drawn(now)] : [insides(l, stacks, look), insides(then, stacks, look)];
    return {
      at,
      was: before,
      now: after,
      moves,
      stacks,
      key: JSON.stringify([[...at], [...was].map(([id, { p, ...r }]) => [id, r]), l.cables]),
    };
  }
  /** only: a Set of cards, to tidy just those. within: ids of stacks, to tidy just what's in them. */
  async function askTidy(only = null, within = null) {
    if (held()) return;
    const b = board(),
      from = document.activeElement,
      can = () => !S.focused && !PHONE.matches && board() === b && !document.querySelector('dialog[open]');
    if (can())
      await openPart('boards/tidy.js', (m) => {
        if (can()) offerTidy(m, only, within, from);
      }); // they may have gone on while it came
  }
  function offerTidy(m, only, within, from) {
    const plan = () => tidyPlan(m, only, within?.filter(paneById)),
      named = (n) => `${n} stack${n === 1 ? '' : 's'}`;
    const tidyNow = () =>
      flash(
        only
          ? 'These cards are tidy already.'
          : within
            ? `${within.length > 1 ? 'These stacks are' : 'This stack is'} tidy inside already.`
            : laidOut().length > 1
              ? 'This board is tidy already.'
              : 'There’s nothing to tidy here yet.',
      );
    const first = plan();
    if (!first.moves && !first.stacks.length) return tidyNow();
    m.openTidy({
      el,
      fill,
      iconButton,
      asks: only
        ? 'Tidy these cards?'
        : !within
          ? 'Tidy up this board?'
          : within.length > 1
            ? 'Tidy up inside these stacks?'
            : 'Tidy up inside this stack?',
      tidyNow,
      plan,
      restore: from === document.body ? null : from,
      go: ({ at, moves, stacks }) => {
        const b = board(),
          stay = only || within || !moves, // the board as a whole looks as it did
          cam = { ...b.layout.camera },
          did = moves ? `${moves} card${moves === 1 ? '' : 's'}` : `inside ${named(stacks.length)}`;
        keepBefore(here().id, {
          places: Object.fromEntries(laidOut().map((p) => [ownId(p.id), [p.x, p.y]])),
          camera: stay ? null : cam,
        });
        clearSelected();
        endTrace();
        endUndo();
        nameStep({
          says: stay ? `tidied ${did}` : 'tidied the board',
          tidy: here().id,
          cam,
        });
        glide(at, () => (stay ? cam : fromTop(wholeView())));
        fill(
          ui.tidied,
          el('span', { role: 'status' }, `Tidied ${did}`),
          el(
            'button',
            {
              type: 'button',
              class: 'picked-fold',
              title: 'Ctrl or ⌘ and Z',
              onclick: () => {
                if (desk.steps.top(boardsHere())?.tidy) takeStep(false);
                else putBack();
              },
            },
            icon('undo'),
            'Put it back',
          ),
          iconButton('close', 'Keep it tidy', () => {
            ui.tidied.hidden = true;
          }),
        );
        ui.tidied.hidden = false;
        fleeting(ui.tidied, 8000, () => {
          ui.tidied.hidden = true;
        }); // the board's own menu can still put it back
      },
    });
  }
  /** A board too big to show whole begins at its top left. */
  function fromTop(cam) {
    const rooms = roomsOf(board().layout),
      at = (k) => Math.max(cam[k], 2 * GRID - Math.min(...rooms.map((r) => r[k])) * cam.scale);
    return { ...cam, x: at('x'), y: at('y') };
  }
  function putBack() {
    const how = beforeTidy(),
      b = board();
    if (!how || S.focused || held()) return;
    keepBefore(here().id, null);
    ui.tidied.hidden = true;
    clearSelected();
    endTrace();
    nameStep({ says: 'put the board back as it was before tidying', cam: { ...b.layout.camera } });
    glide(
      new Map(
        laidOut()
          .map((p) => [p.id, how.places[ownId(p.id)]])
          .filter(([, at]) => at)
          .map(([id, [x, y]]) => [id, { x, y }]),
      ),
      () => how.camera || b.layout.camera,
    );
  }
  /** Move many cards to their places at once, and the view with them. Only places change, so what plays, records or runs goes on. */
  const GLIDE = 480;
  let glideTimer = 0;
  function glide(at, view) {
    const b = board();
    const go = () => {
      for (const p of b.layout.panes) if (at.has(p.id)) Object.assign(p, at.get(p.id));
      if (board() !== b) return touch(b); // they went to another board while it faded
      const all = b.layout.panes.filter((p) => paneEls.has(p.id)),
        put = () => all.forEach((p) => place(paneEls.get(p.id), p));
      if (STILL.matches || PHONE.matches) put();
      else
        slideTo(
          all.map((p) => paneEls.get(p.id)),
          put,
          { ms: GLIDE, easing: 'ease-in-out' },
        );
      if (at.size) {
        desk.codeCard?.reseat();
        desk.devCard?.reseat();
      }
      b.layout.camera = view();
      applyCamera();
      placed();
      touch(b);
      flowSoon();
    };
    clearTimeout(glideTimer);
    if (STILL.matches) {
      // less motion: it fades out and in, and nothing is seen to move
      ui.world.classList.add('hush');
      glideTimer = setTimeout(() => {
        go();
        followCords();
        glideTimer = setTimeout(endGlide, 60);
      }, FADE);
      return;
    }
    ui.stage.classList.add('gliding');
    go();
    followCords(GLIDE + 40);
    glideTimer = setTimeout(endGlide, GLIDE + 40);
  }
  function endGlide() {
    ui.stage.classList.remove('gliding');
    ui.world.classList.remove('hush');
  }

  return { keepBefore, beforeTidy, askTidy, putBack, GLIDE, glide };
}
