// The open pages of a board that's shown to friends. Each update is made once and the same bytes go to everybody. A page on a slow connection isn't written to until it
// has read what it got: nothing piles up for it, and then it gets the newest state in one piece. One that reads nothing for 30 seconds is let go.
const STUCK = 30_000,
  BEAT = 20_000;
const packed = (x) => Buffer.from(`data: ${JSON.stringify(x)}\n\n`);

/** whole(): all there is to know now, for a page that just came or fell behind. */
export function makeStreams({ whole, now = Date.now }) {
  const all = new Set();
  const write = (s, bytes) => {
    if (!s.res.write(bytes)) s.since ||= now();
  };
  function add(res, guest, gone = () => {}) {
    const s = { res, guest, since: 0, missed: false };
    all.add(s);
    res.on('error', () => {});
    res.on('drain', () => {
      s.since = 0;
      if (!s.missed) return;
      s.missed = false;
      write(s, packed(whole()));
    });
    res.on('close', () => {
      all.delete(s);
      gone();
    });
    write(s, packed(whole()));
    s.beat = now();
  }
  function send(x) {
    if (!all.size) return;
    const bytes = packed(x);
    for (const s of all) {
      if (s.since) s.missed = true;
      else write(s, bytes);
    }
  }
  /** A word for some of them only. One that's behind misses it: it's about what they just pressed, and not part of what's shown. Answers how many got it. */
  function tell(which, x) {
    const those = [...all].filter((s) => !s.since && which(s.guest));
    for (const s of those) write(s, packed(x));
    return those.length;
  }
  /** Close the pages of these guests, or all. last: a word for them first. */
  function end(which = () => true, last = null) {
    for (const s of [...all].filter((x) => which(x.guest))) {
      all.delete(s);
      if (last && !s.since) s.res.end(packed(last));
      else s.res.destroy();
    }
  }
  function tick() {
    for (const s of [...all]) {
      if (s.since && now() - s.since > STUCK) {
        all.delete(s);
        s.res.destroy();
      } else if (!s.since && now() - s.beat > BEAT) {
        s.beat = now();
        write(s, Buffer.from(':\n\n'));
      }
    }
  }
  return {
    add,
    send,
    tell,
    end,
    tick,
    count: (which = () => true) => [...all].filter((s) => which(s.guest)).length,
    guests: () => new Set([...all].map((s) => s.guest)),
  };
}
