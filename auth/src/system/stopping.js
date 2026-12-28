// Ending without cutting anyone off. An update stops each of Hetu's programs with SIGTERM and starts the new one. Without this, Node as a container's first program
// doesn't hear that signal: it's killed ten seconds later, in the middle of whatever it's doing.
//
// It goes on answering, new requests too, and ends at a moment when nothing is under way. So the time without an answer is only as long as the new one takes to start.
// The same file is in src/, auth/src/system/ and pieces/src/, since each program is built from a folder of its own; test/through-updates.test.js holds them together.

/** busy(): whether other work is still to end first. most: the longest that all of it is waited for. The container's stop_grace_period has to be longer.
 *  A response that is being sent already (a line that stays open, a large file) is waited for `sending` ms. ending(): called once, at the signal. */
export function stopsWell(
  server,
  {
    busy = () => false,
    ending = () => {},
    most = 50_000,
    sending = 5000,
    quit = () => process.exit(0),
    signals = process,
  } = {},
) {
  const open = new Set();
  server.on('request', (_, res) => {
    open.add(res);
    res.on('close', () => open.delete(res));
  });
  signals.once('SIGTERM', () => {
    const began = Date.now();
    ending();
    const look = () => {
      const past = Date.now() - began,
        waits = [...open].some((res) => !res.headersSent || past < sending) || busy();
      if (waits && past < most) return;
      clearInterval(timer);
      quit();
    };
    const timer = setInterval(look, 20);
    look();
  });
}
