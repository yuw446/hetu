// What a card is made of, beside it: a custom card's code in the editor, a repo part's code, and developer mode's tools for one card.
//
// The desk hands over what it needs, by the names it has there. What's made later there, or changes, is read and set as desk.name.
import { portsOf } from '../cords/patch.js';
import { GRID, roomOf } from '../boards/space.js';
import { FROZEN } from '../cards/frozen-rules.js';
import { coverOf, roomsOf } from '../boards/folder.js';
import { icon } from '../shared/icons.js';
import { OPEN, api } from '../shared/api.js';
import { fleeting } from '../boards/fleeting.js';
import { get } from '../shared/parts.js';
import { friends } from '../friends/friends.js';
import { modes } from '../settings/modes.js';
import { comparing } from '../cards/compare-item.js';
import { makeSavedItem } from './saved-item.js';

export function makeWorkshop(desk) {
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
    appOf,
    flush,
    lookForChanges,
    ui,
    calm,
    endUndo,
    flash,
    paneEls,
    helpers,
    openMenu,
    openPart,
    missing,
    held,
    locked,
    unlockFor,
    titleOf,
    paneById,
    titleFor,
    wrongItem,
    made,
    video,
    clearSelected,
    endTrace,
    glide,
    drag,
    fadeIn,
    fillWithFocused,
    unfocus,
    closeDeckView,
  } = desk;
  friends.begin({
    el,
    fill,
    iconButton,
    S,
    ui,
    board,
    paneEls,
    paneById,
    flash,
    flush,
    openPart,
    missing,
    get made() {
      return made;
    },
    saving: () => desk.saveTimer,
    clear: () => desk.clearCorner(),
    visit: (id) => desk.switchBoard(id),
  });
  // ---------- a custom card's code, in the editor beside it (editor.js), which is a card too (codecard.js) ----------
  async function openRepoCode(id, part, from, load) {
    if (desk.repoCode?.id === id) return desk.repoCode.panel?.close();
    desk.repoCode?.panel?.close();
    if ((await made.shut()) === false) return; // it asks about what isn't saved
    const mine = (desk.repoCode = { id, panel: null });
    try {
      const [{ openCode }] = await Promise.all([get('repos/repo-code.js'), readyToEdit()]);
      if (desk.repoCode !== mine) return;
      mine.panel = openCode(helpers, {
        part,
        from,
        load,
        put: (root) => showEditing(id, root),
        closed: () => {
          if (desk.repoCode === mine) {
            desk.repoCode = null;
            showEditing(null);
          }
        },
      });
    } catch {
      if (desk.repoCode === mine) desk.repoCode = null;
      flash('The code couldn’t be opened just now. Try again.');
    }
  }
  async function lookInside(id, top) {
    desk.repoCode?.panel?.close();
    if ((await made.shut()) === false) return;
    closeInside();
    const mine = (desk.within = { id, board: board().id, view: null });
    try {
      const { openInside } = await get('repos/inside.js');
      if (desk.within !== mine) return;
      mine.view = openInside(
        helpers,
        { ...top, accent: accentOf(paneById(id)) },
        {
          phone: () => PHONE.matches,
          closed: () => {
            if (desk.within === mine) desk.within = null;
            document.body.classList.remove('looking-in');
            top.back?.focus({ preventScroll: true });
            top.closed?.();
          },
        },
      );
      document.body.classList.add('looking-in');
      ui.stage.after(mine.view.root);
      mine.view.root.focus({ preventScroll: true });
    } catch (e) {
      if (desk.within === mine) desk.within = null;
      missing(e);
    }
  }
  function closeInside() {
    const w = desk.within;
    desk.within = null;
    w?.view?.close();
  }
  /** Whose code may be changed here: the cards on someone's own desk, also when they aren't Hetu's owner (made.js on the server has what they get less of). */
  const canEdit = (p) => p.app === 'made' && !OPEN;
  async function editCode(id, n = 0) {
    if (held(id)) return;
    if (paneById(id)?.frozen) return flash(FROZEN);
    desk.repoCode?.panel?.close();
    const no = await made.edit(id, n).catch(() => 'The editor couldn’t be opened just now. Try again.');
    if (no) flash(no);
  }
  const CODE = 'code-card'; // what fills the window, when it's the editor
  async function readyToEdit() {
    const { makeCodeCard } = await get('custom/codecard.js');
    desk.codeCard ||= makeCodeCard(helpers, {
      ...besideCards(),
      fill: () => {
        clearSelected();
        endTrace();
        S.focused = { id: CODE, board: board().id, cam: { ...board().layout.camera } };
        ui.stage.classList.add('focusing');
        fillWithFocused();
      },
      unfill: unfocus,
    });
  }
  /** What a panel beside a card needs of the board (codecard.js). */
  const besideCards = () => ({
    phone: () => PHONE.matches,
    stage: ui.stage,
    world: ui.world,
    drag,
    calm,
    fadeIn,
    top: () => ++desk.zTop,
    accent: (id) => accentOf(paneById(id)),
    camera: () => board().layout.camera,
    look: (cam) => {
      glide(new Map(), () => cam);
    },
    cardNode: (id) => {
      const p = paneById(id);
      return p && paneEls.get(coverOf(board().layout, p)?.id || id);
    },
    cardBox: (id) => {
      const p = paneById(id);
      return p && roomOf(coverOf(board().layout, p) || p);
    },
    others: () => [...roomsOf(board().layout), desk.codeCard?.box()].filter(Boolean),
    leaf: (id) => {
      const p = desk.leaf?.id === id && !S.focused && desk.leaf.root.isConnected && paneById(id),
        at = p && roomOf(coverOf(board().layout, p) || p),
        n = desk.leaf?.root;
      return at ? { x: at.x + n.offsetLeft, y: at.y + n.offsetTop, w: n.offsetWidth, h: n.offsetHeight } : null;
    },
  });
  // ---------- developer mode's tools for one card (devtools.js), in a panel beside it ----------
  /** Anyone signed in has it, for themselves. Not the board without a sign-in, nor a copy on a computer. canDev is something else: what's only an owner's. */
  const mayDev = () => !OPEN && !S.home;
  const devOn = () => mayDev() && modes.on('dev', S.settings.dev);
  /** Delete what a custom card saved, all of it or only what it had before (made.js). Answers null when that's not for now: the desk says why. */
  const maySaved = async (id) => {
    const p = paneById(id);
    return !!p && !held(id) && (!locked(p) || !!(await unlockFor(p)));
  };
  const emptySaved = async (id) => ((await maySaved(id)) ? made.clear(id) : null);
  const savedItem = makeSavedItem({ S, made, flash, maySaved, emptySaved });
  /** A custom card's older saves, to look at and go back to (card-versions.js). */
  async function openCardVersions(id, restore) {
    const p = paneById(id),
      b = here();
    if (!p) return;
    const { older } = await made.come();
    if (here().id !== b.id || !paneById(id)) return;
    const rows = b.layout.cables.some((c) =>
      [
        [c.from, c.to],
        [c.to, c.from],
      ].some(([x, y]) => x === id && paneById(y)?.app === 'records'),
    );
    openPart('custom/card-versions.js', (m) =>
      m.openCardVersions({
        el,
        fill,
        icon,
        iconButton,
        restore,
        card: { ...named(p), id, board: b.name, rows, room: !!made.inspect(id)?.room?.used },
        call: (path, method) => older.call(id, path, method),
        readers: { ask: (body) => older.readers(id, body), openMenu },
        look: () => older.look(id),
        use: (s, code) => useSave(id, s, code),
        forget: async (s) => {
          if (!(await maySaved(id))) return { error: 'This card can’t be changed just now.' };
          const r = await older.call(id, `/${s.n}`, 'DELETE');
          return r.ok ? r : { error: r.error || 'That didn’t work. Try again in a moment.' };
        },
      }),
    );
  }
  /** How the windows about a card name it. */
  const named = (p) => ({
    name: titleOf(p),
    badge: () => el('span', { class: 'badge', style: { color: accentOf(p) } }, icon(iconOf(p))),
  });
  /** A card made yours beside Hetu's own (basics/comparing.js). */
  async function openCompare(id, restore) {
    const p = paneById(id);
    if (!p?.made) return;
    await flush().catch(() => {}); // what's compared is the board and the code as they are now
    const { older } = await made.come(),
      own = id.split('.').at(-1);
    openPart('basics/comparing.js', (m) =>
      m.openCompare({
        ...{ el, fill, icon, iconButton, restore },
        card: { ...named(p), id: own, art: p.made, guarded: desk.sensitive()?.is(own) ?? true },
        look: () => older.look(id),
        may: () => maySaved(id),
        ...{ chat: m.talkWith(desk, p), leave: (x) => made.here.answerTo(x, 'DELETE') },
        done: (r) => {
          if (!r.kept) lookForChanges({ back: true });
          flash(r.kept ? 'Yours stays as it is.' : 'Joined. The card as it was is in its card version history.');
        },
      }),
    );
  }
  /** The tests that stay with a custom card (card-tests.js). */
  async function openCardTests(id, restore) {
    const p = paneById(id);
    if (!p?.made) return;
    await flush().catch(() => {}); // a test begins with what the card saved
    const m = await made.come();
    openPart('custom/card-tests.js', (part) =>
      part.openCardTests({
        el,
        fill,
        icon,
        iconButton,
        restore,
        card: { id, ...named(p) },
        unsealed: m.sealed() ? '' : m.unsealed,
        given: () => m.given(id),
        call: (body) => m.tests(p.made, body),
        changed: () => lookForChanges({ back: true }),
      }),
    );
  }
  /** What changed on a custom card, version by version (agents/card-story.js). */
  async function openCardStory(id, restore) {
    const p = paneById(id);
    if (!p?.made) return;
    const { older } = await made.come();
    openPart('agents/card-story.js', (m) =>
      m.openCardStory({
        el,
        fill,
        icon,
        iconButton,
        restore,
        card: named(p),
        load: () => older.story(id),
        saves: () => older.call(id, ''),
        save: (n) => older.call(id, `/${n}`),
        look: () => older.look(id),
        code: canEdit(p) ? (n) => editCode(id, n) : null,
        compare: S.offline ? null : () => openCompare(id, restore),
      }),
    );
  }
  /** A Website card without a name of its own goes by the card whose picture it shows. */
  const shown = (p) =>
    (p.app === 'site' &&
      !p.name &&
      paneById(board().layout.cables.find((c) => c.to === p.id && c.in === 'video')?.from)) ||
    p;
  /** What a card and those before it would put on a public website, and the press that does it (site.js). whole: the board it's on, with the cards to
   *  tick; at first those that lead to this one, or all without a card. */
  async function openSite(id, restore, whole = false, over = null) {
    clearTimeout(desk.saveTimer);
    await flush().catch(() => {});
    await made.keepTexts().catch(() => {});
    const p = paneById(id);
    if (!whole && !p) return;
    openPart('settings/site.js', async (m) => {
      const { pictureOf } = await get('settings/site-look.js');
      return m.openSite({
        el,
        fill,
        iconButton,
        restore,
        over,
        other: id ? (dialog) => openSite(id, restore, !whole, dialog) : null,
        story: (name) => openSiteStory({ name }),
        picture: async () => pictureOf(await (await video.come()).stillOf(id)),
        ...(whole ? { board: here().id, behind: id || '', name: here().name } : { card: id, name: titleOf(shown(p)) }),
      });
    });
  }
  /** The pages that were online at a website's address (site-story.js). of: { card } on the board, or { name } of the website. */
  const openSiteStory = (of, restore) =>
    openPart('settings/site-story.js', (m) =>
      m.openSiteStory({ el, fill, icon, iconButton, openMenu, restore, ...of }),
    );
  /** Go back to what a card saved before, and offer to undo it. Answers what went wrong, or ''. */
  async function useSave(id, s, code, undone = false) {
    if (!(await maySaved(id))) return 'This card can’t be changed just now.';
    clearTimeout(desk.saveTimer);
    await flush().catch(() => {}); // new code changes the board too
    const r = await (await made.come()).goBack(id, s.n, code);
    if (r.error) return r.error;
    if (code) lookForChanges({ back: true });
    const text = undone
      ? 'Undone. The card has what it had before.'
      : `Went back to ${new Date(s.at).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}`;
    if (undone || PHONE.matches || !r.undo)
      flash(undone || !r.undo ? text : `${text}. What it had before is in its content version history.`);
    else {
      endUndo();
      fill(
        ui.undo,
        el('span', { role: 'status' }, text),
        iconButton('undo', 'Undo', async () => {
          ui.undo.hidden = true;
          const no = await useSave(id, r.undo, r.undo.code, true);
          if (no) flash(no);
        }),
      );
      ui.undo.hidden = false;
      fleeting(ui.undo, 10_000, () => {
        if (!desk.undoIds.length) ui.undo.hidden = true;
      });
    }
    return '';
  }
  async function showTools(id) {
    if (desk.tools?.id === id) return desk.tools.close();
    try {
      const [{ makeCodeCard }, { openTools }] = await Promise.all([
          get('custom/codecard.js'),
          get('custom/devtools.js'),
        ]),
        p = paneById(id);
      if (!p) return;
      desk.tools?.close();
      if (S.focused) unfocus();
      if (S.deckOpen) closeDeckView();
      desk.devCard ||= makeCodeCard(helpers, besideCards(), {
        key: 'hetu-desk:dev-card',
        size: [20 * GRID, 15 * GRID],
        least: { w: 16 * GRID, h: 12 * GRID },
        low: 12 * GRID,
        marks: 'probed',
        act: 'dev',
      });
      const now = () => paneById(id),
        kind = p.app === 'made' ? 'made' : appOf(p) || p.app === 'browser' ? 'app' : 'own';
      const mine = (desk.tools = openTools(
        helpers,
        {
          id,
          kind,
          probe: desk.probe,
          name: () => titleFor(id),
          there: () => !!now(),
          inspect: () => made.inspect(id),
          gauge: (hear) => made.gauge(id, hear),
          held: () => made.held(id),
          settings: () => Object.fromEntries(Object.entries(now() || {}).filter(([, v]) => v !== undefined)),
          cords: () =>
            board()
              .layout.cables.filter((c) => c.from === id || c.to === id)
              .map((c) => {
                const into = c.to === id,
                  port = portsOf(now())[into ? 'in' : 'out'].find((x) => x.name === (into ? c.in : c.out));
                return {
                  way: into ? 'in' : 'out',
                  name: into ? c.in : c.out,
                  type: port?.type || '',
                  with: titleFor(into ? c.from : c.to),
                };
              }),
          again: kind === 'made' ? () => made.reload(id) : null,
          clear: () => emptySaved(id),
          kept: () =>
            api(`/desk/api/boards/${encodeURIComponent(here().id)}/storage?card=${encodeURIComponent(id)}`)
              .then((r) => (r.ok ? r.json() : null))
              .catch(() => null),
          wrong: wrongItem(p, () => mine.root.querySelector('button'))?.onSelect || null,
        },
        {
          page: desk.toolsPage,
          turned: (page) => {
            desk.toolsPage = page;
          },
          closed: () => {
            desk.devCard.close();
            document.body.classList.remove('probing');
            if (desk.tools === mine) desk.tools = null;
          },
        },
      ));
      document.body.classList.add('probing');
      desk.devCard.open(id, mine.root);
      if (PHONE.matches) paneEls.get(id)?.scrollIntoView({ block: 'start' });
    } catch (e) {
      missing(e);
    }
  }
  /** The board is drawn anew: the panel goes back beside its card, or away with it. */
  function toolsHome() {
    if (desk.tools && !paneById(desk.tools.id)) desk.tools.close();
    else desk.devCard?.home();
  }
  /** Put the editor on the board beside its card, or hear that it's closed. */
  function showEditing(id, root) {
    if (!id) desk.codeCard?.close();
    if (id && PHONE.matches) desk.tools?.close(); // both would take the same part of the screen
    document.body.classList.toggle('editing', !!id);
    if (!id) return;
    if (S.focused) unfocus();
    if (S.deckOpen) closeDeckView();
    desk.codeCard.open(id, root);
    if (PHONE.matches) paneEls.get(id)?.scrollIntoView({ block: 'start' });
  }

  comparing.begin({
    ...{ el, fill, icon, iconButton, S, openPart, paneById, named, board: here },
    saved: (id) => made.inspect(id)?.state ?? null,
  });
  return {
    openRepoCode,
    lookInside,
    closeInside,
    canEdit,
    editCode,
    CODE,
    readyToEdit,
    mayDev,
    devOn,
    openCardVersions,
    openCardTests,
    openCardStory,
    openCompare,
    openSite,
    openSiteStory,
    savedItem,
    showTools,
    toolsHome,
    showEditing,
  };
}
