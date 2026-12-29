// Computers paired with Work (../people/profiles.js). One has Claude Code for the chats on Work's cards, and nothing else: no models, no files, no
// browser, no copies of boards. The client there holds the same on its side (../../client-go/work.go), and which Claude account answers is known only
// to it.
import { isSpace } from '../people/profiles.js';

const AGENT = 'agent';
export const isWork = isSpace;

/** What a computer of this space may do: of all there is, what it asked for. */
export const abilitiesFor = (space, all, asked) =>
  all.filter((a) => Array.isArray(asked) && asked.includes(a) && (!isSpace(space) || a === AGENT));
/** The same of what it offers, which holds more kinds than there are abilities. */
export const offersFor = (space, offers) =>
  !Array.isArray(offers) ? [] : isSpace(space) ? offers.filter((o) => o?.engine === AGENT) : offers;

/** Why a computer can't be paired with this space, or ''. One whose client doesn't know Work would answer with any account that's signed in there. */
export const refusedFor = (space, body, may) =>
  !isSpace(space)
    ? ''
    : body.work !== true
      ? 'The Hetu app on that computer is too old for Work. Update it there, then get a new code.'
      : !may.length
        ? 'Work only pairs with a computer that has no other Hetu. Run “forget” there first.'
        : '';

// What it may ask Hetu for, by its token. Everything else isn't there, also what comes later.
const ASKS = [
  ['POST', /^\/desk\/client\/(renew|offer|say|live\/agent\/forgot)$/],
  ['GET', /^\/desk\/client\/(jobs|live\/agent\/[a-f0-9]{24}|update|update\/file)$/],
];
export const mayAskFrom = (space, method, path) =>
  !isSpace(space) || ASKS.some(([m, at]) => m === method && at.test(path));

/** What Computers in Work's Settings shows: no more than it can use. */
export const FILES_IN_WORK = ['Hetu-Client-App.exe', 'Hetu-Client.dmg'];
/** Work's computers for its Settings, each with how its Claude Code stands: on, off or what it needs there (client-agents.js). */
export const withAgents = (clients, space) => {
  const all = clients.agents(space);
  return clients.computers(space).map((c) => {
    const its = all.filter((x) => x.computer === c.id),
      best = its.find((x) => x.on) ?? its.find((x) => x.needs && x.needs !== 'off');
    return { ...c, agent: best ? best.needs || 'on' : 'off' };
  });
};
