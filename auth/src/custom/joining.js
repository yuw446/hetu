// A card somebody made theirs (own.js) beside Hetu's own, and Hetu's changes put into it. Their version is a branch, and Hetu's file is main, which moved on.
//
// - Three texts are compared: what both come from, theirs, and Hetu's of now. The first and the last come only from the server. Nobody sends them.
// - Hetu's changes that touch none of theirs are picked already. Where both changed the same place, theirs stays until they pick Hetu's.
// - Nothing goes in without a press, and the press counts only for the three texts that the window showed: each has a print, and another one refuses it.
// - Sites, keys and services are never joined, and neither is what the card saved.
import { unread } from '../boards/unread.js';
import { offers, changes, take } from '../../desk/custom/difference.js';
import { printOf } from '../basics/basics.js';
import { Trouble } from './bring.js';
import { joinProblem } from './join-check.js';
import { makeJoinAgent } from './join-agent.js';

const LOOKS = 12, // joined codes that can be looked at, the last ones
  SIDES = ['in', 'out'],
  same = (a, b) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null),
  FN = /^\s*(?:const|let) \w+ = (?:async )?(?:\([^)]*\)|\w+) =>/,
  indent = (line) => /^\s*/.exec(line)[0].length;

/**
 * Where in the code each line is, for somebody who doesn't read it closely: the function it's in, or which part of the file. Answers a function (at).
 * It goes through the lines once, however many are asked for.
 */
export function placesIn(lines) {
  const at = [];
  let part = 'markup',
    within = []; // the functions around the line, each further in than the one before
  for (const line of lines) {
    const set = /^\s*(?:const|let) (\w+) =/.exec(line)?.[1],
      name = /^\s*(?:async )?function\*? (\w+)/.exec(line)?.[1] || (FN.test(line) ? set : ''),
      deep = line.trim() ? indent(line) : Infinity,
      opens = /<script\b/i.test(line) ? 'script' : /<style\b/i.test(line) ? 'style' : '';
    if (opens) {
      part = opens;
      within = [];
    }
    const by = name || set || within.findLast((x) => x.deep <= deep)?.name;
    at.push(by && !(opens && !set) ? { name: by } : { part });
    if (deep === Infinity || opens) continue;
    while (within.length && within.at(-1).deep >= deep) within.pop();
    if (name) within.push({ name, deep });
  }
  const end = within.length ? { name: within.at(-1).name } : { part };
  return (n) => at[n] || end;
}
export const whereIn = (lines, at) => placesIn(lines)(at);

/** own: own.js's part. The rest by the names of made.js. */
export function makeJoining(kit) {
  const { desk, who, bad, No, bring, get, onCard, placed, pageOf, barred, change, editing, shutAway, checks, own } =
    kit;
  const looks = new Map(); // `${email} ${artifact} ${print}` → the code to look at
  const keep = (key, code) => {
    looks.delete(key);
    looks.set(key, code);
    if (looks.size > LOOKS) looks.delete(looks.keys().next().value);
  };

  /** The cords in a socket, on every board: the name of the card at the other end of each. */
  const cordsAt = (e, art, side, name) =>
    placed(e, art).flatMap(({ board, pane }) =>
      board.layout.cables
        .filter((c) => (side === 'in' ? c.to === pane.id && c.in === name : c.from === pane.id && c.out === name))
        .map((c) => {
          const x = board.layout.panes.find((p) => p.id === (side === 'in' ? c.from : c.to));
          return x?.name || x?.title || x?.app || '';
        }),
    );
  /** What Hetu did to its sockets since, and what they did: [{ key, side, name, label, how, clash, port }] */
  function sockets(base, mine, hetu) {
    const at = (ports, side, name) => ports[side].find((p) => p.name === name),
      changed = (from, to) =>
        SIDES.flatMap((side) =>
          [...new Set([...from[side], ...to[side]].map((p) => p.name))]
            .filter((name) => !same(at(from, side, name), at(to, side, name)))
            .map((name) => {
              const was = at(from, side, name),
                now = at(to, side, name);
              return { side, name, label: (now || was).label || name, how: !was ? 'new' : now ? 'changed' : 'gone' };
            }),
        );
    return {
      theirs: changed(base, hetu)
        .filter((x) => !same(at(mine, x.side, x.name), at(hetu, x.side, x.name)))
        .map((x) => ({
          ...x,
          key: `${x.side} ${x.name}`,
          clash: !same(at(base, x.side, x.name), at(mine, x.side, x.name)),
          port: at(hetu, x.side, x.name) || null,
        })),
      yours: changed(base, mine),
    };
  }
  /** Everything there is to say about the two, with these picks: { key: 'mine' or 'hetu' }. */
  function weigh(e, id, picks) {
    const on = onCard(e, id),
      from = on && own.base(e, on.id),
      hetu = from && own.newest(from.kind),
      a = hetu && get(e, on.id);
    if (!a) return null;
    const base = { ...from, ports: from.ports || hetu.ports },
      place = placesIn(a.code.split('\n')),
      picked = (x) => {
        const p = picks && typeof picks === 'object' && Object.hasOwn(picks, x.key) ? picks[x.key] : '';
        return p === 'mine' || p === 'hetu' ? p : x.clash ? 'mine' : 'hetu';
      };
    const code = offers(base.code, a.code, hetu.code).map((x, i) => ({
        key: `code ${i}`,
        ...x,
        where: place(x.from),
      })),
      { theirs, yours } = sockets(base.ports, a.ports, hetu.ports);
    for (const x of [...code, ...theirs]) x.pick = picked(x);
    const joined = take(
        a.code,
        code.filter((x) => x.pick === 'hetu'),
      ),
      ports = Object.fromEntries(
        SIDES.map((side) => {
          const taken = theirs.filter((x) => x.side === side && x.pick === 'hetu'),
            now = a.ports[side].flatMap((p) => {
              const x = taken.find((t) => t.name === p.name);
              return x ? (x.port ? [x.port] : []) : [p];
            });
          return [side, [...now, ...taken.filter((x) => x.port && !now.includes(x.port)).map((x) => x.port)]];
        }),
      );
    const print = (c, p) => printOf(JSON.stringify([c, p])),
      nothing = joined === a.code && same(ports, a.ports);
    let problem = '';
    if (!nothing) {
      problem = joinProblem(joined, [base.code, a.code, hetu.code], ports, [base.ports, a.ports, hetu.ports]);
      const no = !problem && checks.clash(e, a.id, joined, true);
      if (no) problem = `What a card with this code saved doesn’t fit the joined code: ${no}.`;
    }
    return {
      a,
      base,
      hetu,
      code,
      theirs,
      yours,
      joined,
      ports,
      nothing,
      problem,
      prints: { mine: print(a.code, a.ports), hetu: print(hetu.code, hetu.ports), joined: print(joined, ports) },
    };
  }

  const agent = makeJoinAgent({ ...kit, weigh, placesIn });

  /** What the window shows. It changes nothing. */
  function compare(email, id, picks) {
    const e = who(email),
      w = weigh(e, String(id), picks);
    if (!w) return bad('Hetu has no card of its own for this one.', 404);
    const { a, base, hetu, prints } = w,
      was = base.code.split('\n'),
      now = a.code.split('\n');
    const place = placesIn(now);
    let moved = 0; // how far their lines are from where they were
    const yours = changes(was, now).map((c) => {
      const from = c.from + moved;
      moved += c.lines.length - (c.to - c.from);
      return { gone: was.slice(c.from, c.to), come: c.lines, where: place(from) };
    });
    keep(`${e} ${a.id} ${prints.hetu}`, hetu.code);
    if (!w.nothing) keep(`${e} ${a.id} ${prints.joined}`, w.joined);
    return {
      status: 200,
      agent: agent.shown(e, w, (code, print) => keep(`${e} ${a.id} ${print}`, code)),
      asks: !unread(desk, e).artifacts.has(a.id), // whether an agent may be asked
      kind: base.kind,
      version: a.version,
      moved: hetu.code !== base.code || !same(hetu.ports, base.ports),
      cards: placed(e, a.id).length,
      prints,
      nothing: w.nothing,
      problem: w.problem,
      yours: { code: yours, sockets: w.yours },
      hetu: {
        code: w.code.map(({ key, gone, come, clash, where, pick }) => ({ key, gone, come, clash, where, pick })),
        sockets: w.theirs.map(({ port: _, ...x }) => ({
          ...x,
          cords: x.how === 'new' ? [] : cordsAt(e, a.id, x.side, x.name),
        })),
      },
    };
  }

  /** Put in what the window showed, by the person's press. body: { picks, prints }, or with agent: the version of an agent that it showed (join-agent.js). */
  async function join(email, id, body) {
    if (body?.agent) return agent.take(email, id, body);
    const e = who(email),
      first = weigh(e, String(id), body?.picks),
      other = bad('One of the two changed while you looked. Here they are as they are now.', 409);
    if (!first) return bad('Hetu has no card of its own for this one.', 404);
    if (!same(first.prints, body?.prints)) return { ...other, again: true };
    if (first.problem) return bad(first.problem, 409);
    if (first.a.held || barred(e, first.a.id, first.joined))
      return bad('This card’s code waits for your yes first.', 409);
    try {
      await bring.prepare(first.joined);
      const w = weigh(e, String(id), body.picks); // getting what the code loads took a while
      if (!w || !same(w.prints, body.prints)) return { ...other, again: true };
      const { a } = w,
        d = editing(e, a);
      if (w.nothing) {
        own.settle(e, a.id, w.hetu, '');
        return { status: 200, version: a.version, kept: true };
      }
      if (d)
        return bad('Its code is open or not saved yet in the editor, or a change waits on it. Finish that first.', 409);
      if (shutAway(e, a.id)[0])
        return bad('A card with this code is on a board you closed. Bring that back first.', 409);
      const { n, gone } = change(
        e,
        a,
        { name: a.name, about: a.about, code: w.joined, ports: w.ports, hosts: a.hosts },
        'you',
      );
      own.settle(e, a.id, w.hetu, a.code);
      return { status: 200, version: n, cut: gone.length };
    } catch (err) {
      if (err instanceof No || err instanceof Trouble) return bad(err.message, 409);
      throw err;
    }
  }
  /** The page of a code that compare just showed, for its sealed look. */
  async function page(email, art, print) {
    const e = who(email),
      code = looks.get(`${e} ${art} ${print}`),
      a = code !== undefined && get(e, art);
    return a && !a.held && !barred(e, art, code) ? pageOf(code) : null;
  }
  return { compare, join, page, ask: agent.ask, joinFor: agent.forAgent, joinCheck: agent.check };
}
