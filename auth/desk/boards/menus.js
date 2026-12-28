// The right-click menus of boards, stacks, cards and chosen cards. How a menu looks and works is in menu.js.
//
// The desk hands over what it needs, by the names it has there. What's made later there is read as desk.name.
import { friends } from '../friends/friends.js';
import { menuScale } from './camera.js';
import { group } from './fixed.js';
import { alongWith } from './order.js';
import { upstream, STEPS } from '../cords/patch.js';
import { hasBrief } from './space.js';
import { isFolder, coverOf, closedWith, frontOf, frameCard } from './folder.js';
import { icon, kindMark } from '../shared/icons.js';
import { OPEN } from '../shared/api.js';
import { linking } from './linking.js';
import { toolOf } from '../agents/uses.js';
import { isBoardCard } from './nest.js';
import { penItem } from '../notes/note-pen.js';
import { makeStackItems } from './stack-items.js';
import { makeOwning } from '../basics/owning.js';

export function makeMenus(desk) {
  const {
    takesItem,
    boardOf,
    iconOf,
    labelFor,
    PHONE,
    S,
    board,
    appOf,
    switchBoard,
    fold,
    chooseItem,
    feedbackItems,
    kinds,
    create,
    keepLines,
    copyItem,
    settingsItems,
    cardSteps,
    boardItems,
    flash,
    fitItem,
    closeCards,
    removePane,
    paneEls,
    selected,
    reloadApps,
    asFixed,
    shutBy,
    sensitiveItem,
    howtoItem,
    stackAsCode,
    storyItem,
    titleOf,
    dressItem,
    edgeItem,
    isFolded,
    isBrief,
    collapse,
    paneById,
    ai,
    wrongItem,
    made,
    opening,
    things,
    cordItems,
    seen,
    chooseFront,
    isLayer,
    pastItem,
    keepsItem,
    drawnItem,
    passBy,
    freezeItems,
    openFolder,
    openStacks,
    foldCards,
    letOut,
    renameItems,
    traceItem,
    goIn,
    copyBoard,
    chooseItems,
    runsIn,
    stopRuns,
    haltItem,
    askTidy,
    canEdit,
    editCode,
    devOn,
    openCardVersions,
    openCardTests,
    openCardStory,
    openSite,
    openSiteStory,
    savedItem,
    showTools,
    focusPane,
    unfocus,
    talkItems,
    closeDeckView,
  } = desk;
  const owning = makeOwning(desk),
    stackItems = makeStackItems(desk);
  // ---------- right-click menus (menu.js) ----------
  // On a pane's bar, a board's tab and the empty board. A right-click inside an app's pane goes to the app (it's
  // another page), so each app draws its own menu there. A text field has a menu of its own, with the card's in it.
  const menuIcon = (name) => (!name ? null : name.startsWith('kind:') ? kindMark(name.slice(5)) : icon(name));
  /** A menu about something on the board follows its zoom (camera.js). Fingers, and a card that fills the window, get the full size. */
  const FINGERS = matchMedia('(pointer: coarse)');
  const menuSize = () => (PHONE.matches || FINGERS.matches || S.focused ? 1 : menuScale(board().layout.camera.scale));
  /** ⌘ on a Mac or an iPad, Ctrl elsewhere, for the keys that a menu shows. */
  const KEY = /Mac|iP(hone|ad|od)/.test(navigator.platform || '') ? '⌘' : 'Ctrl+';
  /** A card's menu, or the one for all that are chosen, when it's one of them. New entries go in one of the groups, so the first level stays short. */
  const paneMenu = (p) =>
    selected.size > 1 && selected.has(p.id) && S.focused?.id !== p.id
      ? chosenMenu(p, [...selected])
      : isFolder(p)
        ? folderMenu(p)
        : cardMenu(p);
  function chosenMenu(p, picked) {
    const ids = [p.id, ...picked.filter((id) => id !== p.id && paneById(id))],
      n = ids.length,
      all = ids.map(paneById),
      l = board().layout;
    const stacks = all.filter((x) => isFolder(x) && !x.board),
      folds = all.filter((x) => !x.open),
      goes = closedWith(l, ids).length;
    const past = [true, false]
      .map((off) => [off, all.filter((x) => !!x.off !== off && (!off || isLayer(l, x.id)))])
      .find(([, some]) => some.length);
    const running =
      ai.here &&
      desk.runs.size &&
      (() => {
        const where = alongWith(desk.order.chains, runsIn(l, ids));
        return [...desk.runs].some((id) => where.has(id));
      })();
    return asFixed(
      [
        running ? { label: 'Stop what’s running in these', icon: 'stop', onSelect: () => stopRuns(ids) } : null,
        copyItem(p, ids),
        group('Settings', 'tune', settingsItems(p, ids)),
        { fix: true, label: `Stack these ${n}`, icon: 'stack', onSelect: () => foldCards(ids) },
        PHONE.matches
          ? null
          : { fix: true, label: `Tidy up these ${n}…`, icon: 'tidy', onSelect: () => askTidy(new Set(ids)) },
        PHONE.matches || !stacks.length
          ? null
          : {
              fix: true,
              label: stacks.length > 1 ? `Tidy up inside the ${stacks.length} stacks…` : 'Tidy up inside the stack…',
              icon: 'tidy',
              onSelect: () =>
                askTidy(
                  null,
                  stacks.map((x) => x.id),
                ),
            },
        ...freezeItems(ids),
        past
          ? {
              label: `${past[0] ? 'Pass by' : 'Put back in'} ${past[1].length === n ? `these ${n}` : `the ${past[1].length} that can be`}`,
              icon: 'past',
              onSelect: () =>
                passBy(
                  past[1][0].id,
                  past[1].map((x) => x.id),
                ),
            }
          : null,
        group(`Move these ${n}`, 'open', [...boardItems(ids), 'sep', ...stackItems(p, ids)]),
        group('View', 'eye', [
          folds.some((x) => isFolded(x) || isBrief(x))
            ? { label: 'Open these cards', icon: 'unfold', onSelect: () => collapse(ids, false) }
            : null,
          folds.some((x) => !isFolded(x) && !isBrief(x) && hasBrief(x))
            ? { label: 'Show only their essentials', icon: 'brief', onSelect: () => collapse(ids, 'brief') }
            : null,
          folds.some((x) => !isFolded(x))
            ? { label: 'Collapse to their bars', icon: 'fold', onSelect: () => collapse(ids, true) }
            : null,
          fitItem(ids),
          'sep',
          stacks.some((x) => !x.open)
            ? {
                label: stacks.length > 1 ? 'Open the stacks' : 'Open the stack',
                icon: 'stackopen',
                onSelect: () => openStacks(ids, true),
              }
            : null,
          stacks.some((x) => x.open)
            ? { label: 'Stack them again', icon: 'stack', onSelect: () => openStacks(ids, false) }
            : null,
          all.every(appOf) ? { label: `Reload these ${n}`, icon: 'reload', onSelect: () => reloadApps(ids) } : null,
          all.every((x) => x.app === 'made')
            ? {
                label: `Start these ${n} again`,
                icon: 'reload',
                onSelect: () => {
                  for (const id of ids) made.reload(id);
                },
              }
            : null,
        ]),
        group('Look', 'palette', [dressItem(p, ids), edgeItem(ids)]),
        ...keepLines(p, ids),
        sensitiveItem(p, ids),
        'sep',
        {
          label: isFolder(p) && !p.board ? 'Just this stack' : 'Just this card',
          icon: iconOf(p),
          items: () => (isFolder(p) ? folderMenu(p) : cardMenu(p)),
        },
        'sep',
        stacks.length
          ? {
              fix: true,
              label: `Close these ${n} and what’s in the ${stacks.length > 1 ? 'stacks' : 'stack'}…`,
              icon: 'trash',
              items: () => [
                { label: `Close all ${goes}`, icon: 'trash', danger: true, onSelect: () => closeCards(ids) },
              ],
            }
          : {
              fix: true,
              label: `Close these ${n}`,
              icon: 'close',
              key: KEY === '⌘' ? '⌫' : 'Del',
              onSelect: () => closeCards(ids),
            },
      ],
      shutBy(p.id),
    );
  }
  /** The looks of a card, and what's in More for a card and a stack alike. */
  const lookGroup = (p) =>
    group('Look', 'palette', [...(isFolder(p) ? [] : renameItems(p)), dressItem(p), edgeItem([p.id])]);
  const wideItem = (p, focused) => ({
    label: focused ? 'Back to the board' : 'Fill the window',
    icon: focused ? 'shrink' : 'expand',
    onSelect: () => (S.deckOpen ? closeDeckView() : focused ? unfocus() : focusPane(p.id)),
  });
  function folderMenu(p) {
    const l = seen(),
      open = !!l.panes.find((x) => x.id === p.id)?.open,
      focused = S.focused?.id === p.id,
      boxes = frontOf(l, p),
      view = boxes.length > 0 && paneById(boxes.find((x) => !x.control)?.card || boxes[0].card),
      whole = isBoardCard(p),
      there = boardOf(p);
    // What goes when it's closed with its cards: not what's in a board card, which is on a board of its own.
    const own = whole ? [] : closedWith(l, [p.id]);
    return asFixed(
      [
        haltItem(p),
        whole
          ? there
            ? { label: 'Go to the cards in it', icon: 'enter', onSelect: () => goIn(p.id) }
            : null
          : {
              label: open ? 'Stack them again' : 'Open the stack',
              icon: open ? 'stack' : 'stackopen',
              onSelect: () => openFolder(p.id, !open),
            },
        whole || focused || PHONE.matches
          ? null
          : { fix: true, label: 'Tidy up inside…', icon: 'tidy', onSelect: () => askTidy(null, [p.id]) },
        pastItem(p),
        ...talkItems(p),
        focused ? null : copyItem(p, [p.id]),
        focused ? null : linking.item(p),
        desk.pins?.item(p),
        ...renameItems(p),
        focused ? null : group('Move', 'open', [...boardItems([p.id]), 'sep', ...stackItems(p, [p.id])]),
        group('Connect', 'cord', [...(open ? [] : cordItems(p)), focused ? null : traceItem(p)]),
        group('View', 'eye', [
          open || !view || (PHONE.matches && boxes.length > 1) ? null : wideItem(p, focused),
          open
            ? null
            : {
                label: isFolded(p) ? 'Open this card' : 'Collapse',
                icon: isFolded(p) ? 'unfold' : 'fold',
                onSelect: () => collapse([p.id], !isFolded(p)),
              },
          { fix: true, label: 'Choose what shows…', icon: 'tune', onSelect: () => chooseFront(p.id) },
          there ? { label: 'Open this board by itself', icon: 'open', onSelect: () => switchBoard(there.id) } : null,
        ]),
        lookGroup(p),
        group('More', 'more', [
          howtoItem(p),
          storyItem(p),
          desk.cardLinkItem(p),
          ...(focused ? [] : keepLines(p, [p.id])),
          whole ? null : sensitiveItem(p),
          whole || OPEN || !S.settings.canDev || S.home
            ? null
            : { label: 'Translate to code…', icon: 'code', disabled: S.offline, onSelect: () => stackAsCode(p) },
          there ? { fix: true, label: 'Make this one a copy', icon: 'copy', onSelect: () => copyBoard(p.id) } : null,
          focused ? null : chooseItems(p),
          ...feedbackItems(open || boxes.length !== 1 ? p : view), // folded, its bar stands for the one card it shows
        ]),
        'sep',
        ...freezeItems([p.id]),
        whole ? null : friends.item(p),
        whole
          ? {
              fix: true,
              label: there ? 'Take off the board (the board is kept)' : 'Close it',
              icon: 'close',
              onSelect: () => removePane(p.id),
            }
          : {
              fix: true,
              label: frameCard(l, p) ? 'Take the frame off (both cards stay)' : 'Take the stack apart (its cards stay)',
              icon: 'close',
              onSelect: () => letOut(p.id),
            },
        whole
          ? null
          : {
              fix: true,
              label: 'Close the stack and its cards…',
              icon: 'trash',
              items: () => [
                { label: `Close all ${own.length}`, icon: 'trash', danger: true, onSelect: () => closeCards([p.id]) },
              ],
            },
      ],
      shutBy(p.id),
    );
  }
  function cardMenu(p) {
    const a = appOf(p),
      focused = S.focused?.id === p.id || S.deckOpen === p.id,
      folded = isFolded(p);
    const frame = paneEls.get(p.id)?.querySelector('iframe');
    const before = focused ? [] : upstream(board().layout, p.id).filter((x) => !coverOf(board().layout, x)),
      open = before.some((x) => !isFolded(x));
    if (p.frozen)
      return asFixed(
        [
          ...freezeItems([p.id]),
          ...talkItems(p),
          focused ? null : copyItem(p, [p.id]),
          focused ? null : group('Move', 'open', [...boardItems([p.id]), 'sep', ...stackItems(p, [p.id])]),
          group('Connect', 'cord', [...cordItems(p), focused ? null : traceItem(p)]),
          focused
            ? null
            : {
                label: folded || isBrief(p) ? 'Open this card' : 'Collapse to its bar',
                icon: folded || isBrief(p) ? 'unfold' : 'fold',
                onSelect: () => collapse([p.id], !(folded || isBrief(p))),
              },
          lookGroup(p),
          'sep',
          closeItem(p),
        ],
        shutBy(p.id),
      );
    const wrong = wrongItem(p),
      failed = wrong?.label === 'What’s wrong'; // up front only when something is
    return asFixed(
      [
        haltItem(p),
        failed ? wrong : null,
        folded || isBrief(p) ? null : penItem(p),
        pastItem(p),
        ...cardSteps.items(p),
        ...talkItems(p),
        made.here?.shapeItem(p),
        focused ? null : copyItem(p, [p.id]),
        focused ? null : group('Settings', 'tune', settingsItems(p, [p.id])),
        desk.pins?.item(p),
        friends.item(p),
        p.app === 'site' && S.site && !OPEN && !S.home
          ? {
              fix: true,
              label: 'Website version history…',
              icon: 'book',
              disabled: S.offline,
              onSelect: () => openSiteStory({ card: p.id, called: titleOf(p) }),
            }
          : null,
        // What only this kind of card has, when it's for every day.
        ...(p.app !== 'made'
          ? []
          : [
              canEdit(p) ? { fix: true, label: 'Edit its code', icon: 'code', onSelect: () => editCode(p.id) } : null,
              OPEN
                ? null
                : {
                    fix: true,
                    label: 'Content version history…',
                    icon: 'history',
                    disabled: S.offline,
                    onSelect: () => openCardVersions(p.id),
                  },
              S.owner && !OPEN && !S.home
                ? {
                    fix: true,
                    label: 'Card version history…',
                    icon: 'book',
                    disabled: S.offline,
                    onSelect: () => openCardStory(p.id),
                  }
                : null,
              S.owner && !OPEN && !S.home
                ? {
                    fix: true,
                    label: 'Tests…',
                    icon: 'test',
                    disabled: S.offline,
                    onSelect: () => openCardTests(p.id),
                  }
                : null,
              S.site && !OPEN && !S.home
                ? {
                    fix: true,
                    label: 'Put on a website…',
                    icon: 'globe',
                    disabled: S.offline,
                    onSelect: () => openSite(p.id),
                  }
                : null,
              { label: 'Start it again', icon: 'reload', onSelect: () => made.reload(p.id) },
            ]),
        ...(p.app === 'made' ? [] : owning.items(p)),
        ...(focused ? [] : opening.items(p)),
        takesItem(p)
          ? { fix: true, label: 'Choose its item…', icon: 'box', disabled: S.offline, onSelect: () => chooseItem(p.id) }
          : null,
        a && frame
          ? {
              label: 'Reload',
              icon: 'reload',
              onSelect: () => void (frame.src = a.url),
            }
          : null,
        focused ? null : group('Move', 'open', [...boardItems([p.id]), 'sep', ...stackItems(p, [p.id])]),
        group('Connect', 'cord', [
          ...cordItems(p),
          focused ? null : traceItem(p),
          S.ai && !OPEN && !focused && STEPS.has(p.app) && !['chain', 'leave', 'loop'].includes(p.app)
            ? { fix: true, label: 'Fold this chain into one card', icon: 'fold', onSelect: () => fold(p.id) }
            : null,
        ]),
        group('View', 'eye', [
          focused || !(folded || isBrief(p))
            ? null
            : { label: 'Open this card', icon: 'unfold', onSelect: () => collapse([p.id], false) },
          keepsItem(p),
          drawnItem(p),
          wideItem(p, focused),
          fitItem([p.id]),
          focused || isBrief(p) || !hasBrief(p)
            ? null
            : { label: 'Show only its essentials', icon: 'brief', onSelect: () => collapse([p.id], 'brief') },
          focused || folded
            ? null
            : { label: 'Collapse to its bar', icon: 'fold', onSelect: () => collapse([p.id], true) },
          before.length
            ? {
                label: open ? 'Collapse the cards before it' : 'Open the cards before it',
                icon: open ? 'fold' : 'unfold',
                onSelect: () =>
                  collapse(
                    before.map((x) => x.id),
                    open,
                  ),
              }
            : null,
          a
            ? { label: 'Open in its own tab', icon: 'open', onSelect: () => window.open(a.url, '_blank', 'noopener') }
            : null,
          takesItem(p) && things.here?.of(p.id)?.url
            ? {
                label: 'Open its item in Invento',
                icon: 'open',
                onSelect: () => window.open(things.here.of(p.id).url, '_blank', 'noopener'),
              }
            : null,
        ]),
        lookGroup(p),
        group('More', 'more', [
          howtoItem(p),
          storyItem(p),
          desk.cardLinkItem(p),
          failed ? null : wrong,
          devOn() ? { label: 'Developer tools', icon: 'pulse', onSelect: () => showTools(p.id) } : null,
          ...(focused ? [] : keepLines(p, [p.id])),
          sensitiveItem(p),
          desk.tool && toolOf(board().layout, p.id)
            ? { fix: true, label: 'Let agents use it…', icon: 'pointer', onSelect: () => desk.tool.open(p.id) }
            : null,
          p.app === 'invento' && S.items && !OPEN
            ? {
                fix: true,
                label: 'Put items on this board…',
                icon: 'box',
                onSelect: () =>
                  create(
                    kinds().find((k) => k.key === 'items'),
                    null,
                  ),
              }
            : null,
          focused ? null : chooseItems(p),
          'sep',
          ...feedbackItems(p).filter((x) => x !== 'sep'),
          'sep',
          p.app !== 'made' ? null : savedItem(p),
          ...(p.app === 'made' ? owning.items(p) : []),
          p.app !== 'made' || OPEN
            ? null
            : {
                fix: true,
                label: 'Delete this artifact…',
                icon: 'trash',
                items: () => [
                  {
                    label: 'Delete it, with every version',
                    icon: 'trash',
                    danger: true,
                    onSelect: async () => {
                      const r = await made.remove(p.made);
                      if (r.ok) {
                        S.made = S.made.filter((m) => m.id !== p.made);
                        removePane(p.id);
                      } else flash(r.error || 'It couldn’t be deleted just now.');
                    },
                  },
                ],
              },
        ]),
        'sep',
        ...freezeItems([p.id]),
        closeItem(p),
      ],
      shutBy(p.id),
    );
  }
  const closeItem = (p) => ({
    fix: true,
    label:
      p.app === 'note'
        ? 'Take off the board (the note is kept)'
        : p.app === 'made' && !OPEN
          ? 'Take off the board (the artifact is kept)'
          : ['file', 'sample'].includes(p.app) && p.piece
            ? 'Take off the board (the file is kept, in a note)'
            : `Close ${labelFor(p.app)}`,
    icon: 'close',
    onSelect: () => removePane(p.id),
  });
  return { menuIcon, menuSize, KEY, paneMenu };
}
