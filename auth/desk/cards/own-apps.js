// The cards of Fran's own apps and of sound: rows, items, tasks, thoughts, words, flyers, mail, Pd and the synth. Each part comes when a card needs it.
//
// The desk hands over what it needs, by the names it has there. What's made later there, or changes, is read and set as desk.name.
import { carried, portsOf } from '../cords/patch.js';
import { GRID } from '../boards/space.js';
import { foldersAround, isFolder, roomsOf } from '../boards/folder.js';
import { ownId } from '../boards/nest.js';
import { readLink } from '../shared/links.js';
import { OPEN } from '../shared/api.js';
import { SYSTEM } from './system-rules.js';
import { soundRole, speakersFrom } from '../sound/synth-rules.js';
import { grows } from '../boards/growing.js';
import { isCopy } from '../boards/home-words.js';
import { get } from '../shared/parts.js';
import { colourCss } from './dress.js';

export function makeOwnApps(desk) {
  const {
    typeOf,
    takesItem,
    iconOf,
    accentOf,
    labelFor,
    S,
    board,
    here,
    touch,
    flush,
    settled,
    settings,
    wrote,
    unwrote,
    pinNote,
    flash,
    inView,
    addPane,
    paneEls,
    helpers,
    parts,
    openPart,
    missing,
    isFixed,
    held,
    refused,
    titleOf,
    nameOn,
    setPaneTitle,
    showTitle,
    paneById,
    running,
    cordInto,
    flows,
    numberInto,
    endsInto,
    soundFrom,
    soundMaker,
    soundInto,
    sounding,
    whoDesk,
    trust,
    made,
    played,
    goesOff,
    setAnywhere,
    boardWith,
    flowSoon,
    flyTo,
    editCode,
    frozen,
  } = desk;
  /** Rows kept on the server (records.js). */
  const records = parts.part(async () =>
    (await get('cards/records.js')).makeRecords(helpers, {
      wrote,
      unwrote,
      pane: paneById,
      changed: () => flowSoon(),
      name: (id, title) => {
        const p = paneById(id);
        if (!p || held(id)) return;
        if (title) p.title = title;
        else delete p.title;
        touch();
        showTitle(id, titleOf(p));
        flowSoon();
      },
    }),
  );
  /** Items from Invento (items.js). */
  const items = parts.part(async () =>
    (await get('cards/items.js')).makeItems(helpers, {
      mentions: S.words ? (beside, id) => words.come().then((w) => w.mentions(beside, id), missing) : null,
      pane: paneById,
      panes: () => board()?.layout.panes || [],
      changed: () => flowSoon(),
      name: (id, title) => setPaneTitle(id, title),
      set: (id, change) => {
        const p = paneById(id);
        if (!p || refused(p, change)) return;
        for (const [k, v] of Object.entries(change))
          if (v === undefined) delete p[k];
          else p[k] = v;
        touch();
      },
      known: (id, item, place) => {
        if (S.thoughts)
          garden.come().then((g) => {
            if (paneById(id)) g.about(id, item, place);
          }, missing);
      },
    }),
  );
  /** The items that cards of types from packages stand for (things.js). */
  const things = parts.part(
    async () =>
      (await get('cards/things.js')).makeThings(helpers, {
        cards: () => (board()?.layout.panes || []).filter(takesItem).map((p) => p.id),
        typeOf: (id) => typeOf(paneById(id)?.made),
        told: (id) => made.itemOf(id),
        into: (id) => [
          ...new Set(
            carried(board().layout)
              .filter((c) => c.from === id)
              .map((c) => titleOf(paneById(c.to))),
          ),
        ],
        settled,
      }),
    ['open'],
  );
  /** Their own boxes and items (inventory.js). */
  const inventory = parts.part(async () =>
    (await get('cards/inventory.js')).makeInventory(helpers, {
      pane: paneById,
      panes: () => board()?.layout.panes || [],
      cables: () => board()?.layout.cables || [],
      goTo: (id) => flyTo([id]),
      hasInvento: () => S.apps.some((a) => a.name === 'invento'),
    }),
  );
  /** The to-do app's tasks (tasks.js). */
  const tasks = parts.part(async () =>
    (await get('cards/tasks.js')).makeTasks(helpers, {
      wrote,
      unwrote,
      email: S.email,
      pane: paneById,
      panes: () => board()?.layout.panes || [],
      set: (id, view) => {
        const p = paneById(id);
        if (!p) return;
        p.shows = view;
        touch();
      },
    }),
  );
  /** The garden's thoughts, as a tree and one by one (garden.js). */
  const GARDEN_W = 816,
    GARDEN_H = 600;
  const garden = parts.part(async () =>
    (await get('cards/garden.js')).makeGarden(helpers, {
      wrote,
      unwrote,
      email: S.email,
      pane: paneById,
      panes: () => board()?.layout.panes || [],
      name: (id, title) => setPaneTitle(id, title),
      set: (id, change) => {
        const p = paneById(id);
        if (!p) return;
        Object.assign(p, change);
        touch();
      },
      pickItem: S.items
        ? async () => {
            const r = await items.come().then((m) => m.choose({ single: true }), missing);
            return r?.items?.[0] || null;
          }
        : null,
      pin: (t, by) => {
        const p = thoughtCard(t.id) || pinThought(t.id, t.title, by);
        if (p && !inView(p)) flyTo([by, p.id]);
      },
      /** Show a thought that a card named: its own card, else in the board's Garden card, else as a new card beside that one. To change it, it has to be a Garden card. */
      goTo: async (id, { from = null, edit = false } = {}) => {
        const own = !edit && thoughtCard(id);
        if (own) return flyTo([own.id]);
        let tree = board().layout.panes.find((p) => p.app === 'thoughts');
        if (!tree && !edit) {
          const g = await garden.come(),
            p = pinThought(id, g.get(id)?.title, from);
          if (p && !inView(p)) flyTo([from, p.id]);
          return;
        }
        if (!tree) {
          if (held() || !(await grows())) return;
          tree = addPane('thoughts', {}, { w: GARDEN_W, h: GARDEN_H });
          await garden.come();
          await new Promise(requestAnimationFrame);
        }
        flyTo([tree.id]);
        (await garden.come()).show(tree.id, id);
      },
    }),
  );
  const thoughtCard = (id) => board().layout.panes.find((p) => p.app === 'thought' && p.thought === id);
  /** A thought as a card of its own, in a free place beside the card it came from. */
  function pinThought(id, title, from) {
    if (held()) return null;
    const p = paneById(from),
      w = 312,
      h = 216;
    return addPane(
      'thought',
      { thought: id, ...(title ? { title } : {}) },
      { w, h, at: p ? { free: roomsOf(board().layout), x: p.x + p.w + GRID + w / 2, y: p.y + h / 2 } : null },
    );
  }
  /** Hetu itself, as cards (system.js). */
  const system = parts.part(async () =>
    (await get('cards/system.js')).makeSystem(helpers, {
      made: () => S.made || [],
      mods: () => desk.mods,
      settings: (at, restore) => settings({ at, restore }),
      trust: () => trust.come(),
      home: () => here().id === SYSTEM,
    }),
  );
  /** A card on a board as a thing a word can stand for. A custom card comes before others of the same name. */
  const wordCard = (p, b) => ({
    id: `desk:card:${p.id}`,
    type: 'card',
    label: nameOn(p),
    kind: p.app === 'made' ? 'Custom card' : labelFor(p.app),
    about: `on ${b.name}`,
    icon: iconOf(p),
    accent: accentOf(p),
    ...(p.made ? { made: p.made, first: true, says: S.made.find((m) => m.id === p.made)?.about || '' } : {}),
  });
  /** Whether a card is this thing's, by its id in the graph. */
  const shows = (id) => {
    const of = id.split(':');
    return id.startsWith('desk:card:')
      ? (p) => p.id === of[2]
      : id.startsWith('pieces:note:')
        ? (p) => p.app === 'note' && p.piece === of[2]
        : id.startsWith('invento:item:')
          ? (p) => p.app === 'item' && p.item === of[2]
          : (p) => p.app === 'entry' && p.of === id;
  };
  const allBoards = () => [board(), ...S.boards.filter((b) => b.id !== S.current)].filter(Boolean);
  const placeOf = (id) => {
    for (const b of allBoards()) {
      const pane = b.layout.panes.find((p) => p.id === id);
      if (pane) return { pane, board: b };
    }
    return null;
  };
  /** Quick views of what links lead to (quick-look.js). */
  const quick = parts.part(
    async () =>
      (await get('notes/quick-look.js')).makeQuickLook(helpers, {
        place: placeOf,
        board: (id) => allBoards().find((b) => b.id === id) || null,
        look: (p) => ({ title: titleOf(p), icon: iconOf(p), accent: accentOf(p) }),
        // A sensitive card, or one in a sensitive stack; and what such a card shows, wherever else it's named.
        closed: (id) =>
          allBoards().some((b) =>
            b.layout.panes.some(
              (p) => shows(id)(p) && [p, ...foldersAround(b.layout, p)].some((x) => desk.isSensitive(ownId(x.id))),
            ),
          ),
        // A stack's picture would lack the card it shows, which is laid over it, and could have a sensitive one's controls in it. So where it is shows instead.
        picture: (p) =>
          !isFolder(p) && (paneById(p.id) || p.frozen)
            ? frozen.come().then((f) => f.picture(p, paneEls.get(p.id)))
            : '',
        photo: (id) => (S.items ? items.come().then((i) => i.photoOf(id)) : ''),
      }),
    ['over'],
  );
  // Links outside the notes' own words: a card named in a chat, and any address of a card or a board here.
  const linked = new WeakSet();
  const lookAt = (e) => {
    if (e.type === 'pointerover' && e.pointerType !== 'mouse') return; // a finger's press comes next
    const a = e.target.closest?.('[data-quick], a[href]:not(.word)');
    if (!a || linked.has(a) || OPEN || a.closest('.quick, .writer-text')) return;
    const [, kind, said] = /^(card|board):(.+)$/.exec(a.dataset.quick || '') || [],
      to = kind ? { [kind]: said } : readLink(a.href, location.origin);
    if (!to?.card && !to?.board) return;
    linked.add(a);
    a.dataset.quick ||= to.card ? `card:${to.card}` : `board:${to.board}`;
    const thing = () => {
      if (to.card) {
        const at = placeOf(to.card);
        return at && wordCard(at.pane, at.board);
      }
      const b = allBoards().find((x) => x.id === to.board),
        n = b?.layout.panes.filter((p) => !isFolder(p)).length;
      return (
        b && {
          id: `desk:board:${b.id}`,
          label: b.name,
          kind: 'Board',
          about: n === 1 ? '1 card' : `${n} cards`,
          icon: b.layout.icon || 'board',
          accent: b.layout.colour ? colourCss(b.layout.colour) : '',
        }
      );
    };
    let up = false;
    for (const t of ['pointerup', 'pointercancel'])
      addEventListener(
        t,
        () => {
          up = true;
        },
        { once: true, capture: true },
      );
    quick.come().then((q) => {
      const { first } = q.over(
        a,
        () => ({ things: [thing()].filter(Boolean), what: (x) => `${x.kind} · ${x.about}` }),
        { hold: true },
      );
      if (e.pointerType === 'mouse' || !up) first(e);
    }, missing);
  };
  document.addEventListener('pointerover', lookAt);
  document.addEventListener('pointerdown', lookAt, true);
  /** What words in a note stand for (words.js). */
  const words = parts.part(
    async () =>
      (await get('notes/words.js')).makeWords(helpers, {
        card: (id) => {
          for (const b of [board(), ...S.boards].filter(Boolean)) {
            const p = b.layout.panes.find((x) => x.id === id);
            if (p) return wordCard(p, b);
          }
          return null;
        },
        cards: () =>
          S.boards.flatMap((b) =>
            b.layout.panes.filter((p) => !['note', 'item', 'entry'].includes(p.app)).map((p) => wordCard(p, b)),
          ),
        edits: () => !!S.makes,
        edit: (id, n) => {
          const b = S.boards.find((x) => x.layout.panes.some((p) => p.id === id));
          if (!b) return;
          whoDesk.go(b.id, id);
          editCode(id, n);
        },
        quick,
        find: ({ id }) => {
          const is = shows(id);
          for (const b of [board(), ...S.boards].filter(Boolean)) {
            const p = b.layout.panes.find(is);
            if (p) return { board: b.id, card: p.id };
          }
          return null;
        },
        go: (b, c) => whoDesk.go(b, c),
        may: () => !isFixed(here().id),
        name: (id, title) => {
          if (paneById(id)) setPaneTitle(id, title);
        },
        add: (x) => {
          if (held()) return;
          const of = x.id.split(':'),
            title = x.label.trim().slice(0, 300);
          if (x.type === 'note') return pinNote(of[2]);
          if (x.type === 'item' && S.items)
            return addPane('item', { from: 'invento', item: of[2], title }, { w: 264, h: 312 });
          return addPane('entry', { of: x.id, title }, { w: 360, h: 384 });
        },
        write: async (title) => {
          if (held()) return;
          const r = await openPart('notes/notes.js', (m) => m.makeNote({ title }));
          if (!r) return;
          if (r.id) pinNote(r.id);
          else flash(r.error);
        },
      }),
    ['mark', 'write', 'search'],
  );
  /** Who invited whom (invites.js). */
  const invites = parts.part(async () => (await get('cards/invites.js')).makeInvites(helpers));
  /** Pages for guests (flyer.js). */
  const flyer = parts.part(async () =>
    (await get('cards/flyer.js')).makeFlyer(helpers, {
      pane: paneById,
      flush,
      pluggedIn: (id, inlet) => !!cordInto(id, inlet),
      changed: flowSoon,
      set: (id, change) => {
        const p = paneById(id);
        if (!p) return;
        Object.assign(p, change);
        for (const k of Object.keys(change)) if (change[k] === undefined) delete p[k];
        touch();
        showTitle(id, titleOf(p));
      },
    }),
  );
  /** Pages of connected apps (app-page.js). */
  const appPage = parts.part(async () =>
    (await get('cards/app-page.js')).makeAppPage(helpers, {
      pane: paneById,
      flush,
      renamed: (p) => showTitle(p.id, titleOf(p)),
      changed: flowSoon,
      connect: () => desk.linkedApps(),
    }),
  );
  /** Drafts in the owner's Gmail (gmail.js). */
  const gmail = parts.part(async () =>
    (await get('cards/gmail.js')).makeGmail(helpers, {
      pane: paneById,
      flush,
      pluggedIn: (id, inlet) => !!cordInto(id, inlet),
    }),
  );
  /** Pure Data patches (pd.js). Its files come with the first Pd card a board shows, so a board without one never waits for them. */
  const pd = parts.part(async () => (await get('sound/pd.js')).makePd(helpers, pdNeeds));
  const pdNeeds = {
    pane: running,
    layout: flows,
    numberInto,
    off: goesOff,
    sound: {
      from: (id) => {
        const from = soundFrom(id);
        return from && sounding(id) ? from : null;
      },
      track: soundInto,
    },
    hushed: (id) => !!synth.here && speakersFrom(flows(), id).some((x) => soundRole(running(x)) && synth.on(x)), // a custom card plays it
    set: (id, change) => {
      const p = paneById(id);
      if (!p) return;
      Object.assign(p, change);
      if ('ports' in change) {
        // another patch: cords that no longer fit go
        const l = board().layout,
          type = (c, end, side) => portsOf(paneById(c[end]))[side].find((x) => x.name === c[side])?.type;
        l.cables = l.cables.filter(
          (c) =>
            (c.from !== id && c.to !== id) ||
            (type(c, 'from', 'out') && type(c, 'from', 'out') === type(c, 'to', 'in')),
        );
        showTitle(id, titleOf(p));
        desk.newPorts(p);
        desk.settle(paneEls.get(id), p);
        flowSoon();
      }
      touch();
    },
  };
  /** The synth cards (synth.js), which make their sound together. */
  const synth = parts.part(async () =>
    (await get('sound/synth.js')).makeSynthCards(helpers, {
      pane: running,
      layout: flows,
      numberInto,
      endsInto,
      heard: played,
      sound: { has: (id) => soundMaker(id).hasSound(id), track: (id) => soundMaker(id).soundOf(id) },
      set: (id, change) => {
        const p = paneById(id);
        if (!p || refused(p, change)) return;
        Object.assign(p, change);
        for (const k of Object.keys(change)) if (change[k] === undefined) delete p[k];
        touch();
        if ('octave' in change || 'title' in change) showTitle(id, titleOf(p));
      },
      kept: () => !!S.notes && !OPEN && !isCopy(S.home),
      there: (id) => !!boardWith(id),
      keep: setAnywhere,
    }),
  );
  return {
    records,
    items,
    things,
    inventory,
    tasks,
    GARDEN_W,
    GARDEN_H,
    garden,
    system,
    words,
    invites,
    flyer,
    appPage,
    gmail,
    pd,
    synth,
  };
}
