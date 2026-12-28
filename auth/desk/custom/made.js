// Custom cards: artifacts an agent wrote through Hetu's MCP (src/custom/made.js keeps them). Each runs in a sealed frame that
// can reach neither this page nor any address, and talks with the board only over a message channel. This side of the
// channel hands it what the cords bring, and checks everything it gives out before anything else sees it.
import { UNIT } from '../cards/number-rules.js';
import { late } from '../shared/late.js';
import { ownId } from '../boards/nest.js';
import { api, OPEN } from '../shared/api.js';
import { portsOf, STEPS, wild, WAITS } from '../cords/patch.js';
import { makePower, POWER_OUT } from '../cords/power.js';
import { makeSignals } from '../cords/signals.js';
import { askButton, inChat, toAgent, placeHere, LOST } from './broken.js';
import { makeTurns } from './asked.js';
import { makeMadeSound } from './made-sound.js';
import { keyboard, safe } from '../settings/safe.js';
import { modes } from '../settings/modes.js';
import { makeSaved } from './made-saved.js';
import { makeAsking } from './made-asking.js';
import { makeRoomFor } from './made-room.js';
import { makeNeeds } from './made-needs.js';
import { makeShows } from './made-shows.js';
import { makeHearing } from './made-hearing.js';
import { makePort } from './made-port.js';
import { makeQuestion } from './made-question.js';
import { makeOpening } from './made-opening.js';
import { makeMadeAccess } from './made-access.js';
import { makeMadeEdit } from './made-edit.js';
import { makeComing } from './made-coming.js';
import { makeShape } from './made-shape.js';
import { makeFits, makeWhy, noticesOf } from './made-fits.js';
import { makeReach } from './made-reach.js';
import { makeYes } from './made-yes.js';
import { mark, stuck, makeLastTime, lostTwice } from './last-time.js';
import { okKey as okKeyOf, tickKey } from './allowed-here.js';
import { drawOffer, offerFor } from './made-offer.js';
import { withNewCode } from '../boards/changed.js';

/** What the card says of the Claude that Hetu calls when it breaks (src/agents/caller.js). */
const CALLS = {
  soon: 'Hetu calls a Claude soon',
  calling: 'Hetu called a Claude',
  on: 'Claude is looking at it',
  said: 'Claude answered in the chat',
  nobody: 'No Claude came',
  full: 'No more calls today',
};
const BEAT = 3000,
  SILENT = 3; // ms between asking each card whether it's still there, and how many times it may not answer
const call = async (path, method = 'GET', body, base = '/desk/api/made') => {
  try {
    const r = await api(`${base}${path}`, {
      method,
      headers: body ? { 'content-type': 'application/json' } : {},
      body: body ? JSON.stringify(body) : undefined,
    });
    return { ok: r.ok, status: r.status, ...(await r.json().catch(() => ({}))) };
  } catch {
    return { ok: false, status: 0, error: 'You seem to be offline.' };
  }
};
// Only Chromium, from version 152, keeps the Connection-Allowlist header (src/custom/made.js), which stops a page's calls between browsers.
// Elsewhere a card written to do so could send out what it's given, so there it opens only once Fran says so, for that version of it.
// While they trust an agent (trust.js), the versions that agent writes open without it, and are noted as that ('t', not '1'). Such a
// card gets nothing of theirs they didn't know of: it asks when something is plugged in that wasn't when its last question was drawn (fed).
// Signed out, the only custom cards are Hetu's own (boards/given.js), whose code is as much Hetu's as this page's: nothing to ask there.
const sealed = () =>
  OPEN || (navigator.userAgentData?.brands || []).some((b) => b.brand === 'Chromium' && Number(b.version) >= 152);
// taken: how often they took back their yes to an artifact (takeBack in src/custom/made.js). A yes kept here is for one count, so taking it back anywhere ends it here too.
const taken = new Map(),
  since = (made) => (taken.get(made) ? `:${taken.get(made)}` : '');
const okKey = (made, version) => okKeyOf(made, version, taken.get(made));
const allowed = (made, version) => {
  try {
    return localStorage.getItem(okKey(made, version));
  } catch {
    return null;
  }
}; // '1': they pressed yes, 't': its agent was trusted
const allow = (made, version, how = '1') => {
  try {
    localStorage.setItem(okKey(made, version), how);
  } catch {}
};
const fedKey = (id) => `hetu-made-fed:${id}`;
const fedOf = (id) => {
  try {
    const x = JSON.parse(localStorage.getItem(fedKey(id)));
    return new Set(Array.isArray(x) ? x : []);
  } catch {
    return new Set();
  }
};
const UNSEALED =
    'This browser can’t fully seal a custom card. If its code were written to, it could send out what you plug into it.',
  SEALS = ' Chrome or Edge on a computer can.';
// Which notes a card may tick boxes in, once they allowed it: on this browser, for this code and that note only.
const mayTick = (id, stamp, note) => {
  try {
    const x = JSON.parse(localStorage.getItem(tickKey(id)));
    return !!stamp && x?.stamp === stamp && x.notes.includes(note);
  } catch {
    return false;
  }
};
/** The notes it may tick boxes in, and taking that back. */
const ticksIn = (id, stamp) => {
  try {
    const x = JSON.parse(localStorage.getItem(tickKey(id)));
    return stamp && x?.stamp === stamp ? x.notes : [];
  } catch {
    return [];
  }
};
const noTick = (id, stamp, note) => {
  try {
    localStorage.setItem(tickKey(id), JSON.stringify({ stamp, notes: ticksIn(id, stamp).filter((n) => n !== note) }));
  } catch {}
};
const letTick = (id, stamp, note) => {
  try {
    const x = JSON.parse(localStorage.getItem(tickKey(id)) || 'null');
    localStorage.setItem(
      tickKey(id),
      JSON.stringify({ stamp, notes: [...new Set([...(x?.stamp === stamp ? x.notes : []), note])] }),
    );
  } catch {}
};
const PAUSED = 'Paused while a key is typed.';

/**
 * h: the desk's helpers { el, fill }. layout(): the open board's. pane(id): that pane, if it's on it. numberInto(id, inlet):
 * the number coming into an inlet, or null. endsInto(id, inlet): between which numbers that one stays. start(id, outlet): set off the Semantic cards plugged into an outlet.
 * addKey(card, { title, host, how, field }): open the API keys, ready to add this one (they pressed for it). freeze(id, outlet): take a new picture on the Capture cards plugged into it. changed(): some card's text is new. used(): a card's request to Claude was answered. video: { tap(id, root, drawn), picture(id, bitmap) } (video.js).
 * unkept(name): the code editor went with its card's board, with something in it that isn't saved.
 * sent(): a card used a key. nameFor(id): what a card is called on the board. usable(id): whether agents may use a card. settled(): save the boards now, and answer whether the server has them as they are here.
 * editing(id, root): puts the code editor on the board beside that card, or is told it's closed (null). ready(): waits for what that takes. asked(): what waits for a yes has changed, or what was allowed (access). see(id): open Access at that card. versionsOf(id): open its Versions window.
 * boards(): all their boards, to follow a cord into a folded chain. pictureOf(id): the picture a Picture card shows, '' without one, undefined until it's known. fileOf(id): a File card's file (cards/file.js).
 * trust: the agents they trust (trust.js), or null. mods(): what puts custom cards to use as mods (mods.js), or null.
 * tick(id, { seen, line, on, by }): tick a box in the note of that card. Answers why not, or ''.
 * placed(id): a card said which controls it has and where they are.
 * probe: what developer mode notes about the cards (probe.js), or null when it's off.
 * zooms(): whether two fingers zoom the board now. page(): { big: the whole page is magnified, phone: it's the phone's column } (still.js). pinch(frame, what): two fingers on a card did that (pinch.js).
 * sounds: { synth, mixing, menu(button, items, title) }, what a card with a sound socket needs (made-sound.js), or null.
 * hair(): how wide a thin line is, as zoomed out as the board is (hairAt in camera.js).
 * up(id): a press in a card, which brings it to the top. foot(id, how, frame): one on the empty part of its foot, which chooses it.
 * away(id): its board goes on in the background, and they're on another one. cut(id, inlet): a cord into it came from a card that stopped, so it keeps what it last had.
 * whole(id): the whole board a card is on, which says what reaches it. meets(a, b): whether both run on the same board, so that one may give to the other. ended(id): a card in the background was stopped here. hung(ids): these cards stopped answering.
 * opened(id): a card's page has drawn itself, so its size can be looked at (fitMade in desk.js).
 * cardSteps: what they changed in a card, to take it back (boards/card-steps.js).
 * fieldMenu(id, m, at): a right click in a text field of a card, with what its page says of the field (textmenu.js).
 */
export function makeMade(
  h,
  {
    owner = () => true,
    tick = async () => 'Notes aren’t set up here.',
    layout,
    boards = () => [],
    pane,
    accent = () => '',
    theme = () => '',
    scheme = () => '',
    look = null,
    openCompare = () => {},
    draws = null,
    elsewhere = null,
    iconFor = () => 'puzzle',
    numberInto,
    endsInto = () => UNIT,
    up = () => {},
    foot = () => {},
    start,
    addKey,
    freeze,
    changed,
    pictureOf = () => '',
    fileOf = () => undefined,
    settled = async () => false,
    used = () => {},
    video,
    editing = () => {},
    addExample = async () => '',
    ready = async () => {},
    asked = () => {},
    see = null,
    versionsOf = () => {},
    trust: trusted = null,
    sets = null,
    zooms = () => false,
    page = () => null,
    hair = () => '1px',
    pinch = () => {},
    placed = () => {},
    thing = () => null,
    sent = () => {},
    fieldMenu = () => {},
    opened = () => {},
    nameFor = () => '',
    usable = () => false,
    renamed = () => {},
    unkept = () => {},
    troubled = () => {},
    mods = () => null,
    probe = null,
    lit = () => false,
    sounds = null,
    away = () => false,
    cut = () => false,
    whole = () => layout(),
    meets = () => true,
    ended = () => {},
    hung = () => {},
    cardSteps = null,
  },
) {
  const { el, fill, iconButton } = h;
  const views = new Set(),
    turns = makeTurns();
  // A press on the desk takes the focus out of a card, so that pressedIn (note-lines.js) holds only for a press in the card. Browsers leave it there when the
  // press begins a drag, and Safari's engine doesn't take it out with blur() alone.
  addEventListener(
    'pointerdown',
    () => {
      const at = document.activeElement;
      if (at?.tagName === 'IFRAME' && [...views].some((v) => v.frame === at)) {
        at.blur();
        window.focus();
      }
    },
    true,
  );
  const outs = new Map(); // pane id → { outlet: text }, as last given out
  const numbers = new Map(); // "pane id outlet" → 0 to 1
  const called = new Map(); // pane id → the name its code gave it, for this one card (hetu.name)
  const watching = new Set(); // told of everything a card gives out, also what it gave before (use)
  let looping = false,
    changing = 0,
    editor = null; // editor: { id, panel }, while one card's code is open
  let offered = []; // artifacts for which an agent's change to the code waits
  let keys = []; // the API keys in Settings, as listed: never a key itself
  let plugs = { cords: [], paused: [] }; // which Key cards' cords have a yes, and which Key cards are paused (keycards.js)
  let sites = null; // the sites cards may ask without a key, as listed (sites.js), or null where there's no such thing
  const sitesCall = (path, method, body) => call(path, method, body, '/desk/api/sites');
  async function loadSites() {
    const r = await sitesCall('');
    if (r.ok && r.mode) sites = r;
    return r.ok;
  }
  const keysCall = (path, method, body) => call(path, method, body, '/desk/api/keys');
  async function loadKeys() {
    const r = await keysCall('');
    if (r.ok) {
      keys = r.keys;
      plugs = { cords: r.cords || [], paused: r.paused || [] };
    }
    return r.ok;
  }

  addEventListener('message', (e) => {
    if (e.origin !== 'null' || e.data?.hetu !== 'hello' || !e.ports[0]) return;
    for (const v of views)
      if (v.frame && v.frame.contentWindow === e.source) {
        // Only the first word from a frame is sure to be Hetu's own script's. A page that loaded itself again gets a new frame.
        if (v.greeted === v.frame) {
          v.drop();
          v.flush().then(() => {
            if (views.has(v) && !v.frame) v.open({ force: true });
          });
          continue;
        }
        v.greeted = v.frame;
        keyboard.prove(v.frame, e.ports[1]);
        v.connect(e.ports[0]);
      }
  });
  // Left while a card was still starting, that card didn't hang, unless it was taking long already. An iPad shuts a web app it has
  // put away without a pagehide, so being hidden counts too. Back again, the ones still starting are noted once more.
  const lastTime = makeLastTime();
  const left = () => {
    lastTime.clear();
    for (const v of views) if (!v.silent && !v.late && !v.wait) mark(v.id, false);
  };
  addEventListener('pagehide', left);
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) left();
    else for (const v of views) if (v.frame && !v.up) mark(v.id, true);
    lastTime.note(views);
  });
  setInterval(() => {
    let more = false;
    lastTime.note(views);
    for (const v of views) {
      if (!v.port || !v.root.isConnected || document.hidden) {
        v.missed = 0;
        continue;
      }
      if (!v.silent && ++v.missed > SILENT) more = v.silent = true;
      v.port.postMessage({ ping: true });
    }
    if (more) {
      const still = [...views].filter((v) => v.silent);
      for (const v of still) v.quiet();
      hung(still.map((v) => v.id));
    }
    keepPace(); // another window may have told a card to keep running
  }, BEAT);
  /** Start the cards that don't answer again. All go before any comes back: the process they share ends only with the last one. Of several, those that
   *  never got ready or draw with the graphics card are the likeliest to have done it, so they wait for a press of their own. blamed: false when none of them did it. */
  let restarts = 0;
  const again = () => restart();
  function restart({ blamed = true } = {}) {
    restarts++;
    const all = [...views].filter((v) => v.missed > 0 || (v.frame && !v.port)); // or never got to start, since that process was busy
    for (const v of all) v.drop();
    for (const v of all) {
      const waits = blamed && all.length > 1 && (v.heavy || !v.up);
      if (waits) mark(v.id, true);
      v.open({ force: !waits });
    }
  }

  // Touch and light (signals.js), along the cords of the open board. One in a circle that leads to more than calm cards carries nothing.
  let carrying = null;
  function carriers() {
    const l = layout();
    if (carrying?.of === l.cables && carrying.panes === l.panes)
      return carrying.cords.filter((c) => meets(c.from, c.to));
    const type = new Map(
      l.panes.flatMap((p) =>
        p.app === 'made' || p.app === 'site'
          ? portsOf(p)
              .out.filter((x) => ['touch', 'light'].includes(x.type))
              .map((x) => [`${p.id} ${x.name}`, x.type])
          : [],
      ),
    );
    const still = type.size ? wild(l) : [];
    const cords = l.cables.flatMap((c) => {
      const t = type.get(`${c.from} ${c.out}`);
      return t && !still.includes(c) && inlets(c.to).some((x) => x.name === c.in && x.type === t)
        ? [{ ...c, type: t }]
        : [];
    });
    carrying = { of: l.cables, panes: l.panes, cords };
    return cords.filter((c) => meets(c.from, c.to));
  }
  const give = (id, message) => {
    if (pane(id)?.app === 'homelight') return lit(id, message.light);
    const v = of(id);
    if (!v || !may(v)) return false;
    v.port.postMessage(message);
    return true;
  };
  const signals = makeSignals({ cords: carriers, give });
  // Power (power.js): both ends of a cord hear the other's volts and watts.
  const power = makePower({
    give,
    cords: () =>
      layout().cables.filter(
        (c) =>
          c.out === POWER_OUT &&
          meets(c.from, c.to) &&
          outlet(c.from, c.out)?.type === 'power' &&
          inlets(c.to).some((x) => x.name === c.in && x.type === 'power'),
      ),
  });
  const stopped = (id) => {
    signals.stopped(id);
    power.stopped(id);
  };
  const soundStamp = (v) => (v.stamp ? v.stamp + since(v.made) : ''); // the yes for its sound ends with the one for its code
  const heard = sounds && makeMadeSound(h, { layout, pane, sealed, late, asked: () => waitsSoon(), ...sounds });

  const outlet = (id, name) => portsOf(pane(id)).out.find((p) => p.name === name);
  const inlets = (id) => portsOf(pane(id)).in;
  /** Text has changed somewhere: pass it on, at most five times a second however often a card gives some out. */
  function changedSoon() {
    changing ||= setTimeout(() => {
      changing = 0;
      changed();
    }, 200);
  }
  /** Whether a card of a chain reads this outlet, straight or through notes: then the server needs its text too. */
  function readByAi(id, name) {
    const l = layout(),
      seen = new Set(),
      next = l.cables.filter((c) => c.from === id && c.out === name).map((c) => c.to);
    while (next.length) {
      const at = next.pop(),
        p = pane(at);
      if (!p || seen.has(at)) continue;
      seen.add(at);
      if (STEPS.has(p.app)) return true;
      if (p.app === 'note') next.push(...l.cables.filter((c) => c.from === at).map((c) => c.to));
    }
    return false;
  }

  // ---------- what a card gives out ----------
  /** A card's text, undefined until it's known. */
  const textOf = (id, name) => {
    const o = outs.get(id);
    return o ? (o[name] ?? '') : undefined;
  };
  const read = (id, name) => numbers.get(`${id} ${name}`) ?? null;
  /** Set off the custom cards plugged into a trigger outlet of any card. outlet: only that one. Answers whether there were some. */
  function fire(id, name = null) {
    let any = false;
    for (const c of layout().cables) {
      if (c.from !== id || (name && c.out !== name) || !meets(id, c.to)) continue;
      if (pane(c.to)?.app !== 'made' || inlets(c.to).find((p) => p.name === c.in)?.type !== 'trigger') continue;
      any = true;
      for (const v of views) if (v.id === c.to) v.port?.postMessage({ in: c.in, trigger: true });
    }
    return any;
  }

  const { later, askOf, notYet, waitsSoon, toRun, trustAll, trustWords, agree, startAll } = makeYes({
    call,
    sealed,
    allow,
    fedKey,
    pane,
    settled,
    asked,
    trusted,
    away,
    el,
    views,
    get UNSAVED() {
      return UNSAVED;
    },
  });
  // They pressed Trust, went to confirm it's them on another page, and is back: these are the yeses from before.
  for (const y of trusted?.resumed?.() || []) agree(y.id, y.made, y.version, { how: 't', fed: y.fed });
  const UNSAVED = 'The board isn’t saved yet. Try again in a moment.';

  // ---------- taking back ----------
  /** Hear how often each artifact was taken back. The cards of one that was stop at once, and ask again. */
  function heardBacks(now = {}) {
    for (const v of views) {
      if (!v.version || !v.made || (now[v.made] || 0) === (taken.get(v.made) || 0)) continue;
      if (away(v.id)) {
        v.end();
        continue;
      } // in the background it's over, and it asks when they're back
      ++v.turn;
      v.drop();
      stopped(v.id);
      v.asks = [];
    }
    const were = new Map(taken);
    taken.clear();
    for (const [id, n] of Object.entries(now)) taken.set(id, n);
    for (const v of views)
      if (v.version && v.made && (now[v.made] || 0) !== (were.get(v.made) || 0) && !away(v.id)) v.open();
  }
  // The desk looks for changes only while it's on the screen. A page behind others runs its cards too, so it asks for this alone.
  setInterval(async () => {
    if (document.hidden && [...views].some((v) => v.frame)) {
      const r = await call('/backs');
      if (r.ok) heardBacks(r.backs);
    }
  }, 15_000);

  /** Show a card's own name, or its artifact's again. */
  function setName(id, name) {
    if ((called.get(id) || '') === name) return;
    if (name) called.set(id, name);
    else called.delete(id);
    renamed(id);
  }
  // Custom cards share one thread in most browsers, so one that takes long to start holds up the others. When many open at once, those in view
  // come before the rest, and of each, those that draw with the graphics card come last: getting ready for that can take seconds.
  const TURN = 4000; // ms without any card getting ready, after which nobody is waited for
  let lastUp = 0; // when a card last got ready
  let inView = new Set(),
    looked = -Infinity;
  const place = (v) => {
    // All at once and kept for a moment: measuring after each new page would lay out the whole board every time.
    if (performance.now() - looked > 200) {
      inView = new Set(
        [...views].filter((x) => {
          const r = x.root.getBoundingClientRect?.();
          return !r || (r.width > 0 && r.bottom > 0 && r.right > 0 && r.top < innerHeight && r.left < innerWidth);
        }),
      );
      looked = performance.now();
    }
    return (inView.has(v) ? 0 : 2) + (v.heavy ? 1 : 0);
  };
  /** Comes when no card that goes before this one is still opening, or this opening is over (still() is false). Says whether it waited. */
  async function inTurn(v, still) {
    for (let waited = false; ; waited = true) {
      if (!still()) return waited;
      const mine = place(v),
        now = performance.now();
      if (
        !mine ||
        ![...views].some((x) => x !== v && x.opens && now - Math.max(x.opens, lastUp) < TURN && place(x) < mine)
      )
        return waited;
      await new Promise((go) => setTimeout(go, 50));
    }
  }
  let callsFor = {},
    loadHear = null; // loadHear: who hears each card's figures (watch)
  function view(p) {
    const holder = el('div', { class: 'made-frame' }),
      pic = el('img', {
        class: 'made-photo',
        alt: '',
        hidden: true,
        draggable: 'false',
        onerror: () => {
          pic.hidden = true;
        },
      }),
      asking = el('div', { class: 'made-asks', 'data-asks': '', role: 'status' }),
      ticks = el('div', { class: 'made-asks', 'data-asks': '', role: 'status' }),
      said = el('p', { class: 'made-said', role: 'status' }),
      hint = el('div', { class: 'made-asks', 'data-asks': '', role: 'status' }),
      unlike = el('div', { class: 'made-asks', 'data-asks': '' }),
      strip = el('div', { class: 'made-mod', 'data-asks': '', hidden: true }),
      looks = el('div', { class: 'made-looks', 'data-asks': '', hidden: true }),
      charts = el('div', { class: 'made-looks', 'data-asks': '', hidden: true }),
      ear = el('div', { class: 'made-sound', 'data-asks': '', hidden: true }),
      hears = el('div', { class: 'made-asks', 'data-asks': '', role: 'status' });
    const v = {
      shows: [],
      drawn: [],
      parts: new Map(),
      ticks: [],
      ticked: [],
      kept: new Map(),
      trusts: [],
      id: p.id,
      root: el(
        'div',
        { class: 'made-card' },
        holder,
        ear,
        strip,
        looks,
        charts,
        asking,
        hears,
        ticks,
        hint,
        unlike,
        said,
      ),
      frame: null,
      port: null,
      version: 0,
      given: new Map(),
      keys: new Map(),
      saved: new Map(),
      fired: new Map(),
      lean: false,
      fed: new Set(),
      problem: '',
      turn: 0,
      hosts: [],
      refused: new Set(),
      asks: [],
      busy: 0,
      wait: null,
      missed: 0,
      silent: false,
      trial: null,
      ways: {},
      locked: new Set(),
      now: new Map(),
      beside: new Set(),
    }; // now: the last that came into each inlet. beside: who looks at it with older data (made-port.js). trial: { rev, kind } while the card runs code that isn't saved
    /** The card blocked out until its page has drawn itself, as a card whose part is on its way is (parts.js). It says nothing: a page that's slow has words of its own. */
    const wait = el('div', { class: 'pane-wait over', 'aria-hidden': 'true' }, h.icon(iconFor(p)));
    fill(holder, wait);
    const tell = (text) => fill(holder, el('div', { class: 'gone' }, text));
    /** Tell the server how this version's code went: { problem }, { ran } or { waits }. The agent that made the card hears it from there (src/custom/broken.js). */
    const report = (how) => call(`/cards/${ownId(p.id)}`, 'PUT', { ...how, version: v.version });
    const words = el('span'),
      stands = el('small'),
      why = el('small'),
      askIt = askButton(el, {
        card: p.id,
        say: () => inChat(v.problem),
        words: () => toAgent({ artifact: v.made, version: v.version, problem: v.problem }),
      });
    /** How the call to a Claude for it stands (talks.js), under the problem's words. */
    v.standing = () => {
      const t = CALLS[callsFor[ownId(p.id)]] || '';
      if (stands.textContent !== t) stands.textContent = t;
    };
    const explain = makeWhy({ el, v, id: p.id, why, said, before: askIt, versionsOf });
    const complain = (text) => {
      probe?.problem(p.id, text);
      if (text === v.problem) return;
      if (editor?.id === p.id) editor.panel?.problem(text, !!v.trial);
      v.problem = text;
      if (v.trial) return; // the editor says it
      if (away(p.id)) return void (v.unsaid = true); // said once they're back (back)
      words.textContent = text;
      words.title = text;
      troubled();
      if (!askIt.isConnected) {
        fill(said, el('span', { class: 'called' }, words, why, stands), askIt);
        v.standing();
      }
      const version = v.version;
      clearTimeout(v.reporting);
      v.reporting = setTimeout(() => {
        if (v.version === version) {
          report({ problem: v.problem, seen: placeHere() });
          explain(version);
        }
      }, 1000);
    };

    /** Say that the card stopped answering. Which of them did it can't be told, so the note stays on each for the next time. */
    v.quiet = () => {
      mark(p.id, true);
      const many = [...views].filter((x) => x.silent).length > 1;
      fill(
        asking,
        el(
          'p',
          {},
          many
            ? `The custom cards stopped answering${restarts ? ' again. Reload the page to start them one at a time and find which one does it.' : '. One of them may be running code that never ends. The likeliest ones then wait for a press of their own.'}`
            : 'This card stopped answering. Its code may never end.',
        ),
        el('button', { type: 'button', onclick: again }, many ? 'Start them again' : 'Start it again'),
      );
    };
    /** End it in the background. It starts anew when they're back. */
    v.end = () => {
      v.turn++;
      v.asks = [];
      v.drop();
      v.flush();
      stopped(p.id);
      mark(p.id, false);
      v.stale = true;
      ended(p.id);
    };
    /** Its page is ended for something it does again and again. */
    const halt = (problem, words) => {
      ++v.turn;
      v.drop();
      if (problem && !v.trial) report({ problem });
      if (away(p.id)) return v.end();
      tell(
        el(
          'div',
          {},
          el('p', {}, words),
          iconButton('play', 'Start it', () => v.open({ force: true }), { class: 'icon card-start' }),
        ),
      );
    };
    /** The browser took the graphics card from it. Once can be any card's doing, or a computer that slept. */
    v.lost = () => {
      if (!lostTwice(v)) return;
      mark(p.id, true);
      halt(LOST, 'The browser’s graphics failed twice while this card drew, so it was stopped.');
    };
    /** Its page is out while a key is typed. */
    const pause = () => {
      if (away(p.id)) return v.end();
      ++v.turn;
      v.opens = 0;
      mark(p.id, false);
      v.flush();
      v.drop();
      stopped(p.id);
      tell(PAUSED);
    };
    v.drop = () => {
      heard?.leave(p.id);
      v.port?.close();
      v.port = null;
      v.frame = null;
      fill(holder);
    };
    const alive = (up) => {
      v.missed = 0;
      if (up) v.up = true;
      if (up && v.untried && !v.trial && !v.problem) {
        v.untried = false;
        report({ ran: true });
      }
      if (up || v.silent) mark(p.id, false);
      if (v.silent) {
        v.silent = false;
        v.access();
      }
    };

    /** Open the artifact as it is now. force: even though it didn't finish starting last time. A browser that can't seal it needs their yes to this version (allow), or trust in the agent that wrote it. */
    v.open = async (how) => {
      // Nothing starts while they're on another board: a card that would have to ask, or start anew, ends.
      if (away(p.id)) return v.end();
      v.stale = false;
      const mine = v.turn + 1;
      v.opens = Math.max(1, performance.now());
      try {
        await opening(how);
      } finally {
        if (mine === v.turn && !v.frame) v.opens = 0;
      }
    };
    const { opening } = makeOpening({
      cardSteps,
      roomIs: (x) => took(x),
      call,
      mark,
      lastTime,
      sealed,
      taken,
      since,
      allowed,
      allow,
      fedOf,
      late,
      PAUSED,
      stuck,
      pane,
      ...{ scheme, draws, elsewhere },
      foot,
      trusted,
      el,
      fill,
      iconButton,
      views,
      outs,
      loadSites,
      loadKeys,
      again,
      stopped,
      heard,
      changedSoon,
      waitsSoon,
      startAll,
      setName,
      inTurn,
      sources,
      fedOfAll,
      heldWords,
      reach,
      safeYes,
      unknown,
      overtaken,
      p,
      holder,
      asking,
      said,
      v,
      wait,
      tell,
      report,
      halt,
      pause,
      get editor() {
        return editor;
      },
      get lastUp() {
        return lastUp;
      },
      set lastUp(v) {
        lastUp = v;
      },
      get button() {
        return button;
      },
      get short() {
        return short;
      },
      get waitsSafe() {
        return waitsSafe;
      },
      get askToOpen() {
        return askToOpen;
      },
    });
    const { button, toAccess, short, fits, waitsSafe, askToOpen } = makeQuestion({
      sealed,
      since,
      allowed,
      late,
      UNSEALED,
      SEALS,
      stuck,
      h,
      layout,
      pane,
      see,
      trusted,
      usable,
      el,
      fill,
      iconButton,
      views,
      textOf,
      waitsSoon,
      trustWords,
      agree,
      sources,
      nameOf,
      onward,
      reach,
      safeYes,
      p,
      holder,
      said,
      v,
      report,
      get editor() {
        return editor;
      },
      get sites() {
        return sites;
      },
      get leave() {
        return leave;
      },
    });
    /** Whether it's used as a mod everywhere, on a row of the desk's own: the code can't press it. */
    v.modded = () => {
      if (away(p.id)) return;
      const m = v.mod && v.port ? mods() : null;
      strip.hidden = !m;
      if (!m) return fill(strip);
      const on = strip.contains(document.activeElement);
      fill(strip, ...m.row({ made: v.made, version: v.version, name: v.name, card: p.id }, !!v.trial));
      if (on) strip.querySelector('button').focus({ preventScroll: true });
    };
    /** The look in use in all of Hetu, for a card written for Hetu. Of the names someone gave parts, it's told only those in its own code. */
    v.wear = () => {
      if (v.port && v.part && look) {
        const css = look.css(v.named),
          key = JSON.stringify(css);
        if (key !== v.wears) {
          v.wears = key;
          v.port.postMessage({ look: css });
        }
      }
      v.lookRow?.draw();
      v.redraw();
    };
    /** Whether charts people wrote are in use, for a card written for Hetu, which then asks for each it draws (draws.js). It isn't told which ones. */
    v.redraw = () => {
      if (v.port && v.part && draws) {
        const key = draws.key();
        if (key !== v.drawsBy) {
          v.drawsBy = key;
          v.port.postMessage({ draws: !!key });
        }
      }
      v.chartRow?.draw();
    };
    v.over = () => {
      const now = mods()?.over() || null,
        key = JSON.stringify(now);
      if (v.port && key !== v.overs) {
        v.overs = key;
        v.port.postMessage({ over: now });
      }
    };
    /** The card's colour goes for what's drawn in it too, and the board's for its main button. */
    v.dress = () => {
      if (away(p.id)) return;
      v.port?.postMessage({ scheme: scheme() });
      v.port?.postMessage({
        accent: accent(p.id),
        theme: theme(),
        zooms: zooms(),
        held: !!h.clamping?.().clamped(p.id),
        page: page(),
        hair: hair(),
        menus: true,
      });
      v.wear();
      tellDriven(v);
      if (v.rests) v.port?.postMessage({ rest: true });
      keepPace();
      if (v.root.closest?.('.pane.brief')) v.port?.postMessage({ brief: true });
    };
    makePort({
      h,
      draws,
      opened,
      troubled,
      mods,
      probe,
      away,
      views,
      signals,
      power,
      stopped,
      soundStamp,
      heard,
      may,
      bring,
      loop,
      p,
      charts,
      ear,
      hears,
      v,
      report,
      alive,
      get loadHear() {
        return loadHear;
      },
      get take() {
        return take;
      },
    });

    /** The item it stands for (things.js), when that's known: null for none, also for a card that takes none. Its photo isn't given to the code: it's drawn here, over the place the card keeps for it. */
    v.item = () => {
      if (away(p.id)) return;
      const x = thing(p.id);
      if (v.port && x !== undefined && may(v)) {
        const now = v.trial ? null : x?.item || null,
          key = JSON.stringify(now);
        if (key !== v.gotItem) {
          v.gotItem = key;
          v.port.postMessage({ item: now });
        }
      }
      const at = v.frame && !v.trial && x?.photo ? v.photo : null;
      if (!at) {
        if (pic.parentNode) pic.remove();
        return;
      }
      if (pic.getAttribute('src') !== x.photo) {
        pic.hidden = false;
        pic.src = x.photo;
      }
      Object.assign(pic.style, { left: `${at[0]}px`, top: `${at[1]}px`, width: `${at[2]}px`, height: `${at[3]}px` });
      if (pic.parentNode !== holder) holder.append(pic);
    };
    const { take } = makeHearing({
      h,
      cardSteps,
      look,
      draws,
      up,
      video,
      pinch,
      placed,
      fieldMenu,
      mods,
      probe,
      away,
      views,
      turns,
      outs,
      numbers,
      called,
      watching,
      signals,
      power,
      heard,
      outlet,
      inlets,
      changedSoon,
      textOf,
      setName,
      keepPace,
      may,
      p,
      looks,
      v,
      complain,
      get loadHear() {
        return loadHear;
      },
      get tickHere() {
        return tickHere;
      },
      get answer() {
        return answer;
      },
      get pictures() {
        return pictures;
      },
      get store() {
        return store;
      },
      get ask() {
        return ask;
      },
      get trigger() {
        return trigger;
      },
      get waiting() {
        return waiting;
      },
      get later() {
        return later;
      },
    });
    /** They're back on its board. */
    v.back = () => {
      if (v.stale) {
        v.kept.clear();
        return v.open();
      }
      if (v.drawsBy) v.drawsBy = 'late';
      if (v.unsaid) {
        const text = v.problem;
        v.unsaid = false;
        v.problem = '';
        if (text) complain(text);
      }
      const late = [...v.kept.values()];
      v.kept.clear();
      late.forEach(take);
      v.dress();
      v.over();
      v.item();
      v.access();
      v.offer();
    };

    const { tickHere } = makeShows({
      since,
      late,
      mayTick,
      letTick,
      owner,
      tick,
      pane,
      page,
      el,
      fill,
      waitsSoon,
      may,
      p,
      holder,
      ticks,
      v,
      button,
      get into() {
        return into;
      },
      get answer() {
        return answer;
      },
    });

    const { leave } = makeNeeds({
      since,
      late,
      owner,
      addKey,
      settled,
      see,
      away,
      whole,
      boards,
      el,
      fill,
      ...{ sitesCall, loadSites, keysCall, loadKeys },
      waitsSoon,
      UNSAVED,
      fedOfOne,
      outgrown,
      lookAgain,
      p,
      asking,
      said,
      v,
      button,
      toAccess,
      fits,
      get keys() {
        return keys;
      },
      get plugs() {
        return plugs;
      },
      get sites() {
        return sites;
      },
      get pass() {
        return pass;
      },
    });
    const { answer, pictures, ask, pass, trigger } = makeAsking({
      call,
      owner,
      layout,
      start,
      freeze,
      settled,
      used,
      sent,
      probe,
      away,
      sitesCall,
      loadSites,
      keysCall,
      loadKeys,
      fire,
      outgrown,
      p,
      ...{ said, v, leave, fileOf },
    });
    const { store, took } = makeRoomFor({ call, settled, waitsSoon, UNSAVED, p, v });
    Object.assign(v, { shown: new Set(), held: null, looks: 0, queue: [] });
    /** Start was pressed on the board: what this card said about it isn't so any more. */
    v.started = () => {
      if (said.textContent === WAITS) said.textContent = said.title = v.no = '';
    };
    const { waiting, later } = makeSaved({
      cardSteps,
      mods,
      complain,
      call,
      layout,
      pane,
      away,
      fill,
      stopped,
      heard,
      readByAi,
      textOf,
      versions,
      p,
      holder,
      v,
    });
    const others = { titleOf: (id) => titleOf(id), of: (id) => of(id), versionsOf };
    v.shaped = makeShape({ v, cardSteps, at: () => h.shaping?.()?.of(p.id) ?? null });
    v.fits = makeFits({ el, fill, root: unlike, v, inlets, others, later, away, troubled });
    /** What a look at it with older data needs (card-versions.js), or null unless it runs here: then whatever asks before its code runs has been answered. */
    v.sight = () =>
      !v.port || !v.frame || v.there || v.trial || v.silent || !may(v)
        ? null
        : {
            src: v.frame.getAttribute('src'),
            white: v.frame.classList.contains('white'),
            // An older version of its code, in the same sealed page. Only where no version needs a yes of its own before it runs.
            older: sealed() && !safe.on() ? (n) => v.frame?.getAttribute('src').replace(/\/\d+\?/, `/${n}?`) : null,
            feed: v.alongside,
            state: v.state ?? null,
            // For the card's story (agents/card-story.js): where version n of its code opens, or of an earlier card's (id), in the same sealed page. '' while it needs their yes in a browser that can't seal it, null in safe mode.
            at: (n, id = v.made) =>
              n === v.version && id === v.made
                ? v.frame?.getAttribute('src')
                : safe.on()
                  ? null
                  : sealed() || allowed(id, n) === '1'
                    ? v.frame?.getAttribute('src').replace(/\/[^/]+\/\d+\?/, `/${id}/${n}?`)
                    : '',
            allow: (n, id = v.made) => allow(id, n),
            unsealed: UNSEALED,
            w: v.frame.offsetWidth || pane(p.id)?.w || 320,
            h: v.frame.offsetHeight + hint.offsetHeight || pane(p.id)?.h || 240, // without the strip under it
            scheme: scheme(),
            dress: [
              { scheme: scheme() },
              { accent: accent(p.id), theme: theme(), zooms: false, page: page(), hair: 1 },
            ],
          };
    /** Say that an agent's change to the code waits, unless the editor says it. One press takes it whole, or the editor shows it. It's drawn anew when the change, or what it reaches, is another. */
    v.offer = () => {
      const made = pane(p.id)?.made,
        x = pane(editor?.id)?.made === made ? null : offered.find((o) => o.id === made),
        key = x ? JSON.stringify(x) : '';
      if (key === v.offers) return;
      v.offers = key;
      if (!x) return fill(hint);
      drawOffer(h, hint, x, {
        ...{
          seals: sealed() && !safe.on(),
          edit: () => seeChange(p.id),
          name: (id) => pane(id) && nameOf(id),
        },
        ...{ sets, unsealed: UNSEALED, its: () => nameOf(p.id), answer: (method) => answerTo(x, method) },
        run: () => call(`/${x.id}/tests`, 'POST', { do: 'run', what: 'offer', offer: x.offer }),
        again: () => {
          if (v.offers !== key) return;
          v.offers = null;
          v.offer();
        },
      });
    };
    // Pictures from the cord into its video inlet, one at a time: the next goes once the card is done with the last.
    const copy = (canvas) => {
      const k = Math.min(1, 960 / Math.max(canvas.width, canvas.height));
      return createImageBitmap(canvas, {
        resizeWidth: Math.max(1, Math.round(canvas.width * k)),
        resizeHeight: Math.max(1, Math.round(canvas.height * k)),
      });
    };
    let last = null; // the newest picture, for a look at the card that begins while nothing moves
    /** The newest picture to one who looks at it with older data, once they're done with the one before. */
    v.film = (b) => {
      if (!last || b.busy || !layout().cables.some((c) => c.to === p.id && c.in === 'video')) return;
      b.busy = true;
      copy(last).then(
        (picture) => {
          if (v.beside.has(b)) b.to({ in: 'video', picture }, [picture]);
          else picture.close();
        },
        () => {
          b.busy = false;
        },
      );
    };
    video.tap(
      p.id,
      v.root,
      (canvas) => {
        v.looking = true;
        last = canvas;
        for (const b of v.beside) v.film(b);
        copy(canvas)
          .then((picture) => {
            if (v.port) v.port.postMessage({ in: 'video', picture }, [picture]);
            else v.looking = false;
          })
          .catch(() => {
            v.looking = false;
          });
      },
      {
        ready: () => !v.looking && may(v) && inlets(p.id).some((x) => x.type === 'video'),
        seen: (lit) => {
          v.rests = !lit;
          v.slow = false;
          v.port?.postMessage({ rest: v.rests });
          keepPace();
        },
      },
    );
    for (const old of views)
      if (old.id === p.id) {
        overtaken(old);
        old.port?.close();
        views.delete(old);
      }
    views.add(v);
    v.open();
    v.offer();
    return v.root;
  }

  /** Pass a MIDI card's event on to the custom cards plugged into it, each one as it comes. */
  function midi(id, event) {
    for (const c of layout().cables) {
      if (c.from !== id || c.out !== 'midi' || !meets(id, c.to)) continue;
      for (const v of views) {
        if (v.id !== c.to || !may(v)) continue;
        const cord = `${id} ${c.in}`,
          key = `${event.device} ${event.channel} ${event.note}`;
        if (!v.keys.has(cord)) v.keys.set(cord, { in: c.in, from: id, down: new Map() });
        if (event.kind === 'down') v.keys.get(cord).down.set(key, event);
        else if (event.kind === 'up') v.keys.get(cord).down.delete(key);
        v.port.postMessage({ in: c.in, midi: event });
      }
    }
  }
  // Cards out of sight whose data would stand still: those whose browser holds back their timers (Safari), and those that give data out only while
  // they draw, if a cord takes it. So would one they told to keep running (keeps). The desk's own timer keeps them going (made-frame.js). A data part (src/custom/made-data.js) needs none of this.
  const keeps = (v) => v.rests && !away(v.id) && (modes.on('keeps') || pane(v.id)?.keeps === true);
  const takenUnseen = (v) =>
    v.rests && layout().cables.some((c) => c.from === v.id && outlet(v.id, c.out)?.type !== 'video');
  const paced = (v) => !!v.port && v.root.isConnected && (v.slow || keeps(v) || (!!v.framed && takenUnseen(v)));
  let pacing = 0;
  function keepPace() {
    for (const v of views)
      if (v.port && !v.firstAsked && !v.framed && takenUnseen(v)) v.port.postMessage({ first: (v.firstAsked = true) });
    if (pacing || ![...views].some(paced)) return;
    pacing = setInterval(() => {
      const held = [...views].filter(paced);
      for (const v of held)
        if (may(v)) {
          if (v.slow) v.port.postMessage({ beat: true });
          if (keeps(v)) v.port.postMessage({ frame: true });
          else if (v.framed) v.port.postMessage({ keepUp: true });
        }
      if (!held.length) {
        clearInterval(pacing);
        pacing = 0;
      }
    }, 33);
  }
  /** The card shows only its essentials now, or all of it again: its page hides the same as the desk's own cards do (card.css). */
  /** What the cards here last gave out, and what they saved, brought to the server now. */
  const keepTexts = async () => {
    await Promise.all(
      [...views].map((v) => {
        v.keepOuts(true);
        return v.flush();
      }),
    );
  };
  function brief(id) {
    for (const v of views) if (v.id === id) v.port?.postMessage({ brief: !!v.root.closest('.pane.brief') });
  }
  /** Have a card draw its next picture, for a card that takes its video: out of sight it draws none by itself. */
  function nudge(id) {
    for (const v of views) if (v.id === id && may(v)) v.port.postMessage({ frame: true });
  }
  /** Keys that were down when their cord was unplugged come up, so no note hangs. */
  function letGo(v) {
    for (const [cord, k] of v.keys) {
      if (layout().cables.some((c) => c.from === k.from && c.out === 'midi' && c.to === v.id && c.in === k.in))
        continue;
      v.keys.delete(cord);
      for (const e of k.down.values())
        v.port?.postMessage({
          in: k.in,
          midi: { kind: 'up', channel: e.channel, note: e.note, value: 0, raw: [], device: e.device, at: Date.now() },
        });
    }
  }

  const { sources, fedOfAll, fedOfOne, listed, heldWords, nameOf, onward, reach, safeYes, outgrown, unknown, may } =
    makeReach({
      sealed,
      since,
      boards,
      pane,
      thing,
      nameFor,
      whole,
      get titleOf() {
        return titleOf;
      },
    });
  let into = () => [],
    titleOf = () => '';
  const { bring, flow, loop, use, tellDriven } = makeComing({
    h,
    layout,
    pane,
    ...{ numberInto, endsInto },
    ...{ pictureOf, fileOf },
    settled,
    away,
    cut,
    meets,
    views,
    watching,
    signals,
    power,
    stopped,
    heard,
    inlets,
    textOf,
    read,
    keepPace,
    letGo,
    may,
    of: (...a) => of(...a),
    get looping() {
      return looping;
    },
    set looping(v) {
      looping = v;
    },
    get carrying() {
      return carrying;
    },
    set carrying(v) {
      carrying = v;
    },
    get into() {
      return into;
    },
    set into(v) {
      into = v;
    },
    get titleOf() {
      return titleOf;
    },
    set titleOf(v) {
      titleOf = v;
    },
  });

  const of = (id) => [...views].find((v) => v.id === id);
  /** A card that was still starting when something newer took its place didn't hang, so the newer one needs no press of Start. */
  const overtaken = (v) => {
    if (v.frame && !v.late && !v.silent) mark(v.id, false);
  };
  /** Artifacts' versions as the server has them now: open again those that changed. */
  function versions(now, only = null) {
    for (const v of views) {
      const made = pane(v.id)?.made,
        is = now[made];
      if (only && made !== only) continue;
      if (away(v.id)) {
        if (!is) v.end();
        else v.stale ||= v.version !== is;
        continue;
      } // new code waits until they're back
      if (v.version && made && is !== v.version) {
        if (v.trial) v.version = is;
        else withNewCode(v.id, () => v.open());
      }
    }
  }
  /** What cards saved was replaced from outside their code, here or on another page: { card: how often }. */
  function turned(now) {
    for (const v of [...views]) v.replaced(now[ownId(v.id)] || 0);
  }
  /** For a card's Versions window: what the server says of its older saves, going back to one, and deleting one. */
  const older = {
    call: (id, path, method) => call(`/cards/${ownId(id)}/saved${path}`, method),
    readers: (id, body) => call(`/cards/${ownId(id)}/readers`, body ? 'PUT' : 'GET', body),
    look: (id) => of(id)?.sight() ?? null,
    story: (id) => call(`/${pane(id)?.made}/story`),
    goBack: async (id, n, code) => (await of(id)?.goBack(n, code)) ?? { error: 'That card isn’t here any more.' },
  };
  /** Save what these cards have by now. */
  const kept = (ids) => Promise.all(ids.map((id) => of(id)?.flush()));
  /** Let the server give these cards other data (go), while their code is stopped, and start them again with it. Answers what go does, or { error }. */
  async function replacing(ids, go) {
    if (ids.some((id) => of(id)?.trial))
      return { error: 'The code of one of these is being edited just now. Close the editor first.' };
    const again = await Promise.all(ids.map((id) => of(id)?.rest()));
    try {
      return await go();
    } finally {
      for (const start of again) start?.();
    }
  }
  /** Take the change that waits, or turn it down: from the card, or its chat (talks.js). x: as in offered. */
  async function answerTo(x, method) {
    const r = await call(`/${x.id}/offer`, method, { offer: x.offer, reach: x.reach });
    if (r.ok) {
      offers(offered.filter((o) => o.id !== x.id));
      if (r.version) versions({ [x.id]: r.version }, x.id);
    }
    return r;
  }
  /** The change that waits on a card's code, { offer, says, whole, … }, or null. */
  const offerOn = (id) => offerFor(offered, pane(id)?.made);
  /** Show it: in the editor, or beside Hetu's own card when it joins the two (basics/comparing.js). */
  const seeChange = (id) => (offerOn(id)?.joins ? openCompare(id) : edit(id));
  /** The artifacts for which a change to the code waits. */
  function offers(ids = []) {
    offered = ids;
    for (const v of views) v.offer();
    troubled(); // the version in use may fail its tests
  }
  /** Only these panes are still on the open board. */
  /** What a card stands for is known now, or has changed. */
  const itemOf = (id) => {
    for (const v of views) if (v.id === id) v.item();
  };
  const dressAll = () => {
      for (const v of views) v.dress();
    },
    redraw = () => {
      for (const v of views) v.redraw();
    };
  const dress = (id) => {
    for (const v of views) if (v.id === id) v.dress();
  };
  h.clamping?.().hear(dressAll);
  /** Whether a card's code runs, with nothing asked and nothing tried in it: then it can go on in the background. */
  const goes = (id) => {
    const v = of(id);
    return !!v?.port && !v.wait && !v.trial && !v.silent && !(v.lean && !v.trusts.length);
  };
  /** They're back on the board of these cards: what waited meanwhile goes on. */
  function back(ids) {
    for (const v of [...views]) if (ids.has(v.id)) v.back();
    where();
  }
  /** The trusts there are now, by id. In the background a card that opened by one that has ended is stopped. */
  function trusts(ids) {
    for (const v of [...views]) {
      v.trusts = v.trusts.filter((x) => ids.includes(x));
      if (away(v.id) && v.lean && !v.trusts.length) v.end();
    }
  }
  function keep(ids) {
    if (editor && !ids.has(editor.id)) {
      const { panel } = editor;
      if (panel?.end()) unkept(panel.name);
    }
    for (const v of views)
      if (!ids.has(v.id)) {
        heard?.leave(v.id);
        v.port?.close();
        v.flush();
        if (!v.wait) mark(v.id, false);
        views.delete(v);
        stopped(v.id);
      }
    waitsSoon();
  }
  /** Look again at what a card may ask: one that waits in safe mode only says it. */
  const lookAgain = () => {
    for (const v of views)
      if (v.hosts.length) {
        if (v.wait?.kind === 'safe') v.asksAgain();
        else v.access();
      }
  };
  /** The sites cards may ask are others now. */
  async function sitesChanged() {
    if (![...views].some((v) => v.hosts.length) || !(await loadSites())) return;
    lookAgain();
  }
  /** Keys were added or removed, or a card stopped from using one. */
  /** Whose code a card runs, for its Key card: null until it has come. */
  const codeOf = (id) => {
    const v = of(id);
    return v?.stamp && !v.trial ? { ...v.whose, hosts: v.hosts, stamp: v.stamp } : null;
  };
  async function keysChanged() {
    if ([...views].some((v) => v.hosts.length) && (await loadKeys())) lookAgain();
  }
  const flush = () => Promise.all([...views].map((v) => v.flush()));
  const { edit, shut } = makeMadeEdit({
    call,
    allowed,
    allow,
    h,
    owner,
    pane,
    editing,
    addExample,
    ready,
    views,
    of,
    offers,
    pack,
    get editor() {
      return editor;
    },
    set editor(v) {
      editor = v;
    },
    get offered() {
      return offered;
    },
  });
  /** A card from the docs, made as a new artifact. Answers { ok, made, width, height } or { error }. */
  const example = (page, n) => call('/example', 'POST', { page, n });
  const remove = (id) => call(`/${id}`, 'DELETE');
  /** An artifact's how-to, or with change, { text, was }, a new one. */
  const howto = (id, change = null) => call(`/${id}/howto`, change ? 'PUT' : 'GET', change || undefined);
  /** Send something long. Compressed, since only so much fits in a request. */
  async function pack(path, body) {
    try {
      const r = await api(`/desk/api/made${path}`, {
        method: 'PUT',
        headers: { 'content-type': 'application/gzip' },
        body: await new Response(
          new Blob([JSON.stringify(body)]).stream().pipeThrough(new CompressionStream('gzip')),
        ).blob(),
      });
      return {
        ok: r.ok,
        status: r.status,
        ...(r.ok ? {} : { error: 'That didn’t work. Try again in a moment.' }),
        ...(await r.json().catch(() => ({}))),
      };
    } catch {
      return { ok: false, status: 0, error: 'You seem to be offline.' };
    }
  }
  /** Keep pasted code as a new artifact. Answers { ok, made } or { error }. Compressed, since only so much fits in a request. */
  async function paste(code, name) {
    const body = await new Response(new Blob([code]).stream().pipeThrough(new CompressionStream('gzip'))).blob();
    try {
      const r = await fetch(`/desk/api/made/paste?name=${encodeURIComponent(name)}`, {
        method: 'POST',
        headers: { 'content-type': 'application/gzip' },
        body,
      });
      return { ok: r.ok, ...(await r.json().catch(() => ({}))) };
    } catch {
      return { ok: false, error: 'You seem to be offline.' };
    }
  }
  /** Code out of a link (links.js). Without a name: { ok, known }, the custom card of theirs that has this very code, if any. With one: { ok, made }, that card's or a
   *  new one, whose code waits until they let it run. */
  async function linked(code, name = null) {
    const body = await new Response(new Blob([code]).stream().pipeThrough(new CompressionStream('gzip'))).blob();
    try {
      const r = await fetch(`/desk/api/made/linked${name === null ? '' : `?name=${encodeURIComponent(name)}`}`, {
        method: 'POST',
        headers: { 'content-type': 'application/gzip' },
        body,
      });
      return { ok: r.ok, ...(await r.json().catch(() => ({}))) };
    } catch {
      return { ok: false, error: 'You seem to be offline.' };
    }
  }
  /** After a test whose code never ended (tryout.js): start the cards it stopped, since Chrome runs them all in one process. */
  const heal = () => {
    if ([...views].some((v) => v.port && v.missed > 1)) restart({ blamed: false });
  };
  /** A card's controls as its code says, or null while that isn't known. */
  const controls = (id) => of(id)?.controls || null;
  /** For a folder's front (front.js): its text fields, whether its code runs, what a control is at (null when its code doesn't say), and turning
   *  one by hand. Without a value it's pressed. */
  const fields = (id) => of(id)?.fields || [],
    runs = (id) => {
      const v = of(id);
      return !!v && may(v);
    },
    valueOf = (id, name) => of(id)?.values?.get(name);
  function turn(id, name, value) {
    const v = of(id);
    if (!v || !may(v) || v.held?.has(name.slice(3))) return;
    if (value !== undefined) v.values?.set(name, value);
    v.byHand = performance.now();
    v.port.postMessage({ hand: name.slice(3), ...(value === undefined ? {} : { value }) });
  }
  /** Where they are, by name, from the top left of its frame: { frame, places }. */
  const places = (id) => {
    const v = of(id);
    return v?.frame && v.places ? { frame: v.frame, places: v.places } : null;
  };
  /** What a card's code says it draws or shows (hetu.display): [{ name, label }], and where, as places does. */
  const displays = (id) => of(id)?.displays || [],
    displayPlaces = (id) => {
      const v = of(id);
      return v?.frame && v.showing ? { frame: v.frame, places: v.showing } : null;
    };
  /** Ask every card where its controls and displays are now, as when a cord is pulled. */
  const where = () => {
    for (const v of views)
      if (v.controls?.length || v.fields?.length || v.displays?.length) v.port?.postMessage({ where: true });
  };
  /** Which mods are in use has changed (mods.js). */
  const modsChanged = () => {
    for (const v of views) {
      v.modded();
      v.over();
    }
  };
  const said = noticesOf(views, { away, titleOf: (id) => titleOf(id), madeOf: (id) => of(id)?.made });
  /** For developer mode (devtools.js): what a card keeps and whether it runs; its frames, told each second to hear until that's null; and emptying what it keeps. */
  const inspect = (id) => {
    const v = of(id);
    return v
      ? {
          state: v.whole ?? null,
          runs: !!v.port,
          silent: !!v.silent,
          rests: !!v.rests && !keeps(v),
          trial: !!v.trial,
          held: v.held?.size ?? null,
          room: v.room,
        }
      : null;
  };
  function gauge(id, hear) {
    const v = of(id);
    if (!v || !!v.gauge === !!hear) {
      if (v) v.gauge = hear;
      return;
    }
    v.gauge = hear;
    if (!loadHear) v.port?.postMessage({ gauge: !!hear });
  }
  /** The same figures of every custom card, for the whole board's (boardload.js): hear(card, figures), until that's null. */
  function watch(hear) {
    const was = loadHear;
    loadHear = hear;
    if (!was !== !hear) for (const v of views) if (!v.gauge) v.port?.postMessage({ gauge: !!hear });
  }
  /** How much a card uses of the storage it was given, in words, or ''. */
  const stored = (id) => {
    const v = of(id);
    return v?.room.most ? `Stores ${v.roomSays()}` : '';
  };
  const { count, accessOf, notNow } = makeMadeAccess({
    call,
    sealed,
    taken,
    since,
    allowed,
    UNSEALED,
    SEALS,
    ticksIn,
    noTick,
    boards,
    pane,
    draws,
    nameFor,
    away,
    views,
    sitesCall,
    loadSites,
    keysCall,
    loadKeys,
    soundStamp,
    heard,
    later,
    askOf,
    notYet,
    waitsSoon,
    heardBacks,
    sources,
    fedOfOne,
    listed,
    heldWords,
    nameOf,
    of,
    lookAgain,
    get keys() {
      return keys;
    },
    get plugs() {
      return plugs;
    },
    get sites() {
      return sites;
    },
  });
  /** all: { card: how the call for its problem stands }. */
  const calls = (all) => {
    callsFor = all;
    for (const v of views) v.standing();
  };
  /** A picture of a card as it is now, drawn by its own page (frozen.js), or '' when it doesn't run. Whoever asks doesn't wait for ever. */
  let stills = 0;
  function still(id, look, how) {
    const v = of(id);
    if (!v?.port || v.wait || v.silent || !v.up) return '';
    const n = ++stills;
    v.stills ||= new Map();
    return new Promise((done) => {
      v.stills.set(n, (x) => {
        v.stills.delete(n);
        done(x);
      });
      v.port.postMessage({ still: { n, look, ...how } });
    });
  }
  return {
    still,
    visit: (id, how) => of(id)?.visit(how) ?? null,
    pace: keepPace,
    redraw,
    turned,
    older,
    keepTexts,
    goBack: older.goBack,
    kept,
    putBack: async (id, how) => (await of(id)?.putBack(how)) ?? { error: 'Open the card first.' },
    replacing,
    count,
    accessOf,
    access: { toRun, start: startAll, trust: trustAll, notNow },
    heardBacks,
    calls,
    goes,
    back,
    trusts,
    listens: (id) => !!heard?.listens(id),
    hears: () => !!heard?.hears(),
    signedOut: () => heard?.signedOut(),
    untrusted: () => heard?.untrusted((id) => !!of(id)?.lean),
    versionOn: (id) => of(id)?.version || 0,
    lacks: async (id) => (await of(id)?.lacks()) ?? null,
    sized: (id, w, h) => of(id)?.sized(w, h),
    open: async (id) => {
      const r = await call(`/cards/${ownId(id)}`);
      return !!r.ok && !r.closed;
    },
    inspect,
    gauge,
    watch,
    stored,
    forget: async (id) => (await of(id)?.forget()) ?? { error: 'That card isn’t here any more.' },
    clear: (id) => of(id)?.clear() ?? 'That card isn’t here any more.',
    held: async (id) => {
      await of(id)?.look();
    },
    modsChanged,
    shapeItem: (p) => h.shaping?.()?.item(p) ?? null,
    /** Another shape of screen may be on show (cards/shaping.js). */
    shapeTurned: () => {
      for (const v of views) v.shaped.turn();
    },
    ...said,
    controls,
    displays,
    displayPlaces,
    fields,
    runs,
    valueOf,
    turn,
    places,
    glide: (id, moved) => of(id)?.port?.postMessage({ glide: moved }),
    where,
    sealed,
    heal,
    started: () => {
      for (const v of views) v.started();
    },
    use,
    view,
    called: (id) => called.get(id) || '',
    viewOf: of,
    dress,
    dressAll,
    itemOf,
    flow,
    fire,
    touched: signals.send,
    midi,
    nudge,
    brief,
    read,
    textOf,
    versions,
    keep,
    flush,
    remove,
    howto,
    paste,
    linked,
    example,
    keysChanged,
    sitesChanged,
    codeOf,
    reload: (id) => of(id)?.open({ force: true }),
    edit,
    shut,
    offers,
    offerOn,
    seeChange,
    answerTo,
    tests: (made, body) => call(`/${made}/tests`, body ? 'POST' : 'GET', body),
    given: (id) => [...(of(id)?.now.values() || [])],
    unsealed: UNSEALED,
    views: () => views,
  };
}
