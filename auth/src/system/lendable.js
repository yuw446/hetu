// A person's computers (clients.js) with the loans of them (loans.js), as the rest of Hetu gets them: clients.loans.
import { makeClients } from './clients.js';
import { makeLoans } from './loans.js';
import { detailsFrom } from '../people/terms.js';

/** cfg: the settings, which have the name of whoever runs this Hetu. */
export function makeLendable({ db, auth, live, trail, cfg = {} }) {
  const clients = makeClients({
      db,
      allowed: (space) => auth.isOwner(space) || auth.profiles.makes(space),
      changed: live.poke,
    }),
    loans = makeLoans({
      db,
      clients,
      isOwner: auth.isOwner,
      may: auth.maySignIn,
      by: detailsFrom(cfg).who.split(',')[0].trim() || undefined,
      trail,
      changed: live.poke,
    });
  clients.onBack(loans.look);
  return { ...clients, loans };
}
