// What each tool of Hetu's MCP does to a board, for what a board's users may do (board-users.js). Every tool has a line here:
// test/agents/board-users.test.js goes through them all and fails for one without, and while it has none it counts as a change.
//
// - kinds: what of MAY (desk/agents/user-levels.js) it takes, by its arguments. None: it only looks.
// - on: 'board' when it's about the board that's named, or the one changed last. Cards, artifacts, notes and boards in its arguments count whatever it says.
// - to: another board that it names as to counts as well.
// - soft: it changes nothing by itself, so it goes on where changes wait for a yes.
// - What is APART reaches no board: another app's things, people, a computer, or a new board, which has no lines yet.
const SEES = { kinds: [] },
  chats = { kinds: ['chats'] },
  use = { kinds: ['use'] },
  notes = { kinds: ['notes'] },
  change = { kinds: ['change'], on: 'board' };
const cords = (a) => (Array.isArray(a.cords) && a.cords.length ? ['change'] : []);
const adds = { kinds: (a) => ['add', ...cords(a)], on: 'board' };

/** Hetu's own tools that only look. */
export const LOOKS =
  'artifact_guide desk_docs artifact_get artifact_show artifact_page artifact_list board_get card_howto card_check board_selected board_view board_performance card_tools computer_performance plan_usage computer_tools video_get board_picture web_page_read file_get card_saves card_find card_chat pending_messages feedback_list feedback_get app_tools start_here privacy_notice search get_node find_path list_nodes graph_stats people_list card_problems chat_page pieces_search pieces_get pieces_history pieces_get_version hetu_code';
const APART_NAMES =
  'board_make artifact_keep access_ask board_send computer_use app_use note_add_files feedback_send sync_now people_invite people_cut_off people_let_back_in messages_take';
export const TOOLS = {
  ...Object.fromEntries(LOOKS.split(' ').map((t) => [t, SEES])),
  ...Object.fromEntries(APART_NAMES.split(' ').map((t) => [t, SEES])),
  artifact_make: { kinds: (a) => (a.place === false ? [] : adds.kinds(a)), on: 'board' },
  board_add_card: adds,
  artifact_update: { kinds: ['change'] },
  artifact_test: { kinds: ['change'], soft: true },
  card_history: { kinds: ['change'] },
  board_set_card: change,
  board_card_look: change,
  board_stack: change,
  board_look: change,
  board_cords: change,
  board_remove_card: change,
  board_swap_card: change,
  // The pin is in the owner's bar and not on the board, so there's nothing to wait for. An agent that changes nothing leaves it alone too.
  board_pin: { kinds: ['change'], on: 'board', soft: true },
  board_move_cards: { kinds: ['change', 'add'], on: 'board', to: true },
  card_use: use,
  video_make: use,
  card_working: chats,
  board_working: { kinds: ['chats'], on: 'board' },
  card_chat_add: chats,
  board_show: chats,
  view_ask: { kinds: (a) => (a.ask ? [] : ['chats']) },
  wish_take: { kinds: (a) => (a.back === true ? [] : ['chats']) },
  wish_done: chats,
  wish_plan: chats,
  wish_plant: { kinds: ['change'], on: 'board', soft: true }, // what comes of it is a change that waits
  wish_comment: chats,
  message_answer: chats,
  pieces_write_note: notes,
  pieces_edit_note: notes,
  pieces_restore_version: notes,
  pieces_name_version: notes,
  pieces_move_to_bin: notes,
  pieces_take_from_bin: notes,
};
/** The other apps, by how their tools' names begin: what they change is in those apps, on no board. */
export const APPS = /^(invento|garden|erb|todo)_/;
/** { kinds, on, to, soft } for a call. */
export function doesOf(tool, args = {}) {
  const t = Object.hasOwn(TOOLS, tool) ? TOOLS[tool] : APPS.test(tool) ? SEES : change;
  return { ...t, kinds: typeof t.kinds === 'function' ? t.kinds(args) : t.kinds };
}
