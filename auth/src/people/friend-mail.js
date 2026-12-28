// The emails for a friend who's shown cards live (friends/shows.js): their link, and their code. They're sent at once, and their words aren't kept, since they let someone in.
const DAY = 24 * 3600_000,
  PER_DAY = 40; // a count of their own, so that they never use up the invitations'

/** kit: what mail.js has: q, now, put, may(address), stopUrl, foot, hand(email): give it to the service. Answers friend(email, subject, text): '' or why it wasn't sent. */
export const makeFriendMail =
  ({ q, now, put, may, stopUrl, foot, hand }) =>
  async (email, subject, text) => {
    const to = String(email).toLowerCase();
    if (!may(to)) return 'They asked for no email from Hetu.';
    if (q.madeKind.get(now() - DAY, 'friend').n >= PER_DAY) return 'Hetu has sent as many of these as it may today.';
    const id = put('friend', { email: to, state: 'sending' }).lastInsertRowid,
      stop = stopUrl(q.get.get(id).code),
      out = await hand({ to, subject, text: text + foot(stop), stop }),
      sent = out.state === 'sent';
    q.done.run(sent ? 'sent' : 'failed', out.state === 'refused' ? 1 : 0, out.why || '', id);
    return sent ? '' : 'The email couldn’t be sent.';
  };
