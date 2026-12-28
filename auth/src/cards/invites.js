// The invitations as one tree, for the Invite tree card (desk/cards/invites.js): who let whom in, back to the owner. Invitations are kept per
// app (sharing.js), so someone may have been let in twice, by two people. They hang where their first one that still stands puts them.
// This is for the owner alone: no tool, no search and no board file has a way to it.

/**
 * rows: the invitations that stand, as sharing.tree() gives them. isOwner(email). label(app): its name.
 * Answers [{ email, by, since, may, apps: [{ name, by, since }] }], inviters before those they brought in. by is '' for the owner, and
 * may says whether they can invite others. Someone whose inviter isn't here any more hangs from the owner, with lost: that inviter.
 */
export function treeOf(rows, { isOwner, label = (name) => name }) {
  const people = new Map();
  for (const r of [...rows].sort((a, b) => a.created_at - b.created_at || a.id - b.id)) {
    if (isOwner(r.email)) continue;
    const by = isOwner(r.invited_by) ? '' : r.invited_by,
      p = people.get(r.email) || { email: r.email, by, since: r.created_at, may: false, apps: [] };
    p.may ||= !!r.can_invite;
    p.apps.push({ name: label(r.app), by, since: r.created_at });
    people.set(r.email, p);
  }
  const out = [],
    done = new Set();
  /** One person, after everyone above them. on: the way here, so that two who invited each other, into two apps, don't go round. */
  function put(p, on = new Set()) {
    if (done.has(p.email)) return;
    on.add(p.email);
    const above = p.by && people.get(p.by);
    if (p.by && !above) {
      p.lost = p.by;
      p.by = '';
    } else if (above && on.has(p.by)) p.by = '';
    else if (above) put(above, on);
    done.add(p.email);
    out.push(p);
  }
  for (const p of people.values()) put(p);
  return out;
}
