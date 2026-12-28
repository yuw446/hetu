// Whether a board keeps up while they drag something on it, moves the view or zooms. A board can be fine at rest and choppy only then, which looking now and
// then misses (boardload.js), so each move is watched from its start to its end, for an owner, and one that was choppy twice makes a line (slow.js).
// Watching must cost the move nothing: one time read a frame, and nothing at rest. What the frames went to is asked of the browser, which counts it anyway.

export const LIMITS = {
  late: 40, // ms: a frame longer than this is seen as a hitch. An iPad saving power gives 30 frames a second, 33 ms each, which is no fault of a board
  share: 0.5, // of a move spent in such frames, for it to be choppy
  enough: 1500, // ms of moves of one kind before they're judged
};
const REST = 120, // ms without a sign of the hand, after which a frame is no longer part of the move
  OVER = 300, // ms without one that end it
  AWAY = 4000, // ms: a gap like this is a page put away
  SETTLE = 12_000; // ms in which a board that was just opened is still starting

/** The frames of one move. sign(): the hand moved. frame(now): a frame came. Times in ms. */
export function makeTally(now) {
  let before = now,
    last = now;
  const t = { ms: 0, seen: 0, late: 0, longest: 0 }; // seen: each frame's length times itself
  return {
    t,
    sign(at) {
      last = at;
    },
    /** False once the move is over, null when the page was put away, so that nothing of it counts. */
    frame(at) {
      const took = at - before;
      if (took > AWAY) return null;
      if (last >= before - REST) {
        t.ms += took;
        t.seen += took * took;
        if (took > LIMITS.late) t.late += took;
        t.longest = Math.max(t.longest, took);
      }
      before = at;
      return at - last < OVER;
    },
  };
}
/**
 * What a move has been until now, by what it did to the camera: 'zoom', 'pan', or '' while the view stands still. was: what this said at the frame before,
 * since a view that comes back to where it began was moved all the same.
 */
export function kindOf(from, to, was = '') {
  if (!to || was === 'zoom') return was;
  if (Math.abs(from.scale - to.scale) > 1e-6) return 'zoom';
  return was || (Math.hypot(from.x - to.x, from.y - to.y) > 1 ? 'pan' : '');
}
/** What the browser says of long frames ('long-animation-frame', over 50 ms, Chromium only): { layout, code }, ms of styles, layout and painting, and of this page's code. */
export function costOf(entries) {
  let layout = 0,
    code = 0;
  for (const e of entries) {
    const forced = e.scripts.reduce((n, s) => n + (s.forcedStyleAndLayoutDuration || 0), 0); // code that asks for a size makes the layout happen there
    if (e.styleAndLayoutStart) layout += e.startTime + e.duration - e.styleAndLayoutStart;
    layout += forced;
    code += e.scripts.reduce((n, s) => n + s.duration, 0) - forced;
  }
  return { layout, code };
}
/** Moves of one kind, added up: null while there's too little to say, or what they were like, in ms a second. */
export function judge(sum) {
  if (sum.ms < LIMITS.enough) return null;
  const per = (n) => Math.min(1000, (n * 1000) / sum.ms);
  return {
    choppy: sum.late / sum.ms >= LIMITS.share,
    fps: (sum.ms * 1000) / sum.seen, // by the time each frame stayed: a few quick ones between long ones don't make it smooth
    longest: sum.longest,
    late: per(sum.late),
    layout: sum.told ? per(sum.layout) : null,
    code: sum.told ? per(sum.code) : null,
  };
}

/**
 * desk: { logs(): slow times are kept, board(): { id } or null, camera(): the open board's { x, y, scale }, opened(): when it was opened }. look(): measure the cards
 * from now on, for a few seconds. keep(doing, what judge says): make a line of it. raf: the browser's own, not one that's being timed.
 */
export function watchMoves(desk, look, keep, raf = window.requestAnimationFrame.bind(window)) {
  const tells = globalThis.PerformanceObserver?.supportedEntryTypes?.includes('long-animation-frame');
  let move = null,
    board = '',
    sums = {},
    twice = {};
  const held = () => document.body.classList.contains('dragging');
  function begin() {
    const now = performance.now(),
      id = desk.board()?.id || '';
    if (id !== board) {
      board = id;
      sums = {};
      twice = {};
    }
    if (!id || !desk.logs() || now - desk.opened() < SETTLE) return;
    const mine = (move = {
      tally: makeTally(now),
      from: { ...desk.camera() },
      held: held(),
      did: '',
      long: [],
      eye: null,
    });
    if (tells) {
      mine.eye = new PerformanceObserver((l) => mine.long.push(...l.getEntries()));
      mine.eye.observe({ type: 'long-animation-frame' });
    }
    if (Object.keys(twice).length) look(); // it was choppy before, so now the cards' part is wanted too
    raf(frame);
  }
  function frame() {
    const on = document.hidden ? null : move.tally.frame(performance.now());
    move.did = kindOf(move.from, desk.camera(), move.did);
    if (on) return void raf(frame);
    const { tally, held, did, long, eye } = move;
    move = null;
    if (eye) {
      long.push(...eye.takeRecords());
      eye.disconnect();
    }
    if (on === null || desk.board()?.id !== board) return;
    const doing = did || (held ? 'drag' : ''); // neither: a slider, text, or a card that scrolls
    if (doing) add(doing, { ...tally.t, ...costOf(long) });
  }
  function add(doing, t) {
    const s = (sums[doing] ||= { ms: 0, seen: 0, late: 0, longest: 0, layout: 0, code: 0, told: !!tells });
    for (const k of ['ms', 'seen', 'late', 'layout', 'code']) s[k] += t[k];
    s.longest = Math.max(s.longest, t.longest);
    const r = judge(s);
    if (!r) return;
    delete sums[doing];
    if (!r.choppy) return void delete twice[doing];
    if (!twice[doing]) return void (twice[doing] = true); // once could be another program's doing
    delete twice[doing];
    keep(doing, r);
  }
  /** The mouse going over the board with nothing pressed isn't a move. What's pressed inside a custom card isn't seen here. */
  const sign = (e) => {
    if (e.type !== 'wheel' && !e.buttons) return;
    if (!move) begin();
    if (!move) return;
    move.held ||= held();
    move.tally.sign(performance.now());
  };
  for (const type of ['pointermove', 'wheel']) addEventListener(type, sign, { capture: true, passive: true });
}
