// A picture made smaller for an agent (../agents/board-pictures.js). This server can't open a picture, only read how large it says it is, so an
// open page of the desk does it (desk/agents/shrinking.js), as it tests cards (../custom/tryout.js). With no page open there's no smaller one.
//
// In the same way an open page draws a card as it looks just now (look; ../agents/card-looks.js), and says why when it can't. With several pages
// open, one that has another board open leaves the others time to answer.
//
// The page is given an address of its person's own on this server, and what it sends back is taken only as a JPEG of the size asked for.
// One at a time for each person: whoever asks waits its turn before this (turn in ../agents/talk-files.js). Nothing is kept.
import crypto from 'node:crypto';
import { bare } from './bare.js';
import { kindOf, sizeOf } from './pictures.js';

export const SIDE = 1568; // pixels along the longer side: a model sees little more in a larger one
const BIGGEST = 1_500_000,
  OPEN = 12_000, // a page in view looks for changes every four seconds
  OTHERS = 5000; // so each has looked once by then
/** Why a page has no picture of a card, and what it couldn't draw of one: any other word is passed over. */
const WHYS = ['elsewhere', 'hidden', 'cannot', 'typing', 'unsaved', 'asks', 'changed'],
  LOST = ['frame', 'canvas', 'typed'];

export function makeShrinks({ now = Date.now, others = OTHERS } = {}) {
  const seen = new Map(), // email → when a page last looked for changes
    jobs = new Map(); // email → { id, src or card, end, elsewhere }
  const who = (email) => String(email).toLowerCase();
  const open = (e) => now() - (seen.get(e) ?? -Infinity) <= OPEN;
  /** Hands a job to the open pages. late: what it comes to when none did it within ms. */
  const hand = (e, what, ms, late) =>
    new Promise((done) => {
      const job = {
        ...what,
        id: crypto.randomBytes(12).toString('hex'),
        end(got) {
          clearTimeout(job.timer);
          jobs.delete(e);
          done(got);
        },
      };
      job.timer = setTimeout(() => job.end(job.elsewhere ? { why: 'elsewhere' } : late), ms);
      jobs.set(e, job);
    });
  /** The picture at src, no larger than SIDE: a JPEG's bytes, or null when no open page made one within ms. */
  async function ask(email, src, ms) {
    const e = who(email);
    if (!open(e) || jobs.has(e) || !(ms > 0)) return null;
    return (await hand(e, { src }, ms, {})).bytes ?? null;
  }
  /** A card of the open board as it looks now: { bytes, lost, version } with what couldn't be drawn of it and which version of its board the page had, or { why }: 'closed' when no page is open, 'slow', or one of WHYS. */
  async function look(email, card, ms) {
    const e = who(email);
    if (!open(e)) return { why: 'closed' };
    if (jobs.has(e) || !(ms > 0)) return { why: 'slow' };
    return hand(e, { card }, ms, { why: 'slow' });
  }
  /** A page looks for changes: { id, src, side } when there's a picture to make smaller, { id, card, side } when there's a card to draw. */
  function offer(email) {
    const e = who(email),
      j = jobs.get(e);
    seen.set(e, now());
    return j ? { id: j.id, ...(j.card ? { card: j.card } : { src: j.src }), side: SIDE } : null;
  }
  /** The page says { shrink: id, picture: a data: address }, or no picture when it couldn't; of a card also why, or what it lost and its board's version. */
  function tell(email, b) {
    const j = jobs.get(who(email));
    if (!j || j.id !== b.shrink) return { status: 404, error: 'That picture isn’t waited for any more.' };
    const [, data] = /^data:image\/jpeg;base64,([A-Za-z0-9+/]+=*)$/.exec(String(b.picture ?? '')) || [],
      bytes = data && data.length < BIGGEST * 1.4 ? bare(Buffer.from(data, 'base64')) : null,
      size = bytes && kindOf(bytes) === 'image/jpeg' ? sizeOf(bytes) : null;
    if (size && Math.max(size.w, size.h) <= SIDE)
      j.end({ bytes, version: b.version, lost: LOST.filter((x) => Array.isArray(b.lost) && b.lost.includes(x)) });
    else if (!j.card) j.end({});
    else if (b.why !== 'elsewhere') j.end({ why: WHYS.includes(b.why) ? b.why : 'cannot' });
    else if (!j.elsewhere) {
      j.elsewhere = true;
      clearTimeout(j.timer);
      j.timer = setTimeout(() => j.end({ why: 'elsewhere' }), others);
    }
    return { status: 200 };
  }
  return { ask, look, offer, tell };
}
