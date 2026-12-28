// The chat of a whole board, at the right of it: its button beside Play mode, where X-ray's is while no Claude Code answers. The chat (talks.js) is put in
// the board's panel (board-panel.js), which xraying.js opens. The board's own room ends where the panel begins, so no card moves.

const PRE = 'board-';
/** The id that a board's own Work chat goes by, beside those of the cards. The page and the server (src/agents/board-chat.js) both go by it. */
export const chatOf = (board) => PRE + board;

let now = null, // the open page's
  frame = null;
/** Its line in a board's menu, or null where it can't be used. */
export const boardTalkItem = (id) => now?.item(id) || null;
/** For xraying.js. known(): once it's known who answers. can(): whether the open board has a chat. start(quiet): open it. held(on): another AI answers in its place, and its button closes that. */
export const boardTalk = {
  known: () => now?.known(),
  can: () => !!now?.can(),
  start: (quiet) => now.start(quiet),
  close: () => now?.close(),
  held: (on) => now?.held(on),
};
/** xraying.js gives the panel: { open(chat): put it in, and answer once it's there, end(): the chat was closed, close(): close what stands in its place, show(): draw its button again }. */
export const framedBy = (panel) => {
  frame = panel;
};

/** desk: { iconButton, ui, phone(), board(): the id of the open one if it can have a chat, or '', answers(): whether a computer with Claude Code is there for it, offline(), press(): open or go to its chat, known() }. */
export function makeBoardTalk({ el }, desk) {
  let open = null, // { id, root, close }
    quiet = false,
    held = false, // another AI answers in its place (xray.js)
    could = null;
  const press = () => (held ? frame.close() : open ? open.close() : desk.press());
  const sign = desk.iconButton('chat', 'Chat', press, {
    class: 'icon talk-sign board-set board-talk',
    'data-look': 'board-set board-talk',
    'data-name': 'Chat',
    'aria-expanded': 'false',
    hidden: true,
  });
  const chat = () => (desk.board() ? chatOf(desk.board()) : '');
  const can = () => !!desk.board() && (desk.answers() || !!open);
  function show() {
    if (open && open.id !== chat()) open.close(false); // another board: its own chat is there when it's back
    if (!sign.isConnected) desk.ui.xray.after(sign);
    sign.hidden = !can();
    sign.disabled = desk.offline() && !open;
    if (could === can()) return;
    could = can();
    document.body.classList.toggle('can-board-talk', could);
    frame?.show();
  }
  /** Put the chat beside the board. make(closed): the chat, before it's on the page. */
  async function put(id, make) {
    const calm = quiet;
    quiet = false;
    const mine = await make((refocus) => {
      if (open?.root !== mine.root) return;
      open = null;
      mine.root.remove();
      frame.end();
      show();
      if (refocus && !desk.phone()) sign.focus({ preventScroll: true });
    });
    if (id !== chat()) return;
    open?.close(false);
    open = { id, root: mine.root, close: mine.close };
    mine.root.classList.add('of-board');
    show();
    if (await frame.open(mine)) mine.begin('', calm);
    else if (open?.root === mine.root) mine.close(false);
  }
  now = {
    can,
    close: () => open?.close(false),
    held: (on) => {
      held = on;
      sign.classList.toggle('held', on);
    },
    known: desk.known,
    start: (calm = false) => {
      quiet = calm;
      return desk.press();
    },
    item: (id) =>
      id !== desk.board() || !can()
        ? null
        : {
            label: open || held ? 'Close the chat' : 'Chat',
            icon: 'chat',
            disabled: sign.disabled,
            onSelect: press,
          },
  };
  return { sign, chat, can, show, open: put };
}
