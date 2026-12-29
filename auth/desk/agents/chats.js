// The chats of the cards, as the desk opens and shows them. A chat itself is talks.js.
//
// The desk hands over what it needs, by the names it has there. What's made later there is read as desk.name.
import { portsOf, refusal, plugged } from '../cords/patch.js';
import { coverOf } from '../boards/folder.js';
import { ownId } from '../boards/nest.js';
import { icon } from '../shared/icons.js';
import { api, OPEN } from '../shared/api.js';
import { theirWords } from '../cards/dial-rules.js';
import { colourHex } from '../cards/dress.js';
import { openMenu } from '../shared/menu.js';
import { safe } from '../settings/safe.js';
import { backTo } from '../custom/newer.js';
import { get } from '../shared/parts.js';
import { boardLink } from '../shared/links.js';
import { asksWith } from './ask-chat.js';
import { makePress } from './apply-go.js';
import { chatOf, makeBoardTalk } from './board-talk.js';
import { whichOf } from './card-chip.js';
import { waiting } from './all-waits.js';
import { drawnBy, point } from '../cords/pointing.js';
import { isSpot, spots, tagsNow } from './planted.js';
import { SAYS } from './order-words.js';

export function makeChats(desk) {
  const {
    iconOf,
    accentOf,
    boardColour,
    SCHEME,
    DARK,
    PHONE,
    iconButton,
    S,
    dirty,
    board,
    touch,
    flush,
    ui,
    flash,
    cordsNow,
    showOnce,
    removePane,
    paneEls,
    helpers,
    missing,
    openLeaf,
    titleOf,
    nameOn,
    nameOnFor,
    paneById,
    cordInto,
    video,
    whoDesk,
    ais,
    connectAi,
    made,
    drawCords,
    flowSoon,
    seen,
    trace,
    canEdit,
    editCode,
    theWishes,
    lookForChanges,
    agentSteps,
  } = desk;
  drawnBy(() => board() && drawCords());
  // ---------- the chats of the cards (talks.js) ----------
  let talked = null;
  /** The board whose own chat goes by this id, if it's one. */
  const boardOfChat = (id) => S.boards.find((b) => chatOf(b.id) === id);
  const boardTalk = makeBoardTalk(helpers, {
    iconButton,
    ui,
    phone: () => PHONE.matches,
    board: () => (board() && !board().inside && !OPEN && !S.home && S.owner ? S.current : ''),
    answers: () => !!talked?.answers(),
    offline: () => S.offline,
    known: () =>
      theTalks().then(
        (t) => t.known(),
        () => {},
      ),
    press: () =>
      theTalks()
        .then((t) => t.start(chatOf(S.current)))
        .then((no) => no && flash(no), missing),
  });
  /** Messages that aren't sent yet wait in this tab only, by who is signed in. Signing out drops them (settings/signed-out.js). */
  const waits = {
    get: () => sessionStorage.getItem(`hetu-desk:out:${S.email}`),
    set: (text) => {
      try {
        if (text) sessionStorage.setItem(`hetu-desk:out:${S.email}`, text);
        else sessionStorage.removeItem(`hetu-desk:out:${S.email}`);
      } catch {} // full, or not let: then they're here until the page goes
    },
  };
  /** Whether all of a card of the open board can be seen. */
  function inSight(id) {
    const r = paneEls.get(id)?.getBoundingClientRect(),
      s = ui.stage.getBoundingClientRect();
    return (
      !!r &&
      !PHONE.matches &&
      r.width > 0 &&
      r.left >= s.left &&
      r.top >= s.top &&
      r.right <= s.right &&
      r.bottom <= s.bottom
    );
  }
  /** A planted wish of the open board has a chat too, at its tag (planted-panel.js). */
  const spotHere = (id) => isSpot(id) && spots.get(id)?.board === S.current,
    nearOf = ({ cord }) =>
      cord && paneById(cord.from) && paneById(cord.to)
        ? `Between ${nameOnFor(cord.from)} and ${nameOnFor(cord.to)}`
        : SAYS.one;
  /** A card by its id, or a board by its chat's, with how to go there. */
  function cardOf(id) {
    const spot = isSpot(id) && spots.get(id);
    if (spot)
      return {
        name: nearOf(spot.place),
        icon: SAYS.icon,
        accent: 'var(--agent)',
        on: spotHere(id) ? '' : waitsDesk.board(spot.board),
        go: () => spotHere(id) || whoDesk.go(spot.board),
      };
    const own = boardOfChat(id);
    if (own)
      return {
        name: own.name,
        icon: 'board',
        accent: 'var(--theme)',
        go: () => own.id !== S.current && whoDesk.go(own.id),
      };
    const b = S.boards.find((x) => x.layout.panes.some((p) => p.id === id)),
      p = b?.layout.panes.find((x) => x.id === id);
    return p
      ? {
          name: b.id === S.current ? nameOn(p) : titleOf(p),
          icon: iconOf(p),
          accent: accentOf(p),
          on: b.id === S.current ? '' : b.name,
          which: whichOf(b.layout.panes, p, b.id === S.current ? nameOn : titleOf),
          go: () => {
            if (b.id !== S.current || !inSight(id)) whoDesk.go(b.id, id);
            if (paneById(id) && !PHONE.matches) trace(id);
          },
        }
      : null;
  }
  const onBoard = (id) => S.boards.find((b) => b.layout.panes.some((p) => p.id === id));
  /** What the window of all that waits says of a chat (chat-waits.js). */
  const waitsDesk = {
    place(id) {
      if (isSpot(id)) return { board: waitsDesk.board(spots.get(id)?.board) || 'A board', chat: SAYS.one };
      const own = boardOfChat(id),
        b = own || onBoard(id),
        p = b?.layout.panes.find((x) => x.id === id);
      return { board: b?.name || 'A board', chat: own ? 'The board’s chat' : p ? `Chat of ${titleOf(p)}` : 'A chat' };
    },
    board: (id) => S.boards.find((b) => b.id === id)?.name || '',
    here: (id) => !!paneById(id),
    card: (id) => cardOf(id),
  };
  const theTalks = () =>
    Promise.all([get('agents/talks.js'), get('agents/chat-waits.js')]).then(([{ makeTalks }, { chatWaits }]) => {
      if (talked) return talked;
      talked = makeTalks(
        { ...helpers, icon },
        {
          api,
          explain: desk.explainCard,
          whole: (id) => (isSpot(id) ? 'spot' : !!boardOfChat(id)), // the two never stand open together
          has: (id) => id === boardTalk.chat() || spotHere(id) || !!paneById(id),
          name: (id) => (isSpot(id) ? SAYS.this : boardOfChat(id)?.name || nameOnFor(id)),
          leaf: async (id, from, make) =>
            isSpot(id)
              ? (await theWishes()).open(id, make)
              : boardOfChat(id)
                ? boardTalk.open(id, make)
                : openLeaf(id, 'talk', from, make),
          face: (conn) => ais.face(conn),
          theme: () => (boardColour() ? colourHex(boardColour(), DARK.matches) : ''),
          node: (id) => {
            if (isSpot(id)) return tagsNow.of(id);
            if (id === boardTalk.chat()) return boardTalk.sign;
            const p = paneById(id);
            return p ? paneEls.get(coverOf(seen(), p)?.id || id) : null;
          },
          signs: () => [
            [boardTalk.chat(), boardTalk.sign, boardTalk.sign],
            ...[...paneEls].map(([id, node]) => [id, node, node.querySelector(':scope > .pane-bar [data-act="talk"]')]),
          ],
          menu: (at, items, { over, ...more } = {}) => {
            const r = at.getBoundingClientRect();
            openMenu(r.left, over ? over.getBoundingClientRect().top - 4 : r.bottom + 4, items, {
              title: 'Chats',
              icon: desk.menuIcon,
              size: desk.menuSize(),
              restore: at,
              up: !!over,
              by: over || at,
              ...more,
            });
          },
          saved: async () => {
            if (dirty.size) await flush();
            return dirty.size ? 'The board isn’t saved yet. Try again in a moment.' : '';
          },
          noteSaved: async (id) =>
            S.notes && !(await (await get('notes/notes.js')).noteSaved(id))
              ? 'What you wrote in the note isn’t saved yet. Finish that first.'
              : '',
          outbox: waits,
          news: () => lookForChanges(),
          press: makePress({
            ai: () => desk.aiNow()?.here,
            pane: paneById,
            node: (id) => paneEls.get(id),
            news: () => lookForChanges(),
          }),
          point,
          work: !S.owner, // Work's chats: no files, no other boards, and only a computer of Work's answers
          takes: () => S.notes && !S.offline && S.owner,
          shoot: async (id) => {
            if (theirWords(paneById(id)).length) return null; // a visitor's words on a picture would reach the agent
            const src = await (await desk.frozen.come()).take(paneById(id), paneEls.get(id));
            const [, type, bits] = src.match(/^data:(image\/(?:webp|png|jpeg));base64,(.+)$/) || [];
            return type ? new Blob([Uint8Array.from(atob(bits), (c) => c.charCodeAt(0))], { type }) : null;
          },
          version: (id) => {
            const p = paneById(id);
            return p?.app === 'made' && made.here ? made.versionOn(id) : 0;
          },
          broken: (all) => {
            if (made.here) made.calls(all);
          },
          connect: () => connectAi(),
          users: (at, from) => desk.settings({ users: at, restore: from }),
          computers: () => desk.settings({ at: 'Computers' }),
          wish: async (method, body) => (await theWishes()).call(method, body),
          past: (id, n) => {
            const p = paneById(id);
            return p && canEdit(p) ? () => editCode(id, n) : null;
          },
          story: (id, from) => (paneById(id)?.made ? () => desk.openCardStory(id, from) : null),
          own: { can: desk.owning().can, make: (id, mark) => desk.owning().mine(id, false, mark), name: nameOnFor },
          thing: (id) => paneById(id)?.made || id,
          back: backTo,
          orders: (id) => ({
            board: boardOfChat(id)?.id || spots.get(id)?.board,
            open: async (card) => (await agentSteps.come()).tell(card),
          }),
          offer: (id) => (made.here ? made.offerOn(id) : null),
          answer: async (x, method) => {
            const r = await made.answerTo(x, method);
            return r.ok ? '' : r.error || 'That didn’t work. Try again.';
          },
          changes: (id) => made.here.seeChange(id),
          board: (id) => {
            const b = S.boards.find((x) => x.id === id);
            return b ? { name: b.name, go: () => whoDesk.go(b.id) } : null;
          },
          // What a message can link to: this board's cards, those of the others, and the boards.
          places: () => {
            const all = (S.owner ? [...S.boards] : S.boards.filter((b) => b.id === S.current)).sort(
              (a, b) => (b.id === S.current) - (a.id === S.current),
            );
            return [
              ...all.flatMap((b) =>
                b.layout.panes
                  .filter((p) => !p.empty)
                  .map((p) => ({
                    card: p.id,
                    name: b.id === S.current ? nameOn(p) : titleOf(p),
                    icon: iconOf(p),
                    ...(b.id === S.current ? { about: 'this board' } : { about: b.name, on: b.name }),
                  })),
              ),
              ...(S.owner ? all : []).map((b) => ({
                board: b.id,
                name: b.name,
                icon: 'board',
                about: 'board',
                href: boardLink(b.id, location.origin),
              })),
            ];
          },
          card: cardOf,
        },
      );
      talked.watch(() => {
        boardTalk.show(); // whether a computer answers there comes with them
        waiting.fresh();
        tagsNow.show();
      });
      waiting.source('chats', chatWaits({ ...helpers, iconButton, icon }, talked.offers, waitsDesk));
      return talked;
    });
  /** What the chats show may be different now. */
  const showTalks = () => {
      talked?.show();
      boardTalk.show();
    },
    redrawTalks = () => talked?.redraw();
  function hearTalks(rev) {
    if (rev !== undefined || (!OPEN && !S.home && S.chats && waits.get()))
      theTalks().then(
        (t) => t.heard(rev),
        (e) => console.error(e),
      );
  }
  const canTalk = (p) => !board().inside && !p.empty;
  /** On every card's bar, before the first message too. talks.js shows on it how its chat stands. */
  const talkButton = (p) =>
    OPEN || S.home || !S.chats
      ? null
      : iconButton(
          'chat',
          'Chat',
          (e) => {
            const b = e.currentTarget;
            theTalks()
              .then((t) => t.press(p.id, b))
              .then((no) => no && flash(no), missing);
          },
          { 'data-act': 'talk', class: 'icon talk-sign', 'aria-expanded': 'false', hidden: !canTalk(p) },
        );
  asksWith({
    // A card inside a board card has its chat on its own board.
    can: (id) =>
      !OPEN && !S.home && !!S.chats && !board()?.inside && (id ? ownId(id) === id : !!board() && boardTalk.can()),
    ask: (id, say, bring) => {
      if (id && bring && !inSight(id)) whoDesk.go(S.current, id);
      theTalks()
        .then((t) => t.start(id || chatOf(S.current), null, { say }))
        .then((no) => no && flash(no), missing);
    },
  });
  /** Two lines in a card's menu. A wish for a card is written in its chat. Explaining it is for X-ray, which keeps nothing of it, or for the chat where X-ray can't be used. */
  function talkItems(p) {
    if (OPEN || S.home || !S.chats) return [];
    const explain =
      desk.canXray() && !p.empty
        ? { label: 'Explain it', icon: 'xray', disabled: S.offline, onSelect: () => desk.explainCard(p.id) }
        : null;
    if (!canTalk(p)) return explain ? [explain] : [];
    const go = (o) => () =>
      theTalks()
        .then((t) => t.start(p.id, null, o))
        .then((no) => no && flash(no), missing);
    return [
      { label: 'Chat about it', icon: 'chat', disabled: S.offline, onSelect: go({}) },
      explain || { label: 'Explain it', icon: 'question', disabled: S.offline, onSelect: go({ explain: true }) },
    ];
  }
  /** Take off the card an agent made for a wish. The cord it went into is plugged in again, if both its ends are there and free. */
  async function takeOutMade(id, cord) {
    await removePane(id);
    if (paneById(id)) return false;
    const b = board();
    if (
      cord &&
      paneById(cord.from) &&
      paneById(cord.to) &&
      !refusal(b.layout, cord) &&
      !(portsOf(paneById(cord.to)).in.find((x) => x.name === cord.in)?.single && cordInto(cord.to, cord.in))
    ) {
      const was = cordsNow();
      desk.steps.join();
      b.layout.cables = plugged(b.layout, cord);
      showOnce(was);
      touch(b);
      drawCords();
      video.refresh();
      flowSoon();
    }
    return true;
  }
  /** A card an agent wants to test (tryout.js), if any. It runs out of sight, whatever is open here. */
  let tryouts = null;
  function hearTest(test) {
    if (test && !safe.on())
      // made knows whether this browser seals cards, so they aren't asked for nothing while it's still on its way.
      Promise.all([get('custom/tryout.js'), made.come()]).then(
        ([{ makeTryouts }]) => {
          if (!tryouts) {
            tryouts = makeTryouts(
              { ...helpers, icon },
              {
                api,
                sealed: made.sealed,
                heal: made.heal,
                scheme: () => SCHEME.now,
                dress: () => ({ theme: boardColour() ? colourHex(boardColour(), DARK.matches) : '' }),
              },
            );
            document.body.append(tryouts.bar);
          }
          tryouts.heard(test);
        },
        (e) => console.error(e),
      ); // the next look for changes asks again
  }
  return { theTalks, showTalks, redrawTalks, hearTalks, canTalk, talkButton, talkItems, takeOutMade, hearTest };
}
