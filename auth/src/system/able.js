// What a computer can do for the cards just now, and telling the open pages when that changes, so a list to choose from is never out of date.
import crypto from 'node:crypto';

/** A short mark of what a computer offers: another one means that a list of its models may look different. The day's counts aren't in it. */
export const canOf = (offers) =>
  crypto
    .createHash('sha256')
    .update(
      JSON.stringify(
        offers
          .map((o) => [o.engine, o.id, o.name, o.on, o.needs, o.sees, o.joins, o.away, o.plan].map((v) => v ?? null))
          .sort((a, b) => (`${a[0]} ${a[1]}` < `${b[0]} ${b[1]}` ? -1 : 1)),
      ),
    )
    .digest('hex')
    .slice(0, 12);

/** row(id): a computer, or nothing when it's gone. on(id): whether it's there. offers(row). changed(email): told once for each change. Answers look(id): see if there's one. */
export function makeNoticing({ row, on, offers, changed }) {
  const was = new Map(); // computer → how it stood at the last look
  return (id) => {
    const r = row(id),
      is = r && `${on(id)} ${canOf(offers(r))}`;
    if (was.get(id) === is) return;
    if (r) was.set(id, is);
    else was.delete(id);
    if (r) changed(r.email);
  };
}
