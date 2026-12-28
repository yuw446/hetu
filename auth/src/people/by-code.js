// Invite codes (codes.js) with what the rest of the sign-in knows: who may share what, the log, the email and the pages.
import { makeCodes, LASTS } from './codes.js';
import { makeCodePages } from './codes-pages.js';

/** own: the name an invitation to Hetu itself is kept under. shareable: the names of the apps. may(by, name): may they share that one? */
export function makeByCode({
  db,
  secret,
  now,
  base,
  owner,
  own,
  limit,
  sharing,
  trail,
  withMail,
  page,
  esc,
  sessionEmail,
  maySignIn,
  appLabel,
  shareable,
  may,
}) {
  const codes = makeCodes({
    db,
    secret,
    now,
    may,
    isOwner: sharing.isOwner,
    blocked: sharing.blocked,
    signedUp: maySignIn,
    room: () => limit - sharing.tree().filter((m) => m.app === own).length,
    admit(by, email, apps, code) {
      trail.act({ do: 'came-by-code', who: by, whom: email, app: apps.join(','), code }, 'grant');
      sharing.admit(by, email, own, apps);
    },
    told({ email, waits, code }) {
      if (waits) trail.tell({ do: 'waits-by-code', whom: email, code }, 'grant');
      withMail('invite code', (m) =>
        m.alert({ kind: waits ? 'code-waits' : 'code-used', email, page: `${base}/codes/${code}` }),
      );
    },
  });
  const pages = makeCodePages({ page, esc, label: appLabel, base, now });
  /** What the confirm page says of one of these. */
  const says = (route, f) =>
    route === '/codes'
      ? [
          `You’re making a code that invites ${f.most === '1' ? '1 person' : `${f.most} people`} to ${pages.toWhat(f.apps.split(',').filter(Boolean))}. It works for ${LASTS[f.lasts][1]}.`,
          codes.read(owner, f).straight
            ? 'Whoever uses it first is let straight in.'
            : 'You say yes to each person who uses it.',
        ]
      : route === '/codes/show'
        ? ['You’re showing an invite code.']
        : [`You’re letting ${f.email} into ${pages.toWhat(f.app.split(',').filter(Boolean))}.`];
  /** Once it passed the check: { status, message } or { status, go }. */
  function make(req, f) {
    const out = codes.create(sessionEmail(req), f);
    if (!out.ok) return { status: 400, message: out.why };
    trail.tell({ do: 'code-made', who: sessionEmail(req), code: out.id }, 'grant');
    return show(req, out);
  }
  function show(req, { id }) {
    const email = sessionEmail(req),
      letters = codes.reveal(email, id);
    return letters
      ? { status: 200, code: codes.get(email, id), letters }
      : { status: 404, message: 'That code doesn’t work any more.' };
  }
  function allow(req, f) {
    const out = codes.answer(sessionEmail(req), f.id, true);
    return out.ok ? { status: 303, go: `/codes/${out.code}` } : { status: 400, message: out.why };
  }
  /** Google said who it is, and they came with an invite code: { page … } instead of signing them in, { next }, where they go then, or {}. */
  function arrive(id, email) {
    const out = codes.arrive(id, email);
    return out.state === 'waits'
      ? { page: pages.waiting(out.letters), status: 200 }
      : { next: out.apps?.length ? `${base}/join/already` : '' };
  }
  /** The part of the account page that makes codes and lists them. */
  const card = (email) =>
    pages.card(
      codes.list(email),
      shareable.filter((name) => may(email, name)),
      sharing.tree().filter((m) => m.app === own),
    );

  return { codes, pages, says, make, show, allow, arrive, card };
}
