// Freezing cards and stacks on the desk, and waking them. The rules are in frozen-rules.js.
//
// The desk hands over what it needs, by the names it has there. What's made later there is read as desk.name.
import { alongWith } from '../boards/order.js';
import { idleIn, throughOf, whyNotBy } from '../boards/layers.js';
import { hangOn } from './frozen-rules.js';
import { isFolder, insideOf } from '../boards/folder.js';
import { icon } from '../shared/icons.js';
import { isBoardCard } from '../boards/nest.js';
import { switchesOf } from '../boards/switches.js';
import { short } from '../boards/undo.js';

export function makeFreezing(desk) {
  const {
    boardOf,
    PHONE,
    el,
    iconButton,
    S,
    board,
    touch,
    nameStep,
    closeCards,
    paneEls,
    withChosen,
    missing,
    redraw,
    held,
    moreButton,
    titleOf,
    nameOnFor,
    isFolded,
    collapse,
    showStarts,
    svgEl,
    paneById,
    flows,
    frozen,
    video,
    ai,
    keepLive,
    drawCords,
    flowSoon,
    seen,
    isLayer,
    pastSays,
    pastButton,
    showTurn,
    pressTurn,
    openStacks,
    goIn,
    stopRuns,
    focusPane,
    unfocus,
    sfx,
    runsIn,
  } = desk;
  // ---------- frozen cards: kept as a picture, and nothing in them runs (the rules are in frozen-rules.js) ----------
  /** The cards that these stand for, with all that's in a stack, that are frozen or aren't. One that's a board is left alone: its cards may be on other boards too. */
  const toFreeze = (ids, on) => {
    const l = board().layout;
    return [
      ...new Set(
        ids.flatMap((id) => {
          const p = paneById(id);
          return !p || p.board ? [] : isFolder(p) ? insideOf(l, id).map((x) => x.id) : [id];
        }),
      ),
    ].filter((id) => {
      const p = paneById(id);
      return p && !isFolder(p) && !p.empty && !p.frozen === on;
    });
  };
  /** Freeze and unfreeze, for a card, a stack or all that are chosen. What gets something from them now is named first. */
  function freezeItems(ids) {
    const go = toFreeze(ids, true),
      back = toFreeze(ids, false),
      n = go.length,
      some = (l, w) =>
        l.length === 1 && ids.length === 1 && !isFolder(paneById(ids[0]))
          ? w
          : `${w} ${l.length === 1 ? 'the card' : l.length === n + back.length && ids.length > 1 ? `these ${l.length}` : `the ${l.length} cards`}${ids.length === 1 ? ' in it' : ''}`;
    const after = n ? hangOn(flows(), go).filter((id) => paneById(id)) : [],
      names =
        after
          .slice(0, 3)
          .map((id) => `“${short(nameOnFor(id))}”`)
          .join(', ') + (after.length > 3 ? ` and ${after.length - 3} more` : ''),
      label = some(go, 'Freeze');
    return [
      n
        ? {
            fix: true,
            label,
            icon: 'freeze',
            ...(after.length
              ? {
                  items: () => [
                    { hint: true, label: `${names} will get nothing from ${n === 1 ? 'it' : 'them'}.` },
                    {
                      fix: true,
                      label: n === 1 ? 'Freeze it' : 'Freeze them',
                      icon: 'freeze',
                      onSelect: () => freezeCards(go),
                    },
                  ],
                }
              : { onSelect: () => freezeCards(go) }),
          }
        : null,
      back.length
        ? { fix: true, label: some(back, 'Unfreeze'), icon: 'freeze', onSelect: () => unfreezeCards(back) }
        : null,
    ];
  }
  const freezing = new Set(); // those whose picture is being taken
  /** Take a picture of each of these cards, and leave that in its place. */
  async function freezeCards(ids) {
    ids = ids.filter((id) => !freezing.has(id));
    if (!ids.length || held(ids[0])) return;
    if (S.focused && ids.includes(S.focused.id)) unfocus();
    const where = board().id;
    for (const id of ids) freezing.add(id);
    try {
      const part = await frozen.come(),
        stills = new Map(
          await Promise.all(ids.map(async (id) => [id, await part.take(paneById(id), paneEls.get(id))])),
        );
      if (board().id !== where) return;
      const all = ids.map(paneById).filter((p) => p && !p.frozen),
        at = Date.now();
      if (!all.length || held(all[0].id)) return;
      const going =
        S.ai &&
        ai.here &&
        desk.runs.size &&
        (() => {
          const l = board().layout,
            on = alongWith(
              desk.order.chains,
              runsIn(
                l,
                all.map((p) => p.id),
              ),
            );
          return [...desk.runs].some((id) => on.has(id));
        })();
      if (going) stopRuns(all.map((p) => p.id));
      if (desk.tools && all.some((p) => p.id === desk.tools.id)) desk.tools.close();
      for (const p of all) p.frozen = at;
      nameStep({ says: `froze ${all.length === 1 ? `“${short(titleOf(all[0]))}”` : `${all.length} cards`}` });
      touch();
      await redrawn(all, () => {
        for (const p of all) part.keep(p.id, at, stills.get(p.id));
      });
    } catch (e) {
      missing(e);
    } finally {
      for (const id of ids) freezing.delete(id);
    }
  }
  /** Let these run again, as they would on a board that was just opened. */
  function unfreezeCards(ids) {
    const all = toFreeze(ids, false).map(paneById);
    if (!all.length || held(all[0].id)) return;
    for (const p of all) delete p.frozen;
    nameStep({ says: `unfroze ${all.length === 1 ? `“${short(titleOf(all[0]))}”` : `${all.length} cards`}` });
    touch();
    redrawn(all);
  }
  /** These run no more, or run again. first: what comes before they're drawn. */
  function redrawn(all, first = null) {
    sfx(all[0].frozen ? 'fold' : 'unfold');
    first?.();
    keepLive();
    for (const p of all) redraw(p);
    drawCords();
    video.refresh();
    flowSoon();
    showStarts();
    if (S.ai) ai.refresh();
  }
  /** Only when it's another: each card's bar is measured again after a change in it (bar-room.js). */
  const press = (button, on) => {
    if (button.getAttribute('aria-pressed') !== String(on)) button.setAttribute('aria-pressed', String(on));
  };
  /** Show which cards are passed by: on the bar, and as the ways through them, from the inlet to the outlet that gives the same on. */
  function showPast() {
    const l = board().layout,
      idle = idleIn(l),
      inside = new Set(l.panes.filter((p) => p.off && isFolder(p)).flatMap((p) => insideOf(l, p.id).map((x) => x.id)));
    for (const [id, node] of paneEls) {
      const p = paneById(id);
      if (!p) continue;
      const button = node.querySelector(':scope > .pane-bar [data-act="past"]');
      if (button) {
        const says = pastSays(p);
        button.hidden = !p.off && !isLayer(l, id);
        press(button, !!p.off);
        if (button.title !== says) {
          button.title = says;
          button.setAttribute('aria-label', says);
        }
      }
      const keeps = node.querySelector(':scope > .pane-bar [data-act="keeps"]');
      if (keeps) {
        keeps.hidden = !p.keeps;
        press(keeps, !!p.keeps);
      }
      node.classList.toggle('past', !!p.off);
      node.classList.toggle('past-in', inside.has(id));
      let ways = node.querySelector(':scope > .past-ways');
      const port = (side, x) =>
          node.querySelector(
            `:scope > .port.${side}${isFolder(p) ? `[data-card="${x.id}"]` : ''}${`:is([data-port="${x.name}"], [data-also~="${x.name}"])`}`,
          ),
        { offsetWidth: w, offsetHeight: h } = p.off ? node : {};
      const d =
        !p.off || PHONE.matches || !h || whyNotBy(l, id)
          ? ''
          : throughOf(l, id)
              .filter((t) => l.cables.some((c) => c.to === t.from.id && c.in === t.from.name && !idle.has(c)))
              .flatMap((t) => {
                const a = port('in', t.from),
                  b = port('out', t.to);
                return a && b
                  ? [`M${a.offsetLeft} 0C${a.offsetLeft} ${h / 2} ${b.offsetLeft} ${h / 2} ${b.offsetLeft} ${h}`]
                  : [];
              })
              .join('');
      if (!d) {
        ways?.remove();
        continue;
      }
      if (!ways) node.append((ways = svgEl('svg', { class: 'past-ways', 'aria-hidden': 'true' })));
      if (ways.dataset.d !== `${w} ${h} ${d}`) {
        ways.dataset.d = `${w} ${h} ${d}`;
        ways.setAttribute('viewBox', `0 0 ${w} ${h}`);
        ways.replaceChildren(svgEl('path', { d }));
      }
    }
  }
  /** Cards that say on their bar whether they're on while that's all they show, with a press to start or stop: a camera that's on is never out of sight. */
  const FILMS = new Set(['camera', 'screen']);
  const turnButton = (p) =>
    el('button', {
      class: 'icon turn',
      type: 'button',
      'data-act': 'turn',
      hidden: true,
      onclick: (e) => pressTurn(p.id, e.currentTarget),
    });
  /** What the button on this card's bar starts and stops: what's in a stack, or the card itself. */
  const switchesFor = (p) => (!p ? [] : isFolder(p) ? switchesOf(board().layout, p.id) : [p]);
  function folderTools(p) {
    const open = !!seen().panes.find((x) => x.id === p.id)?.open;
    return [
      iconButton('stop', 'Stop what’s running in this stack', () => stopRuns(withChosen(p.id)), {
        'data-act': 'halt',
        class: 'icon halt',
        hidden: true,
      }),
      desk.talkButton(p),
      pastButton(p),
      open ? null : turnButton(p),
      isBoardCard(p)
        ? iconButton('enter', 'Go to the cards in it', () => goIn(p.id), {
            'data-act': 'folder',
            disabled: !boardOf(p) || null,
          })
        : iconButton(
            open ? 'stack' : 'stackopen',
            open ? 'Stack them again' : 'Open the stack',
            () => openStacks(withChosen(p.id), !open),
            { 'data-act': 'folder' },
          ),
      open
        ? null
        : iconButton(
            isFolded(p) ? 'unfold' : 'fold',
            isFolded(p) ? 'Open this card' : 'Collapse',
            () => collapse(withChosen(p.id), !isFolded(paneById(p.id))),
            { 'data-act': 'fold' },
          ),
      open
        ? null
        : iconButton('expand', 'Fill the window', () => (S.focused?.id === p.id ? unfocus() : focusPane(p.id)), {
            'data-act': 'focus',
          }),
      moreButton(p),
      isBoardCard(p)
        ? iconButton('close', `Take ${titleOf(p)} off the board (it’s kept)`, () => closeCards(withChosen(p.id)), {
            'data-act': 'close',
          })
        : null,
    ].filter(Boolean);
  }
  /** Draw a folder's bar for the way it is now, open or folded. */
  function showOpen(p) {
    const node = paneEls.get(p.id);
    if (!node) return;
    const open = !!seen().panes.find((x) => x.id === p.id)?.open;
    node.querySelector('.tools').replaceChildren(...folderTools(p));
    desk.showTalks();
    node.querySelector('.pane-bar > svg')?.replaceWith(icon(open ? 'stackopen' : 'stack'));
    delete node.dataset.faces;
    showTurn(p);
  }
  return { freezeItems, unfreezeCards, showPast, FILMS, turnButton, switchesFor, folderTools, showOpen };
}
