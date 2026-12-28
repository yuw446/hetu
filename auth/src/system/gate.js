// The one gate for what cards send to the internet by themselves. Every card that asks a service has rules of its own: a custom card (custom/sites.js, people/keys.js), a Send webhook
// (cards/sends.js), a Source (cards/sources.js), an API call (cards/api-calls.js). They all ask here last, just before a request goes out, for what holds for all of them:
//
// - never this Hetu, or anything else on its domain;
// - not a site its owner blocked in Settings, under Sites;
// - only what the board that the card is on lets through (custom/board-sites.js), so each asks with its card;
// - nothing at all while they have paused it.
//
// The AIs that answer cards aren't among them, nor connected apps: those are switched off where they're set up. That an address is public is checked in the connection
// itself (strangerLookup in cards/sends.js). test/system/gate.test.js finds any other file of the server that opens a connection out.
import { NO_TRAIL } from './trail.js';

export const PAUSED = 'What your cards ask on the internet is paused in Settings, under Sites.';

/** home: this Hetu's host, site: the domain its apps are on. blocked(email, host): whether its owner blocked that site (custom/sites.js). onBoard(email, host, card): why the board a card is on doesn't let it ask that, or ''. */
export function makeWay({
  db,
  home = '',
  site = '',
  blocked = () => false,
  onBoard = () => '',
  trail = NO_TRAIL,
  now = Date.now,
}) {
  db.exec('CREATE TABLE IF NOT EXISTS desk_gate_paused (email TEXT PRIMARY KEY, at INTEGER NOT NULL)');
  const q = {
    get: db.prepare('SELECT at FROM desk_gate_paused WHERE email = ?'),
    pause: db.prepare('INSERT OR IGNORE INTO desk_gate_paused (email, at) VALUES (?, ?)'),
    resume: db.prepare('DELETE FROM desk_gate_paused WHERE email = ?'),
  };
  const who = (email) => String(email).toLowerCase();
  const ours = (host) => (!!home && host === home) || (!!site && (host === site || host.endsWith(`.${site}`)));
  const paused = (email) => !!q.get.get(who(email));
  /** Why nothing may go to a host now, in words for the card, or ''. card: the one that asks, by its id. Left out only where the question is somebody else's than the card's owner. */
  function no(email, host, card = '') {
    if (ours(host)) return 'That address is one of Hetu’s own, so nothing was sent.';
    if (blocked(who(email), host)) return `${host} is blocked in Settings, under Sites.`;
    return paused(email) ? PAUSED : card ? onBoard(who(email), host, card) : '';
  }
  /** Pausing always works. Going on again isn't done when it can't be written down. */
  function pause(email, on) {
    const e = who(email);
    if (on) {
      q.pause.run(e, now());
      trail.tell({ do: 'internet-paused', who: e }, 'grant');
    } else {
      trail.act({ do: 'internet-resumed', who: e }, 'grant');
      q.resume.run(e);
    }
    return { status: 200, paused: on };
  }
  const forget = (email) => {
    q.resume.run(who(email));
  };
  return { ours, paused, no, pause, forget };
}
/** For tests of one kind of card alone: nothing is blocked, paused or its own. */
export const OPEN_GATE = { ours: () => false, paused: () => false, no: () => '' };
