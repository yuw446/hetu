// Which cards are tested along with the one an agent changes (with, in artifact_test and card_test), and the cords between them. They're copies too
// (tryout.js): nothing on the board hears of the test.
//
// - Custom cards of one board, a few at once. Each begins with what it saved there, since a room without its lamps shows nothing. So only cards whose
//   insides the agent may read (made-closed.js). That's asked when the test is asked for, when a page fetches it and before the agent hears how it went.
// - None that's Live, none with code Fran hasn't let run, and none that draws with the graphics card: getting several of those ready can freeze a browser.
// - New code that's mostly somebody else's held code gets no other cards. By itself it may be tested, as it has nothing to read there.
// - Hetu's own cards don't run. The answer names each cord that led out of the test, so the agent puts in what would have come.
import { seenIn } from '../../desk/cards/shape-rules.js';
import { cordFor, UNREAD } from '../boards/unread.js';
import { endsOf } from '../../desk/cards/number-rules.js';
import { hears, plugged, portsOf, refusal, wild, withoutCircles } from '../../desk/cords/patch.js';
import { heavy } from '../../desk/custom/heavy.js';
import { kindOf } from './bring.js';

export const MOST = 5;
const MAX_SAVED = 1_000_000, // characters that all of them saved, together
  CORDS = 10,
  LISTED = 24,
  BAR = 40,
  ENDS = ['from', 'out', 'to', 'in'];
const isObject = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
const within = (n) => Math.max(240, Math.min(1200, Math.round(n)));
const ends = (c) => Object.fromEntries(ENDS.filter((k) => c[k] !== undefined).map((k) => [k, c[k]]));

/** Runs of eight words or signs, as numbers, by which two pieces of code are compared, whatever their line breaks. */
function runsOf(code) {
  const words = (code.match(/\w+|[^\s\w]/g) || []).map((w) => {
      let n = 7;
      for (let i = 0; i < w.length; i++) n = (Math.imul(n, 31) + w.charCodeAt(i)) | 0;
      return n;
    }),
    all = new Set();
  for (let i = 0; i + 8 <= words.length; i++) {
    let n = 7;
    for (let k = i; k < i + 8; k++) n = Math.imul(n ^ words[k], 0x5bd1e995) ^ (n >>> 15);
    all.add(n | 0);
  }
  return all;
}
const mostly = (x, y) => {
  let both = 0;
  for (const r of x) if (y.has(r)) both++;
  return both > 0 && both >= Math.min(x.size, y.size) / 2;
};
/** Whether one piece of code is mostly the other. */
export const alike = (a, b) => mostly(runsOf(a), runsOf(b));
/** The same against many: likeAny(code, codes). What the many are made of is remembered, up to a number of runs, and other requests get their turn between two of them. */
export function makeLikeAny(most = 250_000) {
  const known = new Map(); // code → its runs, the last used at the end
  let size = 0;
  return async function likeAny(code, codes) {
    const mine = codes.length ? runsOf(code) : null;
    for (const c of codes) {
      const had = known.get(c),
        runs = had || runsOf(c);
      known.delete(c);
      known.set(c, runs);
      if (!had) size += runs.size;
      for (const [k, r] of known) {
        if (size <= most || k === c) break;
        known.delete(k);
        size -= r.size;
      }
      if (mostly(mine, runs)) return true;
      if (!had) await new Promise((go) => setImmediate(go));
    }
    return false;
  };
}

export function makeWith({ db, No, desk, who, get, barred, shut, foreign, card, pageOf, calledOf }) {
  // Not older versions of the very card that's tested: that one Fran let run, or sample() says no.
  const likeAny = makeLikeAny();
  const held = db.prepare('SELECT DISTINCT code FROM desk_made_versions WHERE email = ? AND held = 1 AND id != ?');
  /** Why this card can't be run along, or ''. */
  function no(e, p, hidden, lives) {
    if (hidden.has(p.id)) return hidden.get(p.id);
    if (p.app !== 'made')
      return `${p.id} is one of Hetu’s own cards (${calledOf(p.app)}), which don’t run in a test. Leave it out, and put in what it would give, with in.`;
    const a = get(e, p.made);
    if (!a) return `${p.id} has no code to run. Leave it out.`;
    if (lives.has(p.id))
      return `${p.id} is Live, so no copy of it runs with others. Leave it out: the answer has what went out of the test.`;
    if (a.held || barred(e, a.id, a.code))
      return `${p.id} has code from someone else that Fran hasn’t let run. Leave it out.`;
    if (heavy(a.code))
      return `${p.id} draws with the graphics card, and several of those at once can freeze Fran’s browser. Leave it out.`;
    return '';
  }
  /** a: what the agent asked for. Answers join(main), which gives what the test needs once main, the card that's tested, is known as sample() has it.
   *  Both throw a No. Nothing is fetched for a card before this has looked. */
  async function beside(email, a) {
    const e = who(email),
      ids = a.with;
    if (
      !Array.isArray(ids) ||
      !ids.length ||
      ids.length > MOST ||
      !ids.every((id) => typeof id === 'string') ||
      new Set(ids).size < ids.length
    )
      throw new No(`with is a list of 1 to ${MOST} cards, by their ids. board_get has them.`);
    if (a.card !== undefined && typeof a.card !== 'string') throw new No('card is the id of a card.');
    const own = a.card ?? 'this',
      b = desk.list(e).find((x) => x.layout.panes.some((p) => p.id === (a.card ?? ids[0])));
    const find = (id) => b?.layout.panes.find((p) => p.id === id),
      hidden = shut(e),
      lives = desk.locks.lives(e),
      mine = a.card === undefined ? null : find(own);
    if (a.card !== undefined && (!mine || !a.artifact || mine.made !== String(a.artifact)))
      throw new No(
        'card is the id of a card of this artifact, on a board. Leave it out for a card that’s on none yet.',
      );
    if (ids.includes(own)) throw new No('The card you test is in it anyway. Name only the others in with.');
    const panes = ids.map((id) => {
      const p = find(id);
      if (!p) throw new No(`${id.slice(0, 40)} isn’t on that board. All of them have to be on one.`);
      return p;
    });
    for (const p of mine ? [mine, ...panes] : panes) {
      const why = p === mine && !hidden.has(own) && !lives.has(own) ? '' : no(e, p, hidden, lives);
      if (why) throw new No(why);
    }
    const code = new Map(panes.map((p) => [p.id, get(e, p.made)])),
      saved = new Map([...(mine ? [mine] : []), ...panes].map((p) => [p.id, seenIn(card(e, p.id).state)]));
    if (JSON.stringify([...saved.values()]).length > MAX_SAVED)
      throw new No('These cards saved too much to be tested together. Take fewer.');
    /** Whether one of them was closed meanwhile, or changed so that it wouldn't run: what to say then, or ''. */
    function closed() {
      const now = shut(e),
        live = desk.locks.lives(e);
      for (const id of saved.keys()) {
        if (now.has(id)) return UNREAD;
        const p = desk
          .list(e)
          .flatMap((x) => x.layout.panes)
          .find((x) => x.id === id);
        if (!p || (id === own ? live.has(id) : no(e, p, now, live)))
          return `${id} changed while the test ran, so what came of it is thrown away. Look at the board, and test again.`;
      }
      return '';
    }

    async function join(main) {
      // The board as it would be with the tested sockets, and these cards alone.
      const here = new Set([own, ...ids]),
        tested = {
          ...(mine || { app: 'made', w: 1, h: 1, x: 0, y: 0 }),
          id: own,
          ports: main.ports,
          api: main.hosts.length ? true : undefined,
        },
        all = b.layout.cables,
        whole = { panes: [tested, ...panes], cables: all.filter((c) => here.has(c.from) && here.has(c.to)) };
      const sides = new Map(whole.panes.map((p) => [p.id, portsOf(p)]));
      const typeOf = (c) => {
        const out = sides.get(c.from).out.find((x) => x.name === c.out),
          inn = sides.get(c.to).in.find((x) => x.name === c.in);
        return out && inn && out.type === inn.type
          ? {
              type: out.type,
              ...(inn.list ? { list: true } : {}),
              ...(out.to === undefined ? {} : { gives: endsOf(out) }),
              ...(inn.to === undefined ? {} : { takes: endsOf(inn) }),
            }
          : null;
      };
      const lost = whole.cables.filter((c) => !typeOf(c));
      whole.cables = withoutCircles({ ...whole, cables: whole.cables.filter(typeOf) });
      if (a.cords !== undefined && (!Array.isArray(a.cords) || a.cords.length > CORDS))
        throw new No(`cords is a list of up to ${CORDS}.`);
      for (const [i, x] of (a.cords || []).entries()) {
        const c = isObject(x) && Object.fromEntries(ENDS.map((k) => [k, String(x[k] ?? '')]));
        if (!c || !here.has(c.from) || !here.has(c.to))
          throw new No(
            `Cord ${i + 1} is { from, out, to, in }, between cards of this test. The one you test is “${own}”.`,
          );
        const why = refusal(whole, c);
        if (why) throw new No(`Cord ${i + 1}: ${why}`);
        whole.cables = plugged(whole, c);
      }
      const round = new Set(wild(whole)),
        cords = whole.cables.filter((c) => !round.has(c) && typeOf(c).type !== 'sound');
      const names = [main.name];
      const others = panes.map((p) => {
        const x = code.get(p.id);
        let name = x.name;
        for (let n = 2; names.includes(name); n++) name = `${x.name} ${n}`;
        names.push(name);
        return {
          card: p.id,
          name,
          kind: kindOf(x.code),
          ports: sides.get(p.id),
          hosts: x.hosts,
          saved: saved.get(p.id),
          width: within(p.w),
          height: within(p.h) - BAR,
        };
      });
      const out = all.filter((c) => here.has(c.from) !== here.has(c.to)),
        strange = [...(mine ? [mine] : []), ...panes].filter((p) => foreign(e, { p, b })).map((p) => p.id);
      return {
        card: own,
        ports: sides.get(own),
        saved: saved.get(own) ?? null,
        cords: cords.map((c) => ({ ...ends(c), ...typeOf(c) })),
        others,
        inlets: new Map([...sides].map(([id, ports]) => [id, hears(ports)])),
        pages: await Promise.all(panes.map((p) => pageOf(code.get(p.id).code, true))),
        /** What the agent hears of the board round the test. */
        about: {
          cords: cords.map(ends),
          ...(lost.length ? { cords_that_would_come_out: lost.map(ends) } : {}),
          ...(out.length
            ? {
                not_in_the_test: out.slice(0, LISTED).map((c) => ends(cordFor(c, hidden))),
                about_not_in_the_test:
                  'These cords lead to cards that didn’t run. Nothing came from them unless you put it in, and nothing went to them.',
              }
            : {}),
          ...(strange.length ? { from_someone_else: strange } : {}),
        },
        closed,
      };
    }
    const theirs = typeof a.code === 'string' ? held.all(e, String(a.artifact ?? '')).map((r) => r.code) : [];
    if (await likeAny(a.code, theirs))
      throw new No(
        'Most of this code is someone else’s that Fran hasn’t let run, so it isn’t tested with other cards. Test it by itself, without with.',
      );
    return { join };
  }
  return beside;
}
