// What ends for one AI when Fran pauses it or it's disconnected: every question it asked, every yes it has, and what it has under way.
//
// A new kind of any of these gets a line here. Each stop runs even when the one before it throws. "Stop everything" has a list of its own (halt.js).
const ENDINGS = {
  uses: ({ uses }, e, conn) => uses?.stopFor(e, conn),
  harmless: ({ harmless }, e, conn) => harmless?.stopFor(e, conn),
  farTools: ({ farTools }, e, conn) => farTools?.stopFor(e, conn),
  apps: ({ apps }, e, conn) => apps?.stopFor(e, conn),
  tour: ({ tour }, e, conn) => tour?.stopFor(e, conn),
  looks: ({ looks }, e, conn) => looks?.stopFor(e, conn),
  outs: ({ outs }, e, conn) => outs?.stopFor(e, conn),
  asked: ({ auth }, e, conn) => auth.asked.stopFor(e, conn),
  more: ({ more }, e, conn) => more.stopFor(e, conn),
  sent: ({ sent }, e, conn) => sent.stopFor(e, conn),
  asks: ({ asks }, e, conn) => asks.stopFor(e, conn),
  boardGate: ({ boardGate }, e, conn) => boardGate?.stopFor(e, conn),
  trust: ({ trust }, e, conn, why) => trust.endFor(e, conn, why),
  clips: ({ shots }, e, conn, why) => shots?.shut(e, conn, why),
};

/** hetu: what has them, by those names. why: 'paused' or 'disconnected', for the trail. */
export function endFor(hetu, email, conn, why) {
  for (const [what, end] of Object.entries(ENDINGS))
    try {
      end(hetu, email, conn, why);
    } catch (err) {
      console.error(`ending ${what}:`, String(err?.message || err)); // the others still end
    }
}

/** Does what may disconnect AIs, and then ends all that those had which are gone. */
export function endGone(hetu, email, go) {
  const { auth } = hetu,
    had = (email ? auth.profiles.together(email) : []).flatMap((e) => auth.connections(e).map((c) => [e, c.conn])), // those of their Work too
    out = go();
  for (const [e, conn] of had) if (auth.connected(e, conn) === null) endFor(hetu, e, conn, 'disconnected');
  return out;
}
