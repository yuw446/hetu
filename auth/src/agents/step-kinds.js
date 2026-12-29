// What a step of an agent may lead to, by the kinds of desk/agents/risks.js. A user's line says no or ask to a kind (desk/agents/level-kinds.js), and the gate
// (board-users.js) asks here which kinds a step has: when the call begins, right before it acts, and when a yes comes back.
//
// - It only names kinds. It never says that something may be done, and what it misses is held by the other rules as before.
// - Using a card counts with everything its cords lead to, also what only waits there for a later run.
// - A cord that's plugged in, a setting, new code or new words in a note count as every card they set off right then, and all that comes after. A card that
//   runs in a chain and waits for a person to press Start isn't set off: what it does is on Start's own question. It is counted when something can start it
//   without a press (startsItself).
// - Every tool that changes something has an entry. One without is `unknown` (level-kinds.js). So is an app's tool or a card Hetu doesn't know.
import { RISKS, inOrder, risksAhead, risksOfPane } from '../../desk/agents/risks.js';
import { ahead as cardsAhead } from '../../desk/agents/uses.js';
import { asRun } from '../../desk/agents/board-ai.js';
import { joined } from '../../desk/boards/nest.js';
import { STARTERS, STEPS } from '../../desk/cords/patch.js';
import { HETU_ASKS } from './app-risks.js';
import { CALLED } from '../custom/called.js';
import { LOOKS } from './tool-kinds.js';

const UNKNOWN = ['unknown'],
  isChain = (p) => STEPS.has(p.app) || STARTERS.includes(p.app),
  list = (v) => (Array.isArray(v) ? v : []),
  isObject = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
/** Every id a value could stand for. Tools take more than one shape of it: in a list, with spaces, or as the graph names it (pieces:note:…). */
function idsOf(v, out = new Set(), deep = 0) {
  if (typeof v === 'string') {
    const t = v.trim();
    if (t) out.add(t).add(t.split(':').at(-1));
  } else if (v && typeof v === 'object' && deep < 6) for (const x of Object.values(v)) idsOf(x, out, deep + 1);
  return out;
}

/** Tools that change something and set nothing off: looks, chats, marks, and what waits for a press on the desk. */
const NOTHING =
  'artifact_test artifact_keep access_ask board_send card_working board_working board_show view_ask note_add_files board_card_look board_stack board_look board_pin board_remove_card card_history feedback_send sync_now messages_take message_answer wish_take wish_done wish_plan wish_plant wish_comment card_chat_add pieces_name_version';
/** What a tool does whatever is put into it. */
const ALWAYS = {
  video_make: HETU_ASKS.video_make,
  computer_use: HETU_ASKS.computer_use,
  people_invite: ['access', 'sends'],
  people_let_back_in: ['access'],
  people_cut_off: ['access'],
  invento_delete_box: ['deletes'],
  invento_delete_photo: ['deletes'],
  invento_remove_item: ['deletes'],
  invento_share_box: ['access'],
  invento_share_inventory: ['access'],
  todo_delete_tasks: ['deletes'],
};
/** The other apps' tools that keep to what's yours there. A new one of theirs isn't known until somebody has looked at it. */
const APPS_OWN =
  'invento_add_item invento_add_photo invento_create_boxes invento_create_photo_upload invento_move_items invento_set_cover_photo invento_stop_sharing invento_unshare_box invento_update_box invento_update_inventory invento_update_item garden_grow_thought garden_link_thoughts garden_plant_thought garden_unlink_thoughts garden_update_thought erb_board_update todo_add_list todo_add_tasks todo_complete_tasks todo_reopen_tasks todo_update_list todo_update_tasks';

/** Other apps' tools that only look there. */
const APPS_LOOK =
  'invento_export_csv invento_get_box invento_get_item invento_inventory_stats invento_list_boxes invento_list_tags invento_search_items invento_view_photos invento_whoami garden_get_thought garden_search_thoughts erb_board erb_get_formula erb_get_herb erb_get_tag erb_identify erb_list erb_search erb_whoami todo_find_tasks todo_get_task todo_list_lists';

const trimmed = (v) => (typeof v === 'string' ? v.trim() : ''),
  cordsIn = (a) =>
    [...list(a.cords), ...list(a.plug)]
      .filter(isObject)
      .map((c) => ({ ...c, from: trimmed(c.from), to: trimmed(c.to) }));
/** What of an artifact changes no code, so its cards don't start again. */
const ONLY_WORDS = new Set(['artifact', 'name', 'about', 'howto', 'howto_from', 'icon', 'colour']);
/** How a step names a card that one before it makes (board-gate.js). */
const MADE_BEFORE = /^step\d+$/;
/** A call that only hears how an earlier use went. That use is weighed by what it was asked for, right before it's done. */
const onlyHears = (a) => a.use !== undefined && Object.keys(a).length === 1;
/** By tool: what a step sets off, as { use, set, on, fresh, made, code, notes }, besides the cards that its cords go into. use: cards that are used. set: cards
 *  that were changed themselves. on: whether that switches them on. fresh: cards that it makes, as the tool gets them, each with its name in the cords (key).
 *  made: custom cards whose code changes, each { id, hosts, inlets, outlets }, and code: its cards. notes: notes that get other words. */
const SETS_OFF = {
  card_use: (a) => ({ use: [a.card] }),
  board_cords: () => ({}),
  board_set_card: (a) => ({ set: [a.card], on: !!a.on }),
  board_move_cards: (a) => ({ set: list(a.cards) }),
  board_add_card: (a) => ({ fresh: [{ ...a, key: 'this' }] }),
  board_make: (a) => ({ fresh: list(a.cards).filter(isObject) }),
  board_swap_card: (a) => ({ set: [a.card], made: [{ id: a.artifact }] }),
  artifact_make: (a) => ({ fresh: [{ ...a, key: 'this', kind: 'artifact', artifact: '' }] }),
  artifact_update: (a) =>
    Object.keys(a).every((k) => ONLY_WORDS.has(k))
      ? {}
      : { made: [{ id: a.artifact, hosts: a.hosts, inlets: a.inlets, outlets: a.outlets }], code: [a.artifact] },
  pieces_write_note: (a) => ({ notes: [a.id] }),
  pieces_edit_note: (a) => ({ notes: [a.id] }),
  pieces_restore_version: (a) => ({ notes: [a.id] }),
  pieces_move_to_bin: (a) => ({ notes: [a.id] }),
  pieces_take_from_bin: (a) => ({ notes: [a.id] }),
};
const NONE = new Set([NOTHING, APPS_OWN, APPS_LOOK, LOOKS].flatMap((x) => x.split(' ')));
/** Whether a tool is about no board, and has kinds all the same: then the line for all boards counts for it (step-leads.js). */
export const onNoBoard = (tool) => tool === 'board_make' || Object.hasOwn(ALWAYS, tool);
/** Whether somebody has said what this tool leads to. A test goes through them all. */
export const isEntered = (tool) =>
  tool === 'app_use' || [ALWAYS, SETS_OFF].some((x) => Object.hasOwn(x, tool)) || NONE.has(tool);

const NEW = 'new:',
  portsOf = (a) => ({ in: list(a.inlets), out: list(a.outlets) });
/** A card that a step makes, as a board would have it. boards: for the one that a chain card holds, by its name or id. */
function paneOf(c, boards) {
  const kind = trimmed(c.kind) || (c.artifact === undefined ? '' : 'artifact'),
    app = Object.hasOwn(CALLED, kind) ? CALLED[kind] : kind,
    holds = trimmed(c.holds);
  return {
    id: NEW + trimmed(c.key),
    app,
    ...(app === 'made' ? { made: trimmed(c.artifact), ports: portsOf(c) } : {}),
    ...(c.on ? { on: true } : {}),
    ...(c.by ? { by: c.by } : {}),
    ...(holds ? { board: boards.find((b) => b.id === holds || b.name === holds)?.id } : {}),
  };
}
/** The boards as they'd be after the step: with its cords in them, the cards it makes, and those that it switches on. alone: what it makes is a board of its own. */
function after(boards, { cords, fresh, on, alone }) {
  const ids = new Set(fresh.map((p) => p.id)),
    named = (id) => (ids.has(NEW + (id || 'this')) ? NEW + (id || 'this') : id),
    all = cords.map((c) => ({ ...c, from: named(c.from), to: named(c.to) })),
    has = (b, id) => b.layout.panes.some((p) => p.id === id || p.id === id.split('.')[0]);
  const joins = (b) => !alone && all.some((c) => has(b, c.from) || has(b, c.to)),
    next = boards.map((b) => {
      const panes = on.size ? b.layout.panes.map((p) => (on.has(p.id) ? { ...p, on: true } : p)) : b.layout.panes;
      return joins(b)
        ? { ...b, layout: { ...b.layout, panes: [...panes, ...fresh], cables: [...b.layout.cables, ...all] } }
        : { ...b, layout: { ...b.layout, panes } };
    });
  if (fresh.length && !boards.some(joins)) next.push({ id: 'new', name: '', layout: { panes: fresh, cables: all } });
  return { next, into: all.map((c) => c.to) };
}
/**
 * The cards of chains that can run without a person's press, by id: all that a starter leads to that's switched on (a timer, an arrival, a webhook, Speech, an
 * object in video), and all that follows a trigger from a card that isn't a button, such as a custom card, whose code presses for itself. What a person
 * presses and what only brings words starts nothing.
 */
function startsItself(boards) {
  const live = new Set(),
    kept = boards.flatMap((b) => b.layout.panes),
    of = new Map(kept.map((p) => [p.id, p])),
    from = (id) => cardsAhead(boards, id).forEach((x) => live.add(x.pane.id));
  for (const p of kept) if (STARTERS.includes(p.app) && p.on) from(p.id);
  for (const b of boards)
    for (const c of b.layout.cables) {
      const by = of.get(c.from),
        to = of.get(c.to);
      if (to && STEPS.has(to.app) && !['text', 'prompt', 'tools'].includes(c.in) && !(by && isChain(by))) from(to.id);
    }
  return live;
}

/** desk: desk.js. reach(email, artifact): { hosts } its code may ask, or null (made-reach.js). appKinds(email, args): the kinds of a connected app's tool for
 *  this very use (app-risks.js), or null when that isn't known. Answers kindsOf(email, tool, args): the kinds, in the list's order. */
export function makeStepKinds({ desk, reach, appKinds = () => null }) {
  return function kindsOf(email, tool, args) {
    const e = String(email).toLowerCase(),
      a = isObject(args) ? args : {};
    if (NONE.has(tool) || (['card_use', 'computer_use', 'app_use'].includes(tool) && onlyHears(a))) return [];
    if (tool === 'app_use') return inOrder(appKinds(e, a) ?? UNKNOWN);
    if (Object.hasOwn(ALWAYS, tool)) return inOrder(ALWAYS[tool]);
    if (!Object.hasOwn(SETS_OFF, tool)) return UNKNOWN;

    const does = SETS_OFF[tool](a),
      now = desk.list(e),
      fresh = list(does.fresh).map((c) => paneOf(c, now)),
      { next, into } = after(now, {
        cords: cordsIn(a),
        fresh,
        on: does.on ? idsOf(does.set) : new Set(),
        alone: tool === 'board_make',
      }),
      boards = joined(next, true),
      panes = boards.flatMap((b) => b.layout.panes),
      hostsOf = (id) => reach(e, id)?.hosts ?? null,
      // New sites count with the ones it has, whether or not they were allowed yet.
      asks = (had, more) => had && [...new Set([...had, ...list(more).map(String)])],
      facts = {
        // Only a card that artifact_make makes has no artifact yet.
        hosts: (p) =>
          p.made ? hostsOf(p.made) : tool === 'artifact_make' && p.id.startsWith(NEW) ? asks([], a.hosts) : null,
        asRun: (p, b) => asRun(p, b.ai),
      },
      live = startsItself(boards),
      waits = (p) => isChain(p) && !live.has(p.id),
      found = new Set(),
      ahead = (id, how) => risksAhead(boards, id, facts, how).forEach((r) => found.add(r.kind)),
      /** The cards that these ids name, by a field of theirs. */
      those = (ids, by = 'id') => {
        const all = idsOf(ids ?? []);
        return new Set(panes.filter((p) => p[by] && all.has(p[by])).map((p) => p.id));
      };
    const used = those(does.use);
    if (does.use && !used.size) found.add('unknown');
    // A card that an earlier step of the same suggestion makes isn't there yet, so where it leads can't be told. And it may be one that starts by itself, so
    // nothing after a cord from it is taken to wait for a hand.
    const before = (id) => MADE_BEFORE.test(id) && !panes.some((p) => p.id === id);
    if ([...idsOf([does.use, does.set]), ...cordsIn(a).map((c) => c.to)].some(before)) found.add('unknown');
    for (const c of cordsIn(a)) if (before(c.from)) for (const id of those(c.to)) ahead(id, { fed: true });
    for (const id of used) ahead(id);
    const fed = new Set(into);
    if (tool !== 'board_make') for (const id of fed) ahead(id, { fed: true, waits });
    for (const id of [...those(does.set), ...those(does.code, 'made'), ...those(does.notes, 'piece')])
      ahead(id, { waits });
    // Of the cards it makes, those with code of their own begin at once, and so does what's switched on. The rest waits for a hand.
    for (const p of fresh) if (p.app === 'made' || live.has(p.id)) ahead(p.id, { waits });
    for (const m of list(does.made)) {
      const pane = { id: 'new', app: 'made', made: 'new', ports: portsOf(m) },
        hosts = asks(hostsOf([...idsOf(m.id)].at(-1) ?? ''), m.hosts);
      for (const r of risksOfPane([], { id: 'new', layout: { panes: [pane], cables: [] } }, pane, {
        hosts: () => hosts,
      }))
        found.add(r.kind);
    }
    return inOrder([...found]);
  };
}

/** What an agent hears when a kind stops its step. It names that kind, and nothing else of what was set. */
export const saysNo = (kind) =>
  `${
    kind === 'unknown'
      ? 'Hetu can’t tell what this could lead to, and Fran doesn’t let you do such things'
      : `This could lead to something Fran doesn’t let you do: ${RISKS[kind].word} (${RISKS[kind].says.replace(/\.$/, '').replace(/^./, (c) => c.toLowerCase())})`
  }. Nothing was done. Only Fran changes that, on the desk (a board’s shield, Users). Say what you’d do, and go on without it.`;
