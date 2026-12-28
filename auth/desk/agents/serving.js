// What the desk does for others beside showing cards: custom cards that change Hetu (mods.js), cards an agent uses as tools (tool.js), and which card is picked (picked.js).
//
// The desk hands over what it needs, by the names it has there. What's made later there, or changes, is read and set as desk.name.
import { isFolder, coverOf, insideOf, shownOf } from '../boards/folder.js';
import { aboutToChange } from '../boards/changed.js';
import { icon } from '../shared/icons.js';
import { OPEN } from '../shared/api.js';
import { portsOf, sameCord } from '../cords/patch.js';
import { colourHex } from '../cards/dress.js';
import { isUnder, ownId } from '../boards/nest.js';
import { safe } from '../settings/safe.js';
import { get } from '../shared/parts.js';

export function makeServing(desk) {
  const {
    flows,
    numberInto,
    textInto,
    boardColour,
    SCHEME,
    DARK,
    PHONE,
    trouble,
    cardKind,
    S,
    dirty,
    board,
    here,
    laidOut,
    touch,
    flush,
    ui,
    openMade,
    addExample,
    notHers,
    flash,
    paneEls,
    selected,
    helpers,
    fitEdges,
    isFolded,
    isBrief,
    paneById,
    titleFor,
    ai,
    made,
    system,
    flowSoon,
    seen,
    STILL,
    tracedCord,
    devOn,
    sfx,
    frozen,
    behind,
  } = desk;
  /** Custom cards that change Hetu itself, as with a cursor of one's own (mods.js). Not on the board without a sign-in or a copy on a computer. */
  function wireMods() {
    if (OPEN || S.home) return;
    get('custom/mods.js').then(
      (m) => {
        desk.mods = m.makeMods(helpers, {
          safe: safe.on(),
          dev: devOn,
          still: STILL,
          dark: DARK,
          scheme: () => SCHEME.now,
          flash,
          ownId,
          changed: () => {
            made.here?.modsChanged();
            system.here?.changed();
          },
          heal: () => made.here?.heal(),
          sealed: () => !!made.here?.sealed(),
          of: S.profile === 'work' ? ':work' : '',
          addStarter: S.owner ? () => addExample('mods', 0) : null,
        });
        desk.mods.begin();
      },
      (e) => console.error(e),
    );
  }
  /** Cards an agent may use as tools (tool.js): for an owner, once the board is drawn. */
  function wireTool() {
    if (OPEN || !S.settings.canDev) return;
    get('agents/harmless-press.js').then(
      (m) => m.makePressing(desk),
      (e) => console.error(e),
    );
    get('agents/tool.js').then(
      ({ makeTool }) => {
        desk.tool = makeTool(
          { ...helpers, icon },
          {
            rang: () => sfx('ask'),
            board,
            node: (id) => paneEls.get(id),
            stands: (id) => coverOf(seen(), paneById(id))?.id || id,
            title: (id) => titleFor(id),
            onPlan: (id) => (S.ai ? ai.onPlan(id) : ''),
            allowed: () => S.ai && ai.allowed(),
            flush,
            points: fitEdges,
            changed: () => {
              if (safe.on()) flowSoon();
              if (S.ai) ai.show();
            },
            theme: () => (boardColour() ? colourHex(boardColour(), DARK.matches) : ''),
            use: (gives, takes, among) => {
              aboutToChange([...among]);
              return made.use(gives, takes, among);
            },
            slide: (id, value) => {
              aboutToChange([id]);
              paneById(id).value = value; // the card follows by itself, its number too (limits.js)
              notHers(touch);
            },
          },
        );
        document.body.append(desk.tool.bar);
        desk.tool.refresh();
        if (S.ai)
          get('agents/judge.js').then(
            ({ makeJudge }) => {
              desk.judge = makeJudge({ ...helpers, icon }, { current: () => board().id, open: openMade, flush });
              document.body.append(desk.judge.root);
              desk.tool.judge = desk.judge;
              desk.judge.refresh();
            },
            (e) => console.error(e),
          );
      },
      (e) => console.error(e),
    );
  }
  /** Which card is selected, for an agent they ask about it (picked.js): for an owner. */
  function wirePicked() {
    if (OPEN || !S.settings.canDev) return;
    get('boards/picked.js').then(
      ({ makePicked }) => {
        desk.picking = makePicked({
          board: () => here().id,
          own: (id) => {
            const way = board().inside,
              rest = way && isUnder(id, way) ? id.slice(way.length + 1) : id;
            return rest.split('.')[0];
          },
          chosen: () => [...selected],
          filled: () => S.focused?.id || S.deckOpen,
          traced: () => {
            const cord = tracedCord();
            return cord ? { cord } : desk.traced?.id ? { id: desk.traced.id } : null;
          },
          has: (id) => !!paneById(id),
          fault: (id) => trouble.recent(id, id ? cardKind(paneById(id)) : 'the desk'),
          unsaved: () => dirty.has(here().id),
          phone: () => PHONE.matches,
          zoom: () => (PHONE.matches ? 100 : board().layout.camera.scale * 100),
        });
      },
      (e) => console.error(e),
    );
    // What's in view, for an agent that asks (view.js), and what cords carry.
    Promise.all([get('boards/view.js'), get('boards/cord-values.js'), get('agents/typing.js')]).then(
      ([{ makeView }, { makeCordValues }, { makeTyping }]) => {
        const typing = makeTyping();
        const own = (id) => {
          const way = board().inside;
          return (way && isUnder(id, way) ? id.slice(way.length + 1) : id).split('.')[0];
        };
        const view = makeView({
          on: () => S.settings.seeView !== false,
          board: () => here().id,
          behind: () => [...behind.keys()],
          own,
          phone: () => PHONE.matches,
          camera: () => board().layout.camera,
          filled: () => S.focused?.id || S.deckOpen,
          stage: () => (PHONE.matches ? ui.deck : ui.stage),
          area: () => (PHONE.matches ? ui.deck : ui.stage).getBoundingClientRect(),
          level: () => (desk.beside?.on() ? 'boards' : ['cards', 'shapes', 'groups'][desk.far.level()]),
          cards: () => {
            const l = seen();
            return laidOut().map(({ id }) => {
              const p = l.panes.find((x) => x.id === id),
                f = coverOf(l, p);
              return {
                id,
                own: own(id),
                node: paneEls.get(id),
                fold: isFolded(p) ? 'bar' : isBrief(p) ? 'essentials' : 'open',
                frame: isFolder(p) && !!p.open,
                ...(f && f !== p ? { in: f.id, front: !isFolded(f) && shownOf(l, f).includes(id) } : {}),
                ...(isFolder(p) ? { holds: insideOf(l, id).map((x) => x.id) } : {}),
              };
            });
          },
        });
        // What some cords carry, for the Claude Code that looks for a fault along them (cord-values.js).
        const values = makeCordValues({
          board: () => here().id,
          type: (c) =>
            flows().cables.some((x) => sameCord(x, c))
              ? portsOf(paneById(c.from)).out.find((x) => x.name === c.out)?.type
              : undefined,
          number: (c) => numberInto(c.to, c.in),
          text: (c) => textInto(c.to, c.in).find((x) => x.id === c.from)?.text,
        });
        desk.viewing = {
          /** A card as it looks now, for an agent that asked (looking.js). */
          look: async (...asked) =>
            (await get('agents/looking.js')).makeLooking({
              find: (card) => {
                const id = laidOut().find((x) => own(x.id) === card)?.id;
                return id
                  ? {
                      pane: paneById(id),
                      node: paneEls.get(id),
                      version: S.boards.find((b) => b.layout.panes.some((x) => x.id === card))?.version,
                    }
                  : null;
              },
              saved: async () => {
                if (dirty.size) await flush();
                return !dirty.size;
              },
              frozen: () => frozen.come(),
              typing,
            })(...asked),
          heard(looks, asks) {
            view.heard(looks);
            values.heard(asks);
          },
        };
      },
      (e) => console.error(e),
    );
  }
  return { wireMods, wireTool, wirePicked };
}
