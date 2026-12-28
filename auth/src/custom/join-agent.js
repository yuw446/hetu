// An agent asked to join Hetu's changes with a person's own (joining.js), when both changed the same place or the two don't go together.
//
// - The person asks in the window and sends the words in the card's chat. The agent there reads the three texts with the card, and nothing of what the card saved.
// - What it answers with is a suggestion like any other (made-drafts.js), and always waits for a press, also where new versions go in at once.
// - It's held to more than other suggestions: no site, key or socket that neither side had, and the same checks as a join without an agent.
// - The window shows apart what's in neither side, and what's left out of either: both would be easy to miss between the two.
// - The ask counts for the two texts it was made about, and for two hours. What came of it is marked with those two (joins), so it can't be used once either changed.
// - Marked so, only the window takes it (made-drafts.js, notWhole): no press on the card, no Apply on a board and no setting passes by what the window shows.
import { changes, take } from '../../desk/custom/difference.js';
import { printOf } from '../basics/basics.js';
import { UNREAD, unread } from '../boards/unread.js';
import { joinProblem } from './join-check.js';

const SIDES = ['in', 'out'],
  GIVEN = ' given',
  LASTS = 2 * 3_600_000,
  UNSEEN = /[\p{Cf}\p{Zl}\p{Zp}\p{Default_Ignorable_Code_Point}]|(?![\t\n\r])\p{Cc}/gu,
  ABOUT =
    'Fran made this card out of Hetu’s own and changed it, and Hetu’s changed since. You’re asked to join the two: keep what Fran’s changes do, take in what Hetu’s changes do, and add nothing else. code is Fran’s, or your last version while that waits. from is what both began as, and hetus is Hetu’s now. Start from code and send the whole joined version with card_suggest. It waits for Fran, who sees apart every line that’s in neither. Sites and sockets that neither side had are refused.';
const said = (x) => x.trim(),
  lines = (code) => code.split('\n'),
  full = (list) => list.map(said).filter(Boolean),
  same = (a, b) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

/**
 * An agent's version taken apart: { fresh, lost, left }, what's new in it, what it leaves out of the person's, and of Hetu's changes.
 * places: Hetu's changes, as difference.js offers them for the person's lines. First it's seen which of them the version has, each at its own place. The person's text with just
 * those in it is all that needs no word, and every line in which the version differs from that is told. So a line that one side has somewhere doesn't count anywhere else.
 */
export function takenApart(mine, places, theirs, placesIn) {
  const now = lines(theirs),
    all = lines(take(mine, places)),
    off = changes(all, now),
    place = placesIn(now),
    lost = [];
  /** Each place with where it begins, once the ones before it that count are in: size is how many lines it has then. */
  const put = (is) => {
    let moved = 0;
    return places.map((x) => {
      const size = (is(x) ? x.come : x.gone).length,
        r = { x, at: x.from + moved, size };
      moved += size - x.gone.length;
      return r;
    });
  };
  const has = new Set(
    put(() => true)
      .filter(({ x, at, size }) =>
        size
          ? !off.some((c) => c.from < at + size && c.to > at)
          : !off.some((c) => c.from <= at && at <= c.to && full(x.gone).some((y) => full(c.lines).includes(y))),
      )
      .map(({ x }) => x),
  );
  const known = lines(
      take(
        mine,
        places.filter((x) => has.has(x)),
      ),
    ),
    spots = put((x) => has.has(x)),
    left = new Set(places.filter((x) => !has.has(x))),
    fresh = [];
  for (const { x } of spots)
    if (x.clash && has.has(x))
      // Hetu's in place of theirs
      lost.push({ gone: x.gone, come: x.come, where: x.where });
  let moved = 0;
  const gave = []; // Hetu's changes that it has only in part
  for (const c of changes(known, now)) {
    const gone = known.slice(c.from, c.to),
      where = place(c.from + moved),
      near = spots.filter(({ at, size }) => at <= c.to && c.from <= at + size),
      its = near
        .filter(({ x }) => has.has(x))
        .some(({ at, size }) => c.from >= at && c.to <= at + size && c.to > c.from);
    moved += c.lines.length - gone.length;
    const only = !full(c.lines).length && full(gone).length > 0;
    const others = near.map(({ x }) => x).filter((x) => left.has(x));
    if (only) (its ? gave : lost).push(its ? { gone: [], come: gone, where } : { gone, come: [], where });
    else {
      others.forEach((x) => left.delete(x)); // told there
      fresh.push({
        gone,
        come: c.lines,
        where,
        ...(its ? { its } : {}),
        ...(others.length ? { hetus: others.flatMap((x) => x.come) } : {}),
      });
    }
  }
  return { fresh, lost, left: [...[...left].map(({ gone, come, where }) => ({ gone, come, where })), ...gave] };
}

/** weigh, placesIn: joining.js. takes, waitsOn, offered: made-drafts.js. checks: saved-check.js. db: for what was asked. */
export function makeJoinAgent({
  db,
  desk,
  who,
  bad,
  No,
  fitting,
  sideOf,
  weigh,
  placesIn,
  takes,
  waitsOn,
  offered,
  checks,
  own,
  now = Date.now,
}) {
  if (!db.prepare("SELECT 1 FROM pragma_table_info('desk_made_own') WHERE name = 'asked'").get())
    db.exec("ALTER TABLE desk_made_own ADD COLUMN asked TEXT NOT NULL DEFAULT ''");
  const q = {
    set: db.prepare('UPDATE desk_made_own SET asked = ? WHERE email = ? AND artifact = ?'),
    get: db.prepare('SELECT asked FROM desk_made_own WHERE email = ? AND artifact = ?'),
  };
  const shut = (e, art) => unread(desk, e).artifacts.has(art),
    about = (w) => `${w.prints.mine} ${w.prints.hetu}`,
    asked = (e, w) => {
      const [of, at] = (q.get.get(e, w.a.id)?.asked || '').replace(GIVEN, '').split(' at ');
      return !shut(e, w.a.id) && of === about(w) && now() - at < LASTS;
    },
    /** Whether an agent has read the texts of an ask, also of one that's over. */
    given = (e, w) => !!q.get.get(e, w.a.id)?.asked.endsWith(GIVEN),
    /** What an agent made for these two texts and waits, or null. */
    made = (e, w) => {
      const o = shut(e, w.a.id) ? null : waitsOn(e, w.a.id);
      return o?.joins === about(w) ? o : null;
    },
    print = (o) => printOf(JSON.stringify([o.code, o.ports]));
  /** What's wrong with an agent's version, in words, or ''. */
  function wrong(e, { a, base, hetu }, { code, ports, hosts, name, about: text }) {
    if ((code.match(UNSEEN) || []).some((c) => !a.code.includes(c) && !hetu.code.includes(c)))
      return 'It has characters that can’t be seen, and neither side has them.';
    const sites = hosts.filter((h) => !a.hosts.includes(h));
    if (sites.length) return `Neither side asks ${sites.join(', ')}. A join can’t add a site.`;
    for (const side of SIDES)
      for (const p of ports[side])
        if (![a.ports, hetu.ports].some((x) => x[side].some((y) => same(y, p))))
          return `Neither side has the socket “${p.name}” like this. A join can’t add one, or say something else of one.`;
    if ((name ?? a.name) !== a.name || (text ?? a.about) !== a.about)
      return 'A join leaves the card’s name and what it’s about as they are.';
    const no = joinProblem(code, [base.code, a.code, hetu.code], ports, [base.ports, a.ports, hetu.ports]),
      clash = !no && checks.clash(e, a.id, code, true);
    return no || (clash ? `What a card with this code saved doesn’t fit it: ${clash}.` : '');
  }

  /** The person asks: from now on the card's chat has the three texts. Nothing is sent by this. body: { prints } of what they saw. */
  function ask(email, id, body) {
    const e = who(email),
      w = weigh(e, String(id));
    if (!w) return bad('Hetu has no card of its own for this one.', 404);
    if (shut(e, w.a.id)) return bad(UNREAD, 409);
    if (body?.prints?.mine !== w.prints.mine || body.prints.hetu !== w.prints.hetu)
      return { ...bad('One of the two changed while you looked. Here they are as they are now.', 409), again: true };
    if (waitsOn(e, w.a.id)) return bad('An agent’s change waits on this card already. Use it or leave it first.', 409);
    q.set.run(`${about(w)} at ${now()}`, e, w.a.id);
    return { status: 200 };
  }
  /** For the agent in that card's chat, along with the card's code: { from, hetus, … }, { over } once when an ask that it read of is over, or null when nobody asked. */
  function forAgent(email, id) {
    const e = who(email),
      w = weigh(e, String(id));
    if (!w) return null;
    if (!asked(e, w)) {
      if (!given(e, w)) return null;
      q.set.run('', e, w.a.id);
      return {
        over: 'The ask to join this card with Hetu’s own is over. Suggest no join: say that Fran can ask again, in Compare with Hetu’s.',
      };
    }
    if (!given(e, w)) q.set.run(`${q.get.get(e, w.a.id).asked}${GIVEN}`, e, w.a.id);
    const part = ({ code, ports }) => ({ inlets: ports.in, outlets: ports.out, code });
    return {
      about: ABOUT,
      both_changed: w.code.filter((x) => x.clash).map((x) => ({ frans: x.gone.join('\n'), hetus: x.come.join('\n') })),
      from: part(w.base),
      hetus: part(w.hetu),
    };
  }
  /** Before its suggestion waits: { no }, what's wrong with it, or { joins }, what marks it as such a join. */
  function check(email, id, next) {
    const e = who(email),
      w = weigh(e, String(id));
    if (!w) return {};
    if (!asked(e, w))
      // what was read for a join isn't an ordinary change later
      return given(e, w)
        ? { no: 'Nothing was suggested. One of the two changed, or the ask to join them is over. Read the card again.' }
        : {};
    let no;
    try {
      no = wrong(e, w, {
        ...next,
        ports: fitting({ in: sideOf(next.ports.in, 'in'), out: sideOf(next.ports.out, 'out') }),
      });
    } catch (err) {
      if (!(err instanceof No)) throw err;
      no = err.message;
    }
    return no ? { no: `Nothing was suggested. ${no}` } : { joins: about(w) };
  }
  /** Its version for the window, or null: { print, offer, reach, says, problem, fresh, lost, left }. page(code, print) lets it be looked at. */
  function shown(e, w, page) {
    const o = made(e, w),
      x = o && offered(e).find((y) => y.id === w.a.id);
    if (!x) return null;
    page(o.code, print(o));
    const { fresh, lost, left } = takenApart(w.a.code, w.code, o.code, placesIn),
      socket = (side, p, how) => ({ side, label: p.label || p.name, how }),
      on = (side, p) => o.ports[side].find((y) => y.name === p.name),
      theirs = (side, p) => w.theirs.find((s) => s.side === side && s.name === p.name);
    return {
      print: print(o),
      offer: x.offer,
      reach: x.reach,
      says: x.says,
      problem: wrong(e, w, o) || x.why,
      fresh,
      lost: [
        ...SIDES.flatMap((side) =>
          w.a.ports[side]
            .filter((p) => !same(on(side, p), p) && !same(on(side, p), theirs(side, p)?.port))
            .map((p) => socket(side, p, on(side, p) ? 'changed' : 'gone')),
        ),
        ...lost,
      ],
      left: [...w.theirs.filter((s) => !same(on(s.side, s), s.port)).map((s) => socket(s.side, s, s.how)), ...left],
    };
  }
  /** Take it, by the press in the window. body: { prints, agent: { print, offer, reach } }. */
  async function take(email, id, body) {
    const e = who(email),
      look = () => {
        const w = weigh(e, String(id)),
          o = w && made(e, w);
        return o &&
          o.id === body.agent.offer &&
          print(o) === body.agent.print &&
          about(w) === `${body.prints?.mine} ${body.prints?.hetu}`
          ? { w, o }
          : null;
      },
      other = { ...bad('Something changed while you looked. Here it is as it is now.', 409), again: true };
    const first = look();
    if (!first) return other;
    const no = wrong(e, first.w, first.o),
      sent = { offer: body.agent.offer, reach: body.agent.reach };
    if (no) return bad(no, 409);
    const wait = await takes.readyToTake(e, first.w.a.id, sent, true);
    if (wait) return wait;
    const at = look(); // getting what it loads took a while
    if (!at) return other;
    const r = takes.takeNow(e, at.w.a.id, sent, true);
    if (r.status === 200) own.settle(e, at.w.a.id, at.w.hetu, at.w.a.code);
    return r;
  }
  return { ask, forAgent, check, shown, take };
}
