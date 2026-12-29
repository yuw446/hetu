// What's inside a card's frame: an app's page or a part of the desk, and the buttons in its bar.
//
// The desk hands over what it needs, by the names it has there. What's made later there, or changes, is read and set as desk.name.
import { friends } from '../friends/friends.js';
import { EVENTS } from '../cords/patch.js';
import { isFolder } from '../boards/folder.js';
import { cantHere, needsHetu } from '../boards/home-words.js';
import { filterOf } from '../video/filters.js';
import { icon } from '../shared/icons.js';
import { OPEN, WITH } from '../shared/api.js';
import { get } from '../shared/parts.js';
import { came } from '../friends/came.js';
import { typeIcon } from './dress.js';
import { onHold } from './hold.js';
import { seeks } from './source-rules.js';
import { penButton } from '../notes/note-pen.js';
import { isItemCard } from './items-rules.js';
import { safe, waitsHere } from '../settings/safe.js';

export function makeFrames(desk) {
  const {
    OWNERS,
    AI,
    STAGING,
    takesItem,
    iconOf,
    labelFor,
    el,
    iconButton,
    S,
    board,
    here,
    appNamed,
    appOf,
    touch,
    showNew,
    openMade,
    chooseItem,
    guideNeeds,
    sendFeedback,
    sortsFeedback,
    sortFeedback,
    apiKeys,
    wrote,
    freshCards,
    flash,
    SYNTH_SIZE,
    addPane,
    closeCards,
    paneEls,
    withChosen,
    helpers,
    parts,
    openPart,
    flowSoon,
    askNews,
    focusPane,
    unfocus,
    noteHold,
    held,
    refused,
    lockButton,
    howtoButton,
    paneById,
    pastButton,
    keepsButton,
    drawnButton,
    cardSteps,
  } = desk;
  /** Cards of somebody else's board that are only to look at (friends/shown.js). */
  const shown = parts.part(async () => (await get('friends/shown.js')).makeShown(helpers, { changed: flowSoon }));
  function frameFor(p, title) {
    const app = p.app,
      later = (part, draw) => parts.card(part, p, iconOf(p), draw),
      view = (part, now) => part.view(now || p),
      gone = (words) => el('div', { class: 'gone' }, el('p', {}, words));
    if (p.frozen) return later(desk.frozen, view);
    if (S.home && (needsHetu(S.home, app) || Object.hasOwn(EVENTS, app) || STAGING.test(app)))
      return gone(cantHere(S.home, app, labelFor(app)));
    if (p.empty) return later(desk.empty, (m, now) => emptyPlace(m, now || p));
    if (WITH && came.has(p.id)) return later(shown, view);
    if (app === 'notes')
      return S.notes
        ? later(desk.notes, (n) =>
            n.notesView(helpers, { words: S.words ? desk.words : null, pin: (id) => addPane('note', { piece: id }) }),
          )
        : gone('Notes aren’t set up for you here. You can close this pane.');
    if (app === 'note')
      return !S.notes
        ? gone('Notes aren’t set up for you here. You can close this pane.')
        : p.piece
          ? later(desk.notes, (n) =>
              n.notesView(helpers, {
                words: S.words ? desk.words : null,
                onlyId: p.piece,
                held: friends.hold(p.piece, noteHold(p.id)),
                startEditing: freshCards.delete(p.piece),
                onTitle: (t) => desk.setPaneTitle(p.id, t),
                onBody: (text) => {
                  desk.noteText.set(p.piece, text);
                  flowSoon();
                },
                onWrote: (was, now, typing) =>
                  wrote(p.id, 'note', was, now, 'wrote in', { typing, about: { note: p.piece } }),
              }),
            )
          : gone('This card lost track of its note. You can close it and pin the note again from Notes.');
    if (AI.has(app) && OPEN && !['ai', 'button'].includes(app))
      return gone('This card needs signing in. You can close it.');
    if (OWNERS[app] && !OPEN && !S.owner && !seeks(p))
      return el(
        'div',
        { class: 'gone' },
        el('p', {}, `${OWNERS[app]} only work for whoever this Hetu belongs to. You can close this card.`),
      );
    if (app === 'away')
      return el(
        'div',
        { class: 'gone' },
        el(
          'p',
          {},
          `${labelFor(p.was)} cards don’t run inside a board’s card yet. Open this board by itself to use it.`,
        ),
      );
    if (AI.has(app))
      return S.ai
        ? later(
            app === 'spot' ? desk.spot : app === 'listen' ? desk.listen : app === 'usage' ? desk.usage : desk.ai,
            view,
          )
        : gone('Semantic cards aren’t set up here. You can close this pane.');
    if (app === 'made') return later(desk.made, view);
    if (app === 'key')
      return S.keys && !OPEN
        ? later(desk.key, view)
        : gone('Key cards aren’t set up for you here. You can close this pane.');
    if (app === 'style')
      return S.styles && !OPEN
        ? later(desk.style, view)
        : gone('Style cards aren’t set up for you here. You can close this pane.');
    if (app === 'places') return later(desk.acting.places, view);
    if (app === 'shot')
      return S.shots && !OPEN
        ? later(desk.shot, view)
        : gone('Video cards aren’t set up for you here. You can close this pane.');
    if (app === 'file')
      return S.notes && !OPEN
        ? later(desk.filed, view)
        : gone('Files aren’t set up for you here. You can close this pane.');
    if (app === 'records')
      return OPEN ? gone('Records need signing in. You can close this pane.') : later(desk.records, view);
    if (isItemCard(p))
      return S.items && !OPEN
        ? later(desk.items, view)
        : gone('Items from Invento aren’t set up for you here. You can close this pane.');
    if (app === 'inventory')
      return S.inventory && !OPEN
        ? later(desk.inventory, view)
        : gone('An inventory needs signing in. You can close this pane.');
    if (app === 'tasks')
      return S.tasks && !OPEN
        ? later(desk.tasks, view)
        : gone('The to-do app isn’t set up for you here. You can close this pane.');
    if (app === 'thoughts' || app === 'thought')
      return S.thoughts && !OPEN
        ? later(desk.garden, view)
        : gone('The garden isn’t set up for you here. You can close this pane.');
    if (app === 'system')
      return S.owner && !OPEN
        ? later(desk.system, view)
        : gone('This card is for whoever this Hetu belongs to. You can close it.');
    if (app === 'entry')
      return S.words && !OPEN
        ? later(desk.words, view)
        : gone('This card is for whoever this Hetu belongs to. You can close it.');
    if (app === 'invites')
      return S.owner && !OPEN
        ? later(desk.invites, view)
        : gone('This card is for whoever this Hetu belongs to. You can close it.');
    if (app === 'flyer')
      return S.flyers && !OPEN
        ? later(desk.flyer, view)
        : gone('Invite pages are for whoever this Hetu belongs to. You can close this card.');
    if (app === 'gmail' || app === 'apppage')
      return S[app === 'gmail' ? 'gmail' : 'linked'] && !OPEN
        ? later(app === 'gmail' ? desk.gmail : desk.appPage, view)
        : gone('This card is only for whoever this Hetu belongs to. You can close it.');
    if (app === 'routine')
      return S.routines && !OPEN
        ? later(desk.routineCard(), view)
        : gone('Routines are for whoever this Hetu belongs to.');
    if (app === 'feedback')
      return S.settings.canDev
        ? later(desk.feedback, (m) =>
            m.feedbackView(helpers, {
              send: () => sendFeedback(paneEls.get(p.id)?.querySelector('.card-bar button')),
              sorting: S.ai ? { on: sortsFeedback, setUp: sortFeedback } : null,
            }),
          )
        : gone('This card is for whoever this Hetu belongs to. You can close it.');
    if (app === 'repo')
      return S.settings.canDev
        ? later(desk.repo, (m, now) =>
            m.repoView(helpers, now || p, {
              save: (name) => {
                const mine = paneById(p.id);
                if (mine && mine.repo !== name) {
                  mine.repo = name;
                  touch();
                }
              },
              board: () => board().id,
              open: openMade,
              update: async (id) => {
                await openMade(id);
                if (here().id === id) askNews();
              },
              addToken: () => apiKeys('github', { asked: { card: p.id } }),
            }),
          )
        : gone('This card is for whoever this Hetu belongs to. You can close it.');
    if (app === 'part')
      return later(desk.repo, (m, now) =>
        m.partView(helpers, icon, now || p, {
          openCode: (...a) => desk.openRepoCode(p.id, ...a),
          lookInside: (top) => desk.lookInside(p.id, top),
        }),
      );
    if (app === 'ais')
      return S.ais
        ? later(desk.ais, view)
        : el(
            'div',
            { class: 'gone' },
            el(
              'p',
              {},
              OPEN
                ? 'This card needs signing in. You can close it.'
                : 'You can’t connect an AI to Hetu itself, so this card has nothing to show. You can close it.',
            ),
          );
    if (app === 'guide') return later(desk.guide, (m) => m.guideView(helpers, guideNeeds()));
    if (app === 'step' || app === 'told')
      return S.owner && !OPEN && !S.home
        ? later(desk.agentSteps, view)
        : gone('This card only works in Hetu, for whoever it belongs to.');
    if (app === 'terms') return later(desk.terms, (m) => m.termsView(helpers, S.terms));
    if (app === 'folder') return el('ul', { class: 'folder-list' });
    if (app === 'camera')
      return later(desk.video, (v, now) =>
        v.cameraView(now || p, {
          save: (framing) => {
            const mine = paneById(p.id);
            if (!mine || refused(mine, { framing })) return;
            if (framing) mine.framing = framing;
            else delete mine.framing;
            touch();
          },
        }),
      );
    if (app === 'screen' || app === 'media') return later(desk.video, (v, now) => v.sourceView(now || p));
    if (app === 'midi') return later(desk.midi, view);
    if (app === 'browser') return OPEN ? gone('This card needs signing in. You can close it.') : later(desk.page, view);
    if (app === 'pd') return OPEN ? gone('Pd patches need signing in. You can close this pane.') : later(desk.pd, view);
    if (SYNTH_SIZE[app]) return later(desk.synth, view);
    if (app === 'mouse' || ['mic', 'slider', 'wave', 'range'].includes(app)) return later(desk.numbers, view);
    if (app === 'happen' || app === 'act')
      return OPEN ? gone('This card needs signing in. You can close it.') : later(desk.acting.happen, view);
    if (app === 'lights') return later(desk.lights, view);
    if (app === 'site')
      return S.site && !OPEN
        ? later(desk.acting.website, view)
        : gone('This card only works in Hetu, for whoever it belongs to.');
    if (app === 'homelight')
      return OPEN ? gone('Real lights need signing in. You can close this card.') : later(desk.acting.homeLight, view);
    if (app === 'capture') return later(desk.video, (v, now) => v.captureView(now || p));
    if (app === 'filter')
      return later(desk.video, (v, now) =>
        v.filterView(now || p, {
          save: (filter) => {
            const b = board(),
              mine = b.layout.panes.find((x) => x.id === p.id);
            if (!mine || refused(mine, { filter })) return;
            const renamed = filterOf(mine).kind !== filter.kind;
            mine.filter = filter;
            touch(b);
            if (renamed) desk.showTitle(p.id, desk.titleOf(mine));
          },
        }),
      );
    const a = appNamed(app);
    if (!a)
      return el(
        'div',
        { class: 'gone' },
        el(
          'p',
          {},
          STAGING.test(app) && S.settings.canDev
            ? `Turn on developer mode in Settings, under Developer, to open ${labelFor(app)}.`
            : `You no longer have ${labelFor(app)}. You can close this pane.`,
        ),
      );
    if (!safe.may(`app ${a.name}`))
      return waitsHere(helpers, {
        says: 'Not open. Safe mode is on.',
        button: `Open ${labelFor(app)}`,
        rows: [['Opens', `${a.host || new URL(a.url, location.href).host}, with its own code, signed in as you`]],
        onclick: () => {
          safe.agree(`app ${a.name}`, { name: labelFor(app) });
          for (const x of [...board().layout.panes]) if (x.app === app && paneEls.has(x.id)) redraw(x);
        },
      });
    const wait = el('div', { class: 'pane-wait over', 'aria-hidden': 'true' }, icon(iconOf(p)));
    // Until the app shows. Its load event waits for the last of its pictures, so not for longer than a few seconds.
    const show = () => {
      wait.classList.add('done');
      setTimeout(() => wait.remove(), 200);
    };
    setTimeout(show, 4000);
    return [
      el('iframe', {
        onload: show,
        src: a.url,
        title,
        loading: 'lazy',
        allow: 'camera; clipboard-write',
        referrerpolicy: 'same-origin',
        sandbox:
          'allow-scripts allow-same-origin allow-forms allow-popups allow-popups-to-escape-sandbox allow-downloads allow-modals',
      }),
      wait,
    ];
  }
  /** A place for an app or a note that nobody has chosen yet (empty.js). One with cords needs an app that gives something out. */
  function emptyPlace({ emptyView }, p) {
    const put = (change) => {
      const mine = paneById(p.id);
      if (!mine || held(p.id)) return;
      delete mine.empty;
      delete mine.hint;
      Object.assign(mine, change);
      touch();
      redraw(mine);
      desk.drawCords();
      flowSoon();
      if (S.ai) desk.ai.refresh();
    };
    const corded = board().layout.cables.some((c) => c.from === p.id || c.to === p.id),
      can = [...S.apps.map((a) => a.name), ...(S.notes ? ['notes'] : [])].filter(
        (a) => !corded || Object.hasOwn(EVENTS, a),
      );
    return emptyView(helpers, {
      hint: p.hint,
      name: labelFor(p.app),
      choices: p.app === 'feedback' ? [] : can.map((a) => ({ name: a, label: labelFor(a), icon: typeIcon(a) })),
      choose: (app) => put({ app }),
      note:
        p.app === 'note' && S.notes
          ? {
              write: async () => {
                const r = await openPart('notes/notes.js', (m) => m.makeNote());
                if (!r) return;
                if (!r.id) return flash(r.error);
                freshCards.add(r.id);
                put({ piece: r.id });
              },
              pick: (id) => put({ piece: id }),
            }
          : null,
    });
  }
  /** Draw a card again from the start, after what it shows became something else. */
  function redraw(p) {
    const back = desk.holdLeaf();
    paneEls.get(p.id)?.remove();
    paneEls.delete(p.id);
    showNew(p);
    desk.settleAll();
    desk.codeCard?.mark();
    desk.devCard?.mark();
    desk.seatLeaf();
    back();
  }
  /** Load the apps in these cards again. */
  function reloadApps(ids) {
    for (const q of ids.map(paneById)) {
      const f = q && appOf(q) && paneEls.get(q.id)?.querySelector('iframe');
      if (f?.src) f.src = appOf(q).url;
    }
  }
  /** One step smaller, or open again. Held, it goes all the way to its bar. */
  const foldButton = (p) =>
    onHold(
      iconButton(
        'fold',
        'Collapse',
        () => {
          const now = paneById(p.id);
          desk.collapse(withChosen(p.id), desk.isFolded(now) ? false : desk.foldsTo(now));
        },
        { 'data-act': 'fold' },
      ),
      () =>
        desk.foldsTo(paneById(p.id)) === 'brief' && !desk.isFolded(paneById(p.id))
          ? { label: 'Collapse to its bar', go: () => desk.collapse(withChosen(p.id), true) }
          : null,
    );
  function paneTools(p) {
    if (isFolder(p)) return desk.folderTools(p);
    if (p.frozen)
      return [
        desk.talkButton(p),
        lockButton(p),
        iconButton('freeze', 'Unfreeze', () => desk.unfreezeCards(withChosen(p.id)), { 'data-act': 'thaw' }),
        iconButton('unfold', 'Open this card', () => desk.collapse(withChosen(p.id), false), { 'data-act': 'open' }),
        foldButton(p),
        desk.moreButton(p),
        iconButton('close', `Close ${labelFor(p.app)}`, () => closeCards(withChosen(p.id)), { 'data-act': 'close' }),
      ];
    const a = appOf(p);
    const reload = () => reloadApps(withChosen(p.id));
    // The desk's own panes have no page to reload or open elsewhere.
    return [
      ...cardSteps.buttons(p),
      takesItem(p) ? null : howtoButton(p), // it's in the menu: these cards are small
      desk.talkButton(p),
      a ? iconButton('reload', `Reload ${labelFor(p.app)}`, reload, { 'data-act': 'reload' }) : null,
      a
        ? el(
            'a',
            {
              class: 'icon',
              href: a.url,
              target: '_blank',
              rel: 'noopener',
              'data-act': 'open-tab',
              'aria-label': `Open ${labelFor(p.app)} in its own tab`,
              title: 'Open in its own tab',
            },
            icon('open'),
          )
        : null,
      takesItem(p)
        ? iconButton('box', 'Choose its item', () => chooseItem(p.id), {
            'data-act': 'item',
            'aria-haspopup': 'dialog',
          })
        : desk.canEdit(p)
          ? iconButton('code', 'Edit its code', () => desk.editCode(p.id), {
              'data-act': 'code',
              'aria-expanded': 'false',
            })
          : null,
      desk.devOn()
        ? iconButton('pulse', 'Developer tools', () => desk.showTools(p.id), {
            'data-act': 'dev',
            'aria-expanded': 'false',
          })
        : null,
      p.app === 'note' ? penButton(iconButton, p.id) : null,
      lockButton(p),
      pastButton(p),
      keepsButton(p),
      drawnButton(p),
      desk.FILMS.has(p.app) ? desk.turnButton(p) : null,
      iconButton('unfold', 'Open this card', () => desk.collapse(withChosen(p.id), false), { 'data-act': 'open' }), // only while it shows its essentials: then it can go either way
      foldButton(p),
      iconButton('expand', 'Fill the window', () => (S.focused?.id === p.id ? unfocus() : focusPane(p.id)), {
        'data-act': 'focus',
      }),
      // On the phone, where a bar has less room: everything else is in the card's menu.
      desk.moreButton(p),
      iconButton('close', `Close ${labelFor(p.app)}`, () => closeCards(withChosen(p.id)), { 'data-act': 'close' }),
    ];
  }
  return { frameFor, redraw, reloadApps, paneTools };
}
