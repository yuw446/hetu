/**
 * What comes in on an answer, a piece at a time, until it's over or signal goes off, which hangs up at once. fetch's own signal
 * isn't enough: once the answer has begun, Node can lose track of it, and a call that should have ended then waits for ever.
 */
export async function* chunks(r, signal) {
  const reader = r.body.getReader(),
    hangUp = () => reader.cancel().catch(() => {});
  if (signal.aborted) hangUp();
  else signal.addEventListener('abort', hangUp, { once: true });
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      yield value;
    }
  } finally {
    signal.removeEventListener('abort', hangUp);
    hangUp();
  }
  if (signal.aborted) throw signal.reason;
}
