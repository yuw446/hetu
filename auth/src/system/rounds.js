// What the server does again and again while it runs: clearing away what's old, measuring itself, and looking what's due.
// server.js starts it once, before it takes the first request. The tests never do.
import { EVERY } from './performance.js';
import { LOOK } from '../agents/pings.js';
import { makeSpotEnds } from '../agents/spot-ends.js';
export function startRounds({
  agent,
  ai,
  apps,
  auth,
  boardGate,
  boardStorage,
  caller,
  desk,
  flyers,
  friends,
  frozen,
  gmail,
  inventory,
  jobs,
  made,
  patches,
  performance,
  pings,
  planUse,
  records,
  standing: { routines, safety },
  sent,
  shots,
  site,
  story,
  styles,
  talkFiles,
  talks,
  trail,
  visitorWishes,
  webbed,
  wishes,
}) {
  if (shots)
    try {
      shots.start();
    } catch (e) {
      console.error('video cards', String(e.message || e));
    } // go on with the clips a restart cut off
  const every = (name, go, hours = 24) =>
    setInterval(() => {
      try {
        go();
      } catch (e) {
        console.error(name, String(e.message || e));
      }
    }, hours * 3600_000).unref();
  every('pages for guests', () => flyers.tidy());
  every('inventory', () => inventory.tidy());
  every('styles', () => styles?.tidy());
  if (site) every('earlier pages of websites', site.story.tidy);
  if (site) every('messages from visitors', site.letters.tidy, 1);
  every('gmail', () => gmail?.tidy());
  every('board suggestions', () => boardGate.tidy());
  every('visitors’ wishes', () => visitorWishes.tidy());
  every('connected apps', () => apps?.tidy());
  every('pages of connected apps', () => void apps?.cards.tidy(auth.admin.owner).catch(() => {})); // when they can't be reached, tomorrow
  // What was kept beside cards that are gone for good, for everyone: the privacy notice (terms/privacy.md) says how long it stays.
  const leftOvers = () => {
    for (const kept of [ai, made, patches, records, frozen, boardStorage]) kept?.tidyAll();
  };
  setTimeout(leftOvers, 60_000).unref();
  setInterval(leftOvers, 24 * 3600_000).unref();
  auth.byCode.codes.tidy();
  setInterval(auth.byCode.codes.tidy, 3600_000).unref();
  every('what searches found', () => webbed?.sources.expire(), 1);
  every('boards from agents', () => sent.tidyAll(), 1); // the texts of boards that nobody will look at any more
  const oldChats = () =>
    talks
      ?.tidy()
      .then(() => {
        agent.tidy();
        const stays = async (email) => new Set([...(await desk.canCome(email)), ...made.list(email).map((a) => a.id)]);
        return Promise.all([story.clean(stays), jobs.clean(stays)]);
      })
      .then(() => talkFiles.tidy([auth.admin.owner]))
      .catch((e) => console.error('chats', String(e.message || e)));
  setTimeout(oldChats, 60_000).unref();
  setInterval(oldChats, 24 * 3600_000).unref();
  const measure = () => {
    try {
      performance.tick();
    } catch (e) {
      console.error('performance', String(e.message || e));
    }
  };
  measure();
  setInterval(measure, EVERY).unref();
  if (wishes) every('planted wishes', makeSpotEnds({ talks, wishes, offers: agent.offers }), 0.25);
  if (caller) setInterval(() => void caller.tick(), 10_000).unref();
  setInterval(() => agent.tick(), 10_000).unref();
  setInterval(routines.tick, 30_000).unref();
  every('routines', routines.tidy);
  setInterval(safety.tick, 30_000).unref();
  every('security check', safety.tidy);
  setInterval(pings.tick, LOOK).unref();
  const chains = () => ai.tick().catch((e) => console.error('chains', e));
  if (ai) setTimeout(chains, 3000).unref(); // what an update held up goes on
  if (ai) setInterval(chains, 30_000).unref();
  planUse?.tidy(); // also what got old while Hetu was off
  every('AI plans', () => planUse?.tidy(), 1);
  every('passkeys', () => auth.check.news(), 1 / 120);
  if (friends) every('what friends see', friends.tick, 1 / 1800);
  if (auth.mail)
    setInterval(() => auth.mail.tick().catch((e) => console.error('email', String(e.message || e))), 15_000).unref();
}
