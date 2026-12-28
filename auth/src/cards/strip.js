// A real LED strip for a Real light card (desk/cards/home-light.js). The strip is on the owner's home network, and the Hetu app on a computer
// there plays it (../client/CONTRACT.md): it knows where the strip is, asks someone there once for each card, does the fades, and holds back
// flashing. This passes the light on and keeps none. The cards allowed there count as real, as those with lamps do (lights.js).
import { safeLight } from '../../desk/cords/signals.js';
import { ClientTrouble } from '../system/clients.js';
import { NO_TRAIL } from '../system/trail.js';

const QUIET = 10_000; // ms without a word from the page until the strip is let go

/** home: makeReal() of lights.js. The rest is as in makeRoomLights there. */
export function makeStrip({
  clients,
  home,
  cardOf,
  feeds = () => [],
  trail = NO_TRAIL,
  now = Date.now,
  quiet = QUIET,
}) {
  const held = new Map(); // email → the one card and page that has the strip: { card, by, pc, state, line, note, says, blocks, heard, n, last }
  const ended = (email, h, note) => {
    if (h.line) trail.tell({ do: 'lights-stopped', who: email, computer: h.pc, card: h.card });
    Object.assign(h, { state: 'off', line: null, says: '', note });
  };
  function letGo(email, h, note = '') {
    if (held.get(email) !== h || h.state === 'off') return;
    const line = h.line;
    ended(email, h, note);
    line?.close();
  }
  async function start(email, h, at, card) {
    const mine = () => held.get(email) === h && h.state !== 'off';
    try {
      const line = await clients.live(
        email,
        at.id,
        { card: h.card, name: card.name, board: card.board },
        {
          engine: 'strip',
          card: h.card,
          onAsks: () => {
            if (mine()) h.state = 'asking';
          },
          onEvent: (e) => {
            if (mine() && e.kind === 'strip') h.says = String(e.text || '').slice(0, 160);
          },
          onEnd: (message) => {
            if (mine()) ended(email, h, message || 'The strip is back to its own light.');
          },
        },
      );
      if (!mine()) {
        line.close();
        return;
      }
      Object.assign(h, { state: 'on', line });
      trail.tell({ do: 'lights-started', who: email, computer: h.pc, card: h.card });
    } catch (e) {
      if (!(e instanceof ClientTrouble)) console.error('strip:', String(e?.message || e).slice(0, 300));
      if (mine())
        Object.assign(h, {
          state: 'off',
          note: e instanceof ClientTrouble ? e.message : 'The strip didn’t start. Try again.',
        });
    }
  }

  /** Pass a light on, or null when there's none. The computer drops one that comes late, so the last goes again while the page says that it's still here:
   *  with the same turn, so it's no new light, and with its age as it is by then. */
  function send(h, light) {
    if (light !== undefined || !h.last)
      h.last = { turn: h.last ? h.last.turn + 1 : 0, light: light ?? null, at: now() };
    const { turn, light: it, at } = h.last;
    h.line?.do({ type: 'strip', turn, light: it && { ...it, age: it.age + (now() - at) / 1000 } });
  }
  /** What the card shows: { can: a computer there has a strip, on: its name, blocks, state: 'off', 'starting', 'asking', 'on' or 'away', note, stopped, real, old,
   *  from: while someone is asked at home, what leads to it }. */
  function told(email, card, by) {
    const h = held.get(email),
      blocks = home.there(email, 'strip', card)?.blocks || 0,
      base = { ...home.base(email, 'strip', card), blocks };
    if (!h || (h.state === 'off' && (h.card !== card || h.by !== by))) return { ...base, state: 'off' };
    if (h.card !== card || h.by !== by)
      return {
        ...base,
        state: 'away',
        note: h.card === card ? 'Another device plays the strip from this card.' : 'Another card plays the strip.',
      };
    return {
      ...base,
      on: home.nameOf(email, h.pc),
      blocks: h.blocks,
      state: h.state,
      note: h.says || h.note,
      ...(h.state === 'asking' ? { from: feeds(email, card).slice(0, 40) } : {}),
    };
  }
  /** From the page: { do: 'look', 'start' (they pressed it), 'light' (light: what a light cord carries, null when there's none, or nothing: still here), 'stop'
   *  or 'forget', by: which page, as it says itself }. n counts a page's lights up, since one may overtake another on its way. */
  function act(email, card, b) {
    const by = String(b?.by || '').slice(0, 64),
      h = held.get(email),
      mine = h && h.card === card && h.by === by && h.state !== 'off';
    tidy();
    if (!by) return { status: 400, error: 'That isn’t something a Real light card does.' };
    if (b.do === 'light') {
      // many a second, so the answer is short
      if (!mine || h.state === 'off') return { status: 200, state: 'off' };
      h.heard = now();
      if (b.light === undefined) {
        if (h.line) send(h);
      } else {
        const light = b.light === null ? null : safeLight(b.light);
        if ((b.light !== null && !light) || !Number.isSafeInteger(b.n))
          return { status: 400, error: 'That isn’t a light.' };
        if (b.n > h.n) {
          h.n = b.n;
          if (light) delete light.hold;
          if (h.line) send(h, light);
        }
      }
      return { status: 200, state: h.state, note: h.says };
    }
    if (b.do === 'forget') {
      if (!home.forget(email, card))
        return { status: 409, error: 'Take the card off the list at that computer first.' };
    } else if (b.do === 'start') {
      if (held.get(email) && held.get(email).state !== 'off') return told(email, card, by);
      const at = home.there(email, 'strip', card),
        on = cardOf(email, card);
      if (!on) return { status: 404, error: 'That card isn’t on one of your boards yet. Try again in a moment.' };
      if (!at) return { status: 409, error: 'The computer with your strip isn’t there just now.' };
      const next = {
        card,
        by,
        pc: at.pc,
        blocks: at.blocks || 0,
        state: 'starting',
        line: null,
        note: '',
        says: '',
        heard: now(),
        n: -1,
        last: null,
      };
      held.set(email, next);
      start(email, next, at, on);
    } else if (mine) {
      h.heard = now();
      if (b.do === 'stop') letGo(email, h);
    }
    return told(email, card, by);
  }
  /** A page that closed says nothing any more: the strip goes back to its own light. */
  function tidy() {
    for (const [email, h] of held) {
      if (h.state !== 'off' && now() - h.heard > (h.state === 'on' ? quiet : 6 * quiet))
        letGo(email, h, 'The board was closed or in the background, so the strip went back to its own light.');
      if (h.state === 'off' && now() - h.heard > 60 * quiet) held.delete(email);
    }
  }
  const timer = setInterval(tidy, Math.min(quiet, 3000));
  timer.unref();
  return {
    act,
    tidy,
    close: () => {
      clearInterval(timer);
      for (const [email, h] of held) letGo(email, h);
      held.clear();
    },
  };
}
