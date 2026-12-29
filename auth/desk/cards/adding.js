// The + panel: every kind of card there is to add, and adding one.
//
// The desk hands over what it needs, by the names it has there. What's made later there is read as desk.name.
import { METERS } from '../cords/patch.js';
import { filterOf } from '../video/filters.js';
import { quickOn } from '../boards/ring.js';
import { icon } from '../shared/icons.js';
import { OPEN, WITH } from '../shared/api.js';
import { addTogether, few, keptRows } from './adding-few.js';
import { SHOWS, SYSTEM } from './system-rules.js';
import { typeIcon, colourCss } from './dress.js';
import { ADDED, forAll } from './source-rules.js';
import { NOT_AT_HOME, NOT_IN_WORK } from './not-here.js';
import { AWAY } from '../boards/nest.js';
import { get } from '../shared/parts.js';
import { startIn } from '../shared/typing.js';

export function makeAdding(desk) {
  const {
    VIDEO_W,
    VIDEO_H,
    BROWSER_W,
    BROWSER_H,
    NUMBER_W,
    AI_W,
    AI_H,
    STARTER_W,
    STARTER_H,
    AIS_W,
    AIS_H,
    OWNERS,
    accentFor,
    typeOf,
    iconOf,
    accentOf,
    badge,
    labelFor,
    PHONE,
    fill,
    el,
    iconButton,
    S,
    board,
    here,
    touch,
    ui,
    toggleMenu,
    openClosed,
    placeType,
    pasteArtifact,
    settings,
    create,
    openFinder,
    placeSaved,
    newNote,
    pinNote,
    addPane,
    addSet,
    missing,
    showTitle,
    ontoBoard,
    cardSize,
    held,
    titleOf,
    paneById,
    devOn,
  } = desk;
  // ---------- the + panel: make a piece, or open a source ----------
  // Everything on a board is a piece Fran makes (a note now; images and small web apps later) or a source (an app
  // with its own data, like Invento).
  /**
   * Every card they can make, for the + panel, the quick menu and Settings: { key, group, name, about, icon, accent, make(at) }.
   * key is what Settings saves. make(at) puts one on the board, at a spot or in a free place, and answers with it, or with a list
   * when it's several, the first being the one it's named after. pane: for one card with inlets and outlets, enough of it to tell which (portsOf).
   */
  /** A new Key card: for this key, or the one key there is, or it asks which. */
  async function newKey(at, its = null) {
    const p = addPane('key', its ? { key: its.id, service: its.service } : {}, { at, w: VIDEO_W, h: VIDEO_H }),
      k = !its && (await desk.key.sole());
    if (k && paneById(p.id) && !p.key) {
      p.key = k.id;
      p.service = k.service;
      touch();
      showTitle(p.id, titleOf(p));
      desk.key.show();
    }
  }
  function kinds() {
    const kind = (key, group, app, about, make, more = {}) => ({
      key,
      group,
      app,
      name: labelFor(app),
      about,
      icon: typeIcon(app),
      accent: accentFor(app),
      make,
      ...more,
    });
    /** One that's only for whoever this Hetu belongs to, on their own desk. */
    const ofOwner = (app, about, size, has = S[app]) =>
      has && !OPEN && !S.home
        ? kind(app, 'make', app, about, (at) => addPane(app, {}, { at, ...size }), { pane: { app } })
        : null;
    const plain = (group, app, about = '') =>
      kind(
        app,
        group,
        app,
        about,
        (at) => addPane(app, app === 'filter' ? { filter: filterOf(null) } : {}, { at, ...cardSize(app) }),
        { pane: { app } },
      );
    return [
      S.notes
        ? kind('note', 'make', 'note', OPEN ? 'Markdown' : 'Markdown, every version kept', newNote, {
            pane: { app: 'note', piece: 'new' },
          })
        : null,
      S.notes && !OPEN && !S.home
        ? kind('file', 'make', 'file', 'A PDF, 3D model, table and more', (at) =>
            addPane('file', {}, { at, w: desk.FILE_W, h: desk.FILE_H }),
          )
        : null,
      OPEN
        ? null
        : kind(
            'records',
            'make',
            'records',
            S.home?.mine ? 'Rows, kept on this computer' : 'Rows, kept on Hetu',
            (at) => addPane('records', {}, { at, w: 480, h: 384 }),
            { pane: { app: 'records' } },
          ),
      ...(!S.ai
        ? []
        : [
            ['ai', 'Works on what you plug in', AI_W, AI_H],
            ['paint', 'Made from your words, by an AI', AI_W, AI_H],
            ['ask', 'Waits for your yes', AI_W, 288],
            ['route', 'Goes on by Yes or by No', AI_W, 288, { ways: [''] }, 'if', 'If'],
            ['route', 'Goes one of several ways', AI_W, 384, { ways: ['', '', ''] }, 'switch', 'Switch'],
            ['loop', 'Repeats some cards, round after round', 480, 336, { rounds: 10 }],
            ['chain', 'A whole chain in one card', AI_W, 288],
            ['arrival', 'Something new in an app', STARTER_W, 336],
            ['spot', 'An object in live video', VIDEO_W, 384, { look: 'person' }],
            ['listen', 'Speech, from a Mic', STARTER_W, 312],
            ['timer', 'Starts one on a schedule', STARTER_W, STARTER_H, { every: 60 }],
            ['hook', 'Something outside Hetu', STARTER_W, 336],
            ['send', 'Text to an address outside Hetu', AI_W, 288],
            ['api', 'Asks a web service', AI_W, AI_H],
            ['job', 'Claude Code works toward a goal', AI_W, AI_H],
            ...(S.home ? [] : ADDED),
            ['usage', 'Goes off at a limit you set', VIDEO_W, VIDEO_H, { what: 'cost', limit: METERS.cost.limit }],
            ['button', 'Starts one when you press it', NUMBER_W, STARTER_H],
            ['enter', 'Where a chain card’s text comes in', NUMBER_W, 264],
            ['leave', 'What a chain card gives out', NUMBER_W, 192],
          ]
            .filter(([app, , , , x]) =>
              OPEN ? ['ai', 'button'].includes(app) : S.owner || !Object.hasOwn(OWNERS, app) || forAll(x),
            )
            .filter(([app]) => !S.home?.mine || !NOT_AT_HOME.has(app))
            .map(([app, about, w, h, extra = {}, key = app, name = labelFor(app)]) =>
              kind(key, 'chains', app, about, (at) => addPane(app, structuredClone(extra), { at, w, h }), {
                name,
                pane: { app, ...extra },
              }),
            )),
      ...(OPEN || S.home
        ? []
        : (S.packages || []).flatMap((k) =>
            k.types
              .filter((t) => t.made && typeOf(t.made).from === k && S.made.some((m) => m.id === t.made))
              .map((t) => {
                const m = S.made.find((x) => x.id === t.made);
                return kind(`type:${t.made}`, `package:${k.hash}`, 'made', k.name, (at) => placeType(t, m, at), {
                  name: m.name,
                  icon: iconOf({ app: 'made', made: m.id }),
                  accent: accentOf({ app: 'made', made: m.id }),
                  pane: { app: 'made', made: m.id, ports: m.ports },
                });
              }),
          )),
      ...(S.keys && S.makes
        ? S.made
            .filter((m) => !typeOf(m.id))
            .map((m) => {
              const p = { app: 'made', made: m.id };
              return kind(
                `made:${m.id}`,
                'made',
                'made',
                m.about,
                (at) =>
                  addPane(
                    'made',
                    { made: m.id, title: m.name, ports: m.ports, fits: 0, ...(m.api ? { api: true } : {}) },
                    { at, w: m.size?.[0] ?? VIDEO_W, h: m.size?.[1] ?? VIDEO_H },
                  ),
                { name: m.name, icon: iconOf(p), accent: accentOf(p), pane: { ...p, ports: m.ports } },
              );
            })
        : []),
      ...(S.library || []).map((k) => ({
        key: `saved:${k.id}`,
        group: 'library',
        name: k.name,
        about: k.app === 'folder' ? `${k.count} card${k.count === 1 ? '' : 's'}` : labelFor(k.app),
        icon: k.icon || typeIcon(k.app),
        accent: k.colour ? colourCss(k.colour) : accentFor(k.app),
        make: (at) => placeSaved(k, at),
        saved: k,
        pane: k.app === 'folder' ? null : { app: k.app, ports: k.ports, piece: 'saved' },
      })),
      S.shots && !OPEN && !S.home
        ? kind('shot', 'chains', 'shot', 'A clip from your words and pictures, by an AI', (at) =>
            addPane('shot', {}, { at, w: 624, h: 432 }),
          )
        : null,
      S.styles && !OPEN && !S.home
        ? kind('style', 'chains', 'style', 'One look for all your pictures', (at) =>
            addPane('style', {}, { at, w: 672, h: 504 }),
          )
        : null,
      S.ai && !OPEN
        ? kind('places', 'chains', 'places', 'Says what goes where in a picture', (at) =>
            addPane('places', {}, { at, w: 624, h: 432 }),
          )
        : null,
      S.keys && !OPEN && !S.home ? kind('key', 'chains', 'key', 'Lets what you plug it into use a key', newKey) : null,
      plain('inputs', 'camera', 'Your camera, live'),
      navigator.mediaDevices?.getDisplayMedia ? plain('inputs', 'screen', 'A window or your screen, live') : null,
      plain('inputs', 'media', 'A picture or a video of yours'),
      plain('inputs', 'mic', 'How loud it is, and its sound'),
      plain('inputs', 'mouse', 'Where the pointer is'),
      plain('inputs', 'slider', 'A number you set by hand'),
      plain('inputs', 'wave', 'Goes up and down by itself'),
      plain('inputs', 'range', 'Inverts a number, or fits it between two others'),
      plain('inputs', 'midi', 'A keyboard, pads or knobs'),
      OPEN
        ? null
        : kind('pd', 'pd', 'pd', 'Plays a Pure Data patch', (at) => addPane('pd', {}, { at, w: 480, h: VIDEO_H })),
      kind('synth', 'synth', 'osc', 'Ten cards, wired up to play', (at) => addSet('STARTER', 'a synth', at), {
        name: 'Synth',
        icon: 'music',
      }),
      kind(
        'sampler',
        'synth',
        'sample',
        'Pads, drums and a Mic to record your own',
        (at) => addSet('SAMPLER', 'a sampler', at),
        { name: 'Sampler', icon: 'pads' },
      ),
      plain('synth', 'piano', 'Play notes by hand'),
      plain('synth', 'osc', 'Makes a wave: a tone, or a slow one that moves things'),
      plain('synth', 'env', 'How each note starts and fades'),
      plain('synth', 'tone', 'Carves a sound'),
      plain('synth', 'scope', 'Draws a number or a sound as it moves'),
      plain('synth', 'spectrum', 'Shows which pitches are in a sound, low to high'),
      plain('synth', 'volume', 'Plays it out loud'),
      plain('synth', 'pads', 'Sixteen pads to play by hand'),
      plain('synth', 'sample', 'Records a sound, or takes a file, and plays it'),
      plain('video', 'filter', 'Changes the video you plug in'),
      plain('video', 'capture', 'Photos and recordings, as files'),
      plain('video', 'lights', 'A pretend room lit to match your art'),
      OPEN ? null : plain('video', 'homelight', 'Plays a light on a real strip at home'),
      ...(OPEN
        ? []
        : S.apps.map((a) => kind(`app:${a.name}`, 'sources', a.name, a.host, (at) => addPane(a.name, {}, { at })))),
      S.items && !OPEN && !S.home
        ? kind('items', 'sources', 'items', 'As a card each, or one list', desk.placeItems, {
            name: 'Items from Invento',
          })
        : null,
      S.inventory && !OPEN && !S.home
        ? kind(
            'inventory',
            'sources',
            'inventory',
            'Boxes and items of your own, as four joined cards',
            (at) => addSet('INVENTORY', 'an inventory', at, 'cards/inventory-rules.js'),
            { pane: null },
          )
        : null,
      S.tasks && !OPEN && !S.home
        ? kind('tasks', 'sources', 'tasks', 'Your to-do lists, to add and tick off', (at) =>
            addPane('tasks', {}, { at, w: 744, h: 528 }),
          )
        : null,
      S.thoughts && !OPEN && !S.home
        ? kind('thoughts', 'sources', 'thoughts', 'What you know, as a tree, to read and plant in', (at) =>
            addPane('thoughts', {}, { at, w: desk.GARDEN_W, h: desk.GARDEN_H }),
          )
        : null,
      !OPEN && !S.home
        ? kind('browser', 'sources', 'browser', 'A web page, right on the board', (at) =>
            addPane('browser', {}, { at, w: BROWSER_W, h: BROWSER_H }),
          )
        : null,
      S.site && !OPEN && !S.home ? plain('sources', 'site', 'A page of yours that anyone can open') : null,
      S.settings.canDev && !OPEN
        ? kind('repo', 'repo', 'repo', 'A board of a GitHub repo’s parts', (at) =>
            addPane('repo', {}, { at, w: 408, h: 312 }),
          )
        : null,
      ...(!devOn()
        ? []
        : [
            plain('desk', 'happen', 'Goes off when you do something on the desk'),
            plain('desk', 'act', 'Moves the view, or switches light and dark'),
          ]),
      ...(S.owner && !OPEN && !S.home
        ? Object.entries(SHOWS)
            .filter(([shows]) => shows !== 'trust' || here().id === SYSTEM)
            .map(([shows, x]) =>
              kind(
                `system:${shows}`,
                'ais',
                'system',
                x.about,
                (at) => addPane('system', { shows }, { at, w: x.w, h: x.h }),
                { name: x.name, icon: x.icon },
              ),
            )
        : []),
      S.owner && !OPEN && !S.home
        ? kind('invites', 'ais', 'invites', 'Who invited whom, back to you', (at) =>
            addPane('invites', {}, { at, w: 624, h: 456 }),
          )
        : null,
      S.flyers && !OPEN && !S.home
        ? kind(
            'flyer',
            'make',
            'flyer',
            'A small web page for your guests',
            (at) => addPane('flyer', {}, { at, w: 624, h: 552 }),
            { pane: { app: 'flyer' } },
          )
        : null,
      ofOwner('gmail', 'An email for each guest, as drafts in your Gmail', { w: 624, h: 528 }),
      ofOwner('apppage', 'A page from Notion, as it is there now', { w: 480, h: 552 }, S.linked),
      ofOwner('routine', 'A button that starts a routine, with its steps', { w: 360, h: 264 }, S.routines),
      S.ais
        ? kind('ais', 'ais', 'ais', 'What the AIs you connected do in Hetu', (at) =>
            addPane('ais', {}, { at, w: AIS_W, h: AIS_H }),
          )
        : null,
      S.settings.canDev
        ? kind('feedback', 'feedback', 'feedback', 'What people say about Hetu', (at) =>
            addPane('feedback', {}, { at }),
          )
        : null,
    ].filter(
      (k) =>
        k && few(S, k) && !(board().inside && AWAY.has(k.app)) && !(S.profile === 'work' && NOT_IN_WORK.has(k.app)),
    );
  }
  /** at: the spot on the board where what's chosen goes (from the quick menu), or null for a free place. */
  function togglePanel(open = ui.panel.hidden, at = null) {
    if (open && held()) return;
    ui.panel.hidden = !open;
    ui.add.setAttribute('aria-expanded', String(open));
    if (!open) return;
    ontoBoard();
    toggleMenu(false);
    const findBox = el('div', { class: 'find-slot' }),
      all = kinds();
    const row = (
      k,
      onclick = () => {
        togglePanel(false);
        create(k, at);
      },
      attrs = {},
    ) =>
      el(
        'li',
        {},
        el(
          'button',
          {
            type: 'button',
            title: k.saved ? k.name : null,
            'aria-description': k.about || null,
            style: { '--accent': k.accent },
            onclick,
            ...attrs,
          },
          badge(k.icon),
          el('span', { class: 'name' }, k.name),
          k.about ? el('span', { class: 'host', 'aria-hidden': 'true' }, k.about) : null,
        ),
      );
    /** The cards of some groups in one list, so two groups leave no gap between them. first: a row before them. */
    const list = (groups, first = null) => {
      const some = groups.split(' ').flatMap((g) => all.filter((k) => k.group === g));
      return some.length || first
        ? el(
            'ul',
            {},
            first,
            some.map((k) => row(k)),
          )
        : null;
    };
    const find = row(
      { name: 'Find a note', about: 'Put one you made on this board', icon: 'note', accent: accentFor('note') },
      async (e) => {
        const li = e.currentTarget.closest('li'),
          m = await get('notes/notes.js').catch(missing);
        if (!m) return;
        li.hidden = true;
        fill(
          findBox,
          m.findNotes(desk.helpers, (id) => {
            togglePanel(false);
            pinNote(id, at);
          }),
        );
        startIn(findBox.querySelector('input'), ui.panel);
      },
    );
    const paste = row(
      { name: 'Paste an artifact', about: 'From Claude or ChatGPT', icon: typeIcon('made'), accent: accentFor('made') },
      () => {
        togglePanel(false);
        pasteArtifact(at);
      },
      { 'aria-haspopup': 'dialog' },
    );
    // What's in the library, each with a menu to rename it or take it out.
    const saved = keptRows({ all, row, iconButton, menu: desk.savedMenu });
    // By mouse and by key, what a card does stands at the foot, where nothing moves for it. With a finger it's under the name (library.css).
    const usual = PHONE.matches
        ? null
        : el(
            'p',
            { class: 'hint' },
            `${quickOn(S.settings) ? 'Double-click an empty spot on the board, or press A,' : 'Press A on the board'} for a quick menu of cards. Press Enter to find one by name.`,
            OPEN || S.home
              ? null
              : [
                  ' ',
                  el(
                    'button',
                    {
                      type: 'button',
                      class: 'hint-link',
                      disabled: S.offline || null,
                      onclick: () => {
                        togglePanel(false);
                        settings({ cards: true });
                      },
                    },
                    'Choose its cards',
                  ),
                ],
          ),
      says = el('p', { class: 'hint panel-says', 'aria-hidden': 'true' }),
      tell = (e) => {
        if (e?.pointerType === 'touch') return;
        const about = e?.target.closest?.('li button')?.querySelector('.host')?.textContent || '';
        says.textContent = about;
        ui.panel.querySelector('.panel-foot').classList.toggle('says', !!about);
      };
    if (WITH) return addTogether(ui.panel, { el, fill, all, row });
    ui.panel.onpointerover = ui.panel.onfocusin = tell;
    ui.panel.onpointerleave = () => tell();
    fill(
      ui.panel,
      el(
        'button',
        {
          type: 'button',
          class: 'panel-search',
          'aria-haspopup': 'dialog',
          onclick: () => {
            togglePanel(false);
            openFinder(at, ui.add);
          },
        },
        icon('search'),
        el('span', {}, 'Find a card'),
        PHONE.matches ? null : el('kbd', {}, 'Enter'),
      ),
      saved.length ? [el('h2', {}, 'Your library'), el('ul', {}, saved)] : null,
      OPEN || S.home
        ? null
        : el(
            'ul',
            {},
            row(
              {
                name: 'Closed cards',
                about: 'Bring back one you closed on this board',
                icon: 'archive',
                accent: 'var(--dim)',
              },
              () => {
                togglePanel(false);
                openClosed(ui.add);
              },
              { 'aria-haspopup': 'dialog', disabled: S.offline || null },
            ),
          ),
      S.notes || !OPEN
        ? [el('h2', {}, 'Make'), list('make'), S.notes ? el('ul', {}, find, el('li', {}, findBox)) : null]
        : null,
      list('chains') ? [el('h2', {}, 'Chains'), list('chains')] : null,
      ...(S.packages || []).map((k) =>
        list(`package:${k.hash}`) ? [el('h2', {}, k.name), list(`package:${k.hash}`)] : null,
      ),
      S.keys && S.makes ? [el('h2', {}, 'Your artifacts'), list('made', paste)] : null,
      el('h2', {}, 'Live inputs'),
      list('inputs'),
      el('h2', {}, 'Make sound'),
      list('synth pd'),
      el('h2', {}, 'Change and save video'),
      list('video'),
      OPEN || S.home
        ? null
        : [
            el('h2', {}, 'Sources'),
            list('sources') || el('p', {}, 'No apps yet. Whoever invited you can add you to one.'),
          ],
      list('desk') ? el('h2', {}, 'Hetu itself') : null,
      list('desk ais feedback repo'),
      S.notes || OPEN || S.home
        ? null
        : el(
            'p',
            { class: 'hint' },
            'If an app asks you to sign in, open it in its own tab with the arrow on its pane, sign in there, then reload the pane.',
          ),
      el('div', { class: 'panel-foot' }, usual, says),
    );
    ui.panel.querySelector('button')?.focus();
  }

  return { newKey, kinds, togglePanel };
}
