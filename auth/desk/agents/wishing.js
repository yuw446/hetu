// Wishes on a board: what someone would like here, for an agent to find a way. How they look is in wishes.js.
//
// The desk hands over what it needs, by the names it has there. What's made later there, or changes, is read and set as desk.name.
import { sameCord } from '../cords/patch.js';
import { coverOf } from '../boards/folder.js';
import { icon } from '../shared/icons.js';
import { api, OPEN } from '../shared/api.js';
import { openMenu } from '../shared/menu.js';
import { get } from '../shared/parts.js';
import { safe } from '../settings/safe.js';
import { isSpot } from './planted.js';
import { SAYS } from './order-words.js';

export function makeWishing(desk) {
  const { PHONE, S, dirty, board, here, flush, ui, toBoard, flash, paneEls, helpers, nameOnFor, paneById, ais, seen } =
    desk;
  // ---------- wishes: what Fran would like here, for an agent to make (wishes.js) ----------
  for (const type of ['pointerdown', 'contextmenu'])
    addEventListener(
      type,
      (e) => {
        desk.pressedAt = { x: e.clientX, y: e.clientY };
      },
      true,
    );
  let talk = null; // the chats, once they're there (talks.js)
  const theWishes = () =>
    get('agents/wishes.js').then(
      ({ makeWishes }) =>
        (desk.wished ||= makeWishes(
          { ...helpers, icon },
          {
            api,
            world: ui.world,
            board: () => here().id,
            deck: () => ui.deck,
            scale: () => (PHONE.matches ? 1 : board().layout.camera?.scale || 1),
            /** What's in the chat of a planted wish, or null: they come, and then the tags are shown again. */
            parts: (id) => {
              if (!talk)
                desk.theTalks().then(
                  async (t) => {
                    if (talk) return;
                    talk = t;
                    await t.known();
                    desk.wished?.show();
                  },
                  (e) => console.error(e),
                );
              return talk?.parts(id) || null;
            },
            refresh: async () => (await desk.theTalks()).refresh(),
            phone: () => PHONE.matches,
            name: nameOnFor,
            has: (id) => !!paneById(id),
            face: (conn) => ais.face(conn),
            node: (id) => {
              const p = paneById(id);
              return p ? paneEls.get(coverOf(seen(), p)?.id || id) : null;
            },
            run: (cord) =>
              board().layout.cables.some((c) => sameCord(c, cord))
                ? desk.drawnPaths.find((c) => sameCord(c.cable, cord))?.points
                : null,
            menu: (at, items) => {
              const r = at.getBoundingClientRect();
              openMenu(r.left, r.bottom + 4, items, {
                title: SAYS.many,
                icon: desk.menuIcon,
                size: desk.menuSize(),
                restore: at,
              });
            },
            safe: () => safe.on(),
            stops: () =>
              safe.on()
                ? 'Safe mode is on, so nothing new begins here now. The work order waits.'
                : desk.isFixed(here().id)
                  ? 'This board is kept as it is just now. The work order waits.'
                  : '',
            saved: async () => {
              if (dirty.size) await flush();
              return dirty.size ? 'The board isn’t saved yet. Try again in a moment.' : '';
            },
            takeOut: desk.takeOutMade,
            // The board with the new card comes with the next look for changes. One may be under way that began before it.
            chat: async (card) => {
              const talks = await desk.theTalks();
              if (isSpot(card)) {
                await talks.refresh();
                return talks.start(card);
              }
              for (let n = 0; n < 20 && !paneById(card); n++) {
                await desk.lookForChanges();
                if (!paneById(card)) await new Promise((r) => setTimeout(r, 300));
              }
              talks.start(card);
            },
          },
        )),
    );
  /** The server's count of changes to them, and those that friends left (../friends/visitor-wishes.js). The file comes with the first one that's there. */
  function hearWishes(rev, visitors) {
    if (rev !== undefined || visitors || desk.wished)
      theWishes().then(
        (w) => {
          w.visitors(visitors || []);
          return w.heard(rev);
        },
        (e) => console.error(e),
      );
  }
  /** A line in a menu. on: the cord or the card it's for; where the menu was opened is kept too, for when that goes. */
  function wishItem(on) {
    if (OPEN || S.home || !(S.owner || S.ais) || board().inside) return null; // S.ais: they may connect an AI, which takes it
    const { x, y } = desk.pressedAt;
    return {
      label: SAYS.menu,
      icon: SAYS.icon,
      disabled: S.offline,
      onSelect: () => {
        const at = toBoard({ x, y });
        theWishes().then(
          (w) => w.start({ x: Math.round(at.x), y: Math.round(at.y), ...on() }, { x, y }),
          () => flash('That didn’t open. Try again in a moment.'),
        );
      },
    };
  }
  return { theWishes, hearWishes, wishItem };
}
