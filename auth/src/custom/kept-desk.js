// The tests that stay with a card, on Fran's own desk: the list, what the open pages say of it, and what Fran presses (kept-tests.js).
import { seenIn } from '../../desk/cards/shape-rules.js';
import { inWords } from '../../desk/custom/kept-words.js';
import { withoutKeys } from '../agents/xray.js';
import { NOT_KEPT, docOf, judge, nameOf } from './kept-judge.js';
import { PINS } from './kept-pin.js';
import { MAX_TEXT, No } from './tryout-steps.js';

const bad = (error, status = 400) => ({ status, error });

/** core: the inside of kept-tests.js. */
export function keptOnDesk({
  made,
  tryouts,
  told,
  L,
  q,
  lower,
  shut,
  running,
  testsOf,
  wentOf,
  clean,
  run,
  within,
  roomFor,
  tried,
  add,
  change,
}) {
  /** Whether a test that fails is only newer than the code, since Fran went back to an older version. */
  function older(e, id) {
    const back = made.versionsOf(e, id).at(-1)?.back;
    return (t) => back !== undefined && t.since > back;
  }
  function list(email, id) {
    const e = lower(email),
      v = made.get(e, id);
    if (!v) return bad('This artifact was deleted.', 404);
    const tests = testsOf(e, id),
      went = wentOf(e, id, 'now', tests),
      isNewer = older(e, id);
    const ran = went && ['passed', 'failed'].includes(went.state);
    return {
      status: 200,
      version: v.version,
      ports: v.ports,
      held: !!v.held,
      most: L.tests,
      ran: went?.state || (running.has(`${e} ${id} now`) ? 'running' : ''),
      why: went?.why || '',
      tests: tests.map((t) => {
        const f = went?.failed?.find((x) => x.test === t.test);
        return {
          test: t.test,
          name: t.name,
          words: inWords(t.doc, v.ports),
          by: t.by,
          since: t.since,
          is: !ran
            ? ''
            : f
              ? isNewer(t)
                ? 'newer'
                : 'failed'
              : went.unsteady?.includes(t.name)
                ? 'unsteady'
                : 'passed',
          ...(f ? { say: f.say } : {}),
          ...(t.private ? { private: true } : {}),
          ...(t.ask ? { ask: t.ask.gone ? { gone: true } : { words: inWords(t.ask.doc, v.ports) } } : {}),
        };
      }),
    };
  }
  /** What the open pages hear with every look: { artifact: { n, asks, now, offer } }. */
  function state(email) {
    const e = lower(email),
      out = {};
    for (const { id, n } of q.ids.all(e)) {
      const v = made.get(e, id);
      if (!v) continue;
      const tests = testsOf(e, id),
        w = made.waitsOn(e, id),
        isNewer = older(e, id);
      const fails = (went) => ({
        is: went.state,
        of: went.of,
        failed: (went.failed || []).map(({ test, name, say }) => ({ test, name, say })),
      });
      const now_ = wentOf(e, id, 'now', tests),
        waits = w && wentOf(e, id, 'offer', tests),
        failed =
          now_?.state === 'failed' ? now_.failed.filter((f) => !isNewer(tests.find((t) => t.test === f.test))) : [];
      out[id] = {
        n,
        ...(tests.some((t) => t.ask) ? { asks: tests.filter((t) => t.ask).length } : {}),
        ...(failed.length ? { now: { ...fails({ ...now_, failed }), version: v.version } } : {}),
        ...(w
          ? {
              offer: {
                id: w.id,
                only: w.only === 'tests',
                ...(running.has(`${e} ${id} offer`)
                  ? { is: 'running', of: n }
                  : waits
                    ? fails(waits)
                    : { is: '', of: n }),
              },
            }
          : {}),
      };
    }
    return out;
  }
  const oneOf = (e, id, test) => {
    const t = testsOf(e, id).find((x) => x.test === test);
    if (!t) throw new No('That test isn’t there any more.');
    return t;
  };
  const AWAY = {
    away: 'Keep the desk in view while it’s tested, then try again.',
    busy: 'Another card is being tested. Try again in a moment.',
    silent: 'The card didn’t answer. Its code may never end.',
  };
  const DOES = {
    /** Fill in a new test: what comes out of the card now for these steps. */
    async try(e, id, v, b) {
      const saved = b.card && !b.empty ? seenIn(made.card(e, String(b.card)).state) : null,
        fits = saved !== null && JSON.stringify(saved).length <= MAX_TEXT / 2;
      const got = await tried(
        e,
        id,
        v,
        { steps: b.steps, saved: fits ? saved : undefined },
        { each: false, yes: true },
      );
      if (got.state !== 'done') return bad(AWAY[got.state] || AWAY.away, 409);
      return { status: 200, expect: got.doc.expect, saved: got.doc.saved ?? null, shows: got.text };
    },
    /** Keep it. sure: also when the card doesn't do that now. */
    async save(e, id, v, b) {
      const name = nameOf(b.name),
        doc = docOf(b, v.ports);
      if (withoutKeys(JSON.stringify(doc)) !== JSON.stringify(doc))
        throw new No('It holds what looks like a key or a secret address, and those aren’t kept in a test.');
      if (testsOf(e, id).some((t) => t.name.toLowerCase() === name.toLowerCase()))
        throw new No('Another test has this name.');
      roomFor(e, id);
      if (!b.sure) {
        const r = await tryouts.series(
          e,
          { artifact: id },
          PINS.map((pin) => ({ pin, ...doc })),
          true,
        );
        if (r.state !== 'done') return bad(AWAY[r.state] || AWAY.away, 409);
        const off = r.results.map((x) => judge(doc, x, v.ports)).find(Boolean);
        if (off)
          return {
            status: 200,
            off: clean(off.error || `${off.out ? `${off.out}: the` : 'The'} card gives ${off.got} now.`),
          };
        if (made.get(e, id)?.version !== v.version) return bad('The card changed meanwhile. Try again.', 409);
        roomFor(e, id);
      }
      add(e, id, name, doc, 'you', v.version, shut(e, id), !b.sure);
      return { ...list(e, id) };
    },
    /** Take what the card does now as right. */
    async right(e, id, v, b) {
      const t = oneOf(e, id, b.test),
        got = await tried(e, id, v, t.doc, { each: t.doc.expect.some((x) => x.step !== undefined), yes: true });
      if (got.state !== 'done') return bad(AWAY[got.state] || AWAY.away, 409);
      if (made.get(e, id)?.version !== v.version) return bad('The card changed meanwhile. Try again.', 409);
      change(e, oneOf(e, id, b.test), t.name, got.doc, 'you', v.version);
      return list(e, id);
    },
    drop(e, id, v, b) {
      q.drop.run(e, id, oneOf(e, id, b.test).test);
      if (!q.any.get(e, id)) q.forgetAll.run(e, id);
      told(e);
      return list(e, id);
    },
    /** Answer what an agent wants to do with one. */
    answer(e, id, v, b) {
      const t = oneOf(e, id, b.test);
      if (!t.ask) return bad('Nothing is asked about it any more.', 409);
      if (b.yes !== true) q.ask.run(null, e, id, t.test);
      else if (t.ask.gone) return DOES.drop(e, id, v, b);
      else change(e, t, t.name, t.ask.doc, 'agent', v.version);
      told(e);
      return list(e, id);
    },
    /** Test the version in use or the one that waits, by a press. In a browser that can't seal a card that's a yes to run this code there. */
    async run(e, id, v, b) {
      const what = b.what === 'offer' ? 'offer' : 'now';
      if (what === 'offer' && made.waitsOn(e, id)?.id !== b.offer)
        return bad('That change isn’t waiting any more.', 409);
      const got = await within(run(e, id, what, true), 50_000);
      if (!got || ['away', 'running'].includes(got.state)) return bad(AWAY.away, 409);
      return list(e, id);
    },
  };
  /** A press on the desk. b: { do, … } as in DOES. */
  async function act(email, id, b) {
    const e = lower(email),
      v = made.get(e, id);
    if (!v) return bad('This artifact was deleted.', 404);
    if (!Object.hasOwn(DOES, b?.do)) return bad('That can’t be done.');
    if (v.held) return bad('This code came from someone else. Let it run on its card first.', 403);
    try {
      return await DOES[b.do](e, id, v, b);
    } catch (err) {
      if (err instanceof No || err instanceof made.No) return bad(err.message.replace(NOT_KEPT, ''));
      throw err;
    }
  }

  return { list, state, act };
}
