// Whether there's a connection: it's kept in S.offline, shown in the bar, and said to a screen reader when it changes.
import { OPEN } from '../shared/api.js';
import { say } from '../shared/speak.js';

/** flashing: whether the bar shows a short message just now, in the same place. */
export function tellOffline(S, on, flashing) {
  if (OPEN || S.home) on = false; // it needs no connection
  if (on && !S.offline) say('Offline. Changes save when you’re back.');
  else if (S.offline && !on) say('Back online');
  S.offline = on;
  document.body.classList.toggle('offline', on || flashing);
}
