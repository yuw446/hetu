// What AIs may do with a card (locked and private ones, which ask for a check before they change), and a card's how-to beside it. The rules are in sensitive.js.
//
// The desk hands over what it needs, by the names it has there. What's made later there, or changes, is read and set as desk.name.
import { OPEN, api } from '../shared/api.js';
import { isItemCard } from './items-rules.js';
import { isFolder } from '../boards/folder.js';
import { icon, setIcon, kindMark } from '../shared/icons.js';
import { colourHex } from './dress.js';
import { labelFor } from './kinds.js';
import { isBoardCard, ownId, wayOf } from '../boards/nest.js';

export function makeGuarding(desk) {
  const {
    BUILTIN,
    madeOf,
    boardColour,
    DARK,
    fill,
    el,
    iconButton,
    S,
    board,
    appOf,
    cacheSave,
    settled,
    ui,
    flash,
    paneEls,
    openPart,
    fixed,
    paneById,
  } = desk;
  // ---------- sensitive cards (sensitive.js) ----------
  /** Which board a card on the page belongs to: the open one, or the one behind the card it's in. */
  const homeOf = (id) => desk.stage?.parts.get(wayOf(id))?.board || board().id;
  const isSensitive = (p) => !!p && !!desk.sensitive?.is(ownId(p.id)),
    locked = (p) => isSensitive(p) && !desk.sensitive.isOpen(homeOf(p.id));
  const unlockFor = (p) => desk.sensitive.unlock(homeOf(p.id));
  /** The lock on a card's bar: closed, a press opens the sensitive cards of its board. Open, it closes them. */
  const lockButton = (p) =>
    S.passkeys
      ? iconButton(
          signOf(p),
          lockSays(p),
          () => {
            const now = paneById(p.id);
            if (!isSensitive(now)) flash(`${LIVE}. Turn it off in the card’s menu, under “What AIs may do”.`);
            else if (locked(now)) unlockFor(now);
            else desk.sensitive.lock(homeOf(p.id));
          },
          { 'data-act': 'lock', hidden: !isSensitive(p) && !isLive(p) },
        )
      : null;
  const SAYS = {
    locked: 'Locked: AIs can read it, not change it. Unlock to change it',
    private: 'Private: AIs can’t read or change it. Unlock to change it',
  };
  const LIVE = 'Live: AIs ask you before each use, and before each change to what feeds it',
    isLive = (p) => !!p && !!desk.sensitive?.isLive(ownId(p.id)),
    signOf = (p) => (!isSensitive(p) && isLive(p) ? 'bell' : locked(p) || !isSensitive(p) ? 'lock' : 'unlock');
  const kindOf = (p) => desk.sensitive?.kind(ownId(p.id)) || '';
  const lockSays = (p) =>
    !isSensitive(p) && isLive(p)
      ? LIVE
      : `${isLive(p) ? 'Live too: AIs ask you before each use. ' : ''}${locked(p) ? SAYS[kindOf(p)] : 'Unlocked for now. Lock it again'}${kindOf(p) === 'private' && desk.sensitive.behind() ? '. AIs may still find it by searching: Hetu goes on taking it out' : ''}`;
  function showLocks() {
    for (const [id, node] of paneEls) {
      const p = paneById(id),
        b = node.querySelector('.pane-bar [data-act="lock"]');
      if (!p || !b) continue;
      b.hidden = !isSensitive(p) && !isLive(p);
      node.classList.toggle('sensitive', isSensitive(p));
      node.classList.toggle('is-live', isLive(p));
      setIcon(b, signOf(p), lockSays(p));
    }
  }
  /** What AIs may do with this card, or with all that are selected with it: a submenu with the kinds, the one it is ticked. */
  function sensitiveItem(p, ids = [p.id]) {
    const can = (x) => x && x.app !== 'away' && x.app !== 'chain' && !x.empty && !appOf(x) && !isBoardCard(x); // a chain's cards, and a board's, are marked on their own board
    if (!S.passkeys || S.offline || !can(p)) return null;
    const all = ids.length > 1 ? ids.map(paneById).filter(can) : [p],
      kinds = new Set(all.map(kindOf)),
      now = kinds.size === 1 ? [...kinds][0] : null,
      byOther = now === '' && all.some((x) => desk.sensitive.isClosed(ownId(x.id)));
    const choice = (kind, label, icon) => {
      const on = now === kind && !(byOther && !kind);
      return { label, icon: on ? 'check' : icon, checked: on, onSelect: () => (on ? null : markAs(all, kind)) };
    };
    // What sends out of Hetu is Live whatever is chosen, so there's nothing to choose.
    const liveChoice = (all) => {
      if (all.every((x) => ['send', 'api'].includes(x.app)))
        return { label: 'AIs always ask before they use this card, since it sends out of Hetu.', hint: true };
      const on = all.every(isLive);
      return {
        label: 'Ask me before each use (Live)',
        icon: on ? 'check' : 'bell',
        checked: on,
        onSelect: async () => {
          if (!(await settled())) return flash('This board isn’t saved yet. Try again in a moment.');
          await desk.sensitive.markLive(
            all.map((x) => ownId(x.id)),
            !on,
          );
        },
      };
    };
    return {
      label: 'What AIs may do',
      icon: now ? 'lock' : 'unlock',
      items: () => [
        byOther ? { label: 'A private card reaches this one, so AIs can’t read what it holds.', hint: true } : null,
        choice('', byOther ? 'Let AIs read it' : 'Read and change it', 'unlock'),
        choice('locked', 'Only read it (Locked)', 'lock'),
        choice('private', 'Neither (Private)', 'eyeoff'),
        'sep',
        liveChoice(all),
        board().layout.panes.some(isItemCard)
          ? { label: 'Items from Invento that feed a Live card aren’t held: AIs can change those there.', hint: true }
          : null,
      ],
    };
  }
  async function markAs(all, kind) {
    if (!(await settled())) return flash('This board isn’t saved yet. Try again in a moment.');
    const ids = all.map((x) => ownId(x.id));
    if (kind === 'private') {
      const reach = await desk.sensitive.reach(ids);
      if (!reach) return;
      if (reach.closes.length || reach.sites.length || reach.computers.length) {
        const part = await openPart('cards/private-ask.js', (m) => m);
        if (!(await part?.askPrivate({ el, iconButton }, { reach, many: ids.length, here: board().name }))) return;
      }
    }
    await desk.sensitive.mark(ids, kind);
  }
  /** On a locked card, typing and sliding ask first, before anything on it is different. What isn't caught here is stopped when it's saved. */
  function guardLocked() {
    const stop = (e) => {
      const from = e.target.closest?.('[data-piece-of]'),
        node = from || e.target.closest?.('.pane.sensitive'),
        p = node && paneById(from ? from.dataset.pieceOf : node.dataset.id);
      if (!p || !locked(p) || e.target.closest('[data-use], [type="search"], .pane-bar, .talk')) return; // its chat changes nothing on it
      if (
        e.type === 'pointerdown'
          ? !e.target.closest('input[type="range"], select')
          : e.type === 'keydown' &&
            !(e.target.matches('input[type="range"], select') && /^(Arrow|Page|Home|End| $|Enter)/.test(e.key))
      )
        return;
      e.preventDefault();
      e.stopPropagation();
      const field = e.target.closest('input, textarea, select, [contenteditable]');
      const at = getSelection(),
        caret =
          field?.isContentEditable && at.rangeCount && field.contains(at.anchorNode)
            ? at.getRangeAt(0).cloneRange()
            : null;
      // The dialog gives the field its focus back without its caret, and then typing goes nowhere: so leave it first.
      unlockFor(p).then((ok) => {
        if (!ok || !field?.isConnected) return;
        field.blur();
        field.focus({ preventScroll: true });
        if (caret && field.contains(caret.startContainer)) {
          at.removeAllRanges();
          at.addRange(caret);
        }
      });
    };
    for (const type of ['beforeinput', 'pointerdown', 'keydown'])
      ui.stage.parentNode.addEventListener(type, stop, true);
  }

  /** Whether a card says how it's used: Hetu's own kinds do (howto.js), and a custom card whose artifact has the words. */
  const hasHowto = (p) => !p.empty && (p.app === 'made' ? !!madeOf(p)?.howto : BUILTIN.has(p.app) || isFolder(p));
  /** The book on a card's bar. A custom card's is there all along, out of sight until it has a how-to. */
  const howtoButton = (p) =>
    BUILTIN.has(p.app) && !p.empty
      ? iconButton('book', 'How to use it', (e) => openHowtoOf(p.id, { from: e.currentTarget }), {
          'data-act': 'howto',
          'aria-expanded': 'false',
          hidden: !hasHowto(p),
        })
      : null;
  function showHowto(id) {
    const p = paneById(id),
      b = paneEls.get(id)?.querySelector('[data-act="howto"]');
    if (p && b) b.hidden = !hasHowto(p);
  }
  /** Open it beside the card, or close it where it's open. write: begin a custom card's first one. */
  function openHowtoOf(id, { from = null, write = false } = {}) {
    if (desk.leaf?.kind === 'howto' && desk.leaf.id === id && !write && desk.leaf.root.offsetParent)
      return desk.leaf.close(); // folded away with its card, it opens anew
    const p = paneById(id);
    if (!paneEls.has(id)) return;
    const said = (r) => {
      if (r.ok) {
        const m = madeOf(p);
        if (m) m.howto = r.stamp;
        for (const x of board().layout.panes) if (x.made === p.made) showHowto(x.id);
        cacheSave();
      }
      return r.ok ? r : { error: r.error || 'That didn’t work. Try again.' };
    };
    return desk.openLeaf(id, 'howto', from, (closed) =>
      openPart('cards/howto.js', (m) =>
        m.makeHowto(
          { el, fill, icon, iconButton, kindMark },
          {
            p,
            title: desk.titleOf(p),
            theme: boardColour() ? colourHex(boardColour(), DARK.matches) : '',
            write,
            closed,
            ...(p.app === 'made'
              ? {
                  load: async () => said(await desk.made.howto(p.made)),
                  ...(fixed(id) || OPEN
                    ? {}
                    : { save: async (text, was) => said(await desk.made.howto(p.made, { text, was })) }),
                }
              : {}),
          },
        ),
      ),
    );
  }

  /** What changed on Hetu's own kinds of card, and what's coming (hetu-story.js). */
  const storyItem = (p) =>
    p.app !== 'made' && hasHowto(p) && !OPEN && !S.home
      ? {
          fix: true,
          label: 'Card version history…',
          icon: 'history',
          disabled: S.offline,
          onSelect: () => openStoryOf(p),
        }
      : null;
  function openStoryOf(p) {
    const ask = async (more) => {
      try {
        return await (await api(`/desk/api/hetu-story/${p.app}${more}`)).json();
      } catch {
        return { error: 'Hetu can’t be reached just now.' };
      }
    };
    return openPart('cards/hetu-story.js', (m) =>
      m.openHetuStory({
        el,
        fill,
        icon,
        iconButton,
        restore: paneEls.get(p.id),
        card: { name: labelFor(p.app), badge: () => desk.badgeOf(p) },
        load: () => ask(''),
        coming: S.owner ? () => ask('/coming') : null,
      }),
    );
  }

  return {
    storyItem,
    homeOf,
    isSensitive,
    locked,
    unlockFor,
    lockButton,
    showLocks,
    sensitiveItem,
    guardLocked,
    hasHowto,
    howtoButton,
    showHowto,
    openHowtoOf,
  };
}
