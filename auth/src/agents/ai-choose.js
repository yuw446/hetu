import { haltedFor } from './halt.js';
import { paidBy } from './usage.js';
import { promptFor } from '../../desk/agents/minds.js';
import { SURE, asksOne, askedOf, goesBy, listed } from '../../desk/cords/switch-rules.js';
// Choosing a way for an If card, and asking an AI again when it was busy.

const outletOf = (way) => (way ? `r${way}` : 'else');
const ASIDE = 'xray'; // the card its runs are counted under

export function makeAiChoose(ai) {
  const {
    halted,
    matches,
    RETRY,
    RETRY_LOOP,
    Trouble,
    counted,
    now,
    usage,
    pause,
    q,
    who,
    left,
    failed,
    limit,
    spend,
    onPlan,
    done,
    comingIn,
    afford,
    pay,
    mindOf,
    notFor,
    pick,
    write,
    free,
  } = ai;
  /** An If or a Switch: find the first way that fits what came in, by its words or by asking an AI, and send it out there. */
  async function choose(chain, pane, why, layout, signal, me) {
    const { email } = chain,
      { id } = pane,
      ways = askedOf(pane),
      question = (asksOne(pane) && pane.question?.trim()) || '';
    let row = null,
      used = { in: 0, out: 0 },
      counts = 0,
      text = '',
      problem = '',
      outlet = 'else',
      sure = null,
      by = '',
      paid = null;
    try {
      const parts = await comingIn(chain, layout, id);
      text = parts.map((p) => p.text.trim()).join('\n\n');
      if (!ways.some(Boolean)) throw new Trouble('Write what to look for first.');
      if (signal.aborted) throw new Trouble('Stopped.');
      let mind = null;
      if (asksOne(pane)) {
        afford(chain, id);
        mind = { ...(await mindOf(email, pane)), email };
        onPlan(chain, pane, mind);
        counts = 1;
      }
      row = q.start.run(email, id, now(), why, listed(pane), JSON.stringify(parts)).lastInsertRowid;
      if (mind?.decides) {
        q.runBy.run(mind.name, row);
        spend(chain, 1);
        paid = pay(chain, id, row);
        const got = await patiently(
          mind,
          { ways, question, parts: parts.map((p) => ({ from: p.title, text: p.text })) },
          signal,
          {
            waits: paid ? RETRY_LOOP : RETRY,
            onUse: (u) => {
              used = u;
            },
          },
          pick,
        );
        // Not sure enough: out by Not sure when something is plugged in there, or else by the last way, as when none fits.
        const enough = got.sure >= (pane.sure ?? SURE);
        outlet = enough
          ? outletOf(got.way)
          : layout.cables.some((c) => c.from === id && c.out === 'unsure')
            ? 'unsure'
            : 'else';
        sure = ways.length < 2 && !got.way ? 1 - got.sure : got.sure;
        by = `${mind.name}, ${Math.floor(got.sure * 100)}% sure${enough ? '' : ` of ${got.way ? `way ${got.way}` : 'none'}, too little`}`;
        q.runBy.run(by, row);
      } else if (mind) {
        by = mind.name;
        q.runBy.run(by, row);
        spend(chain, 1);
        paid = pay(chain, id, row);
        const ask = `${question ? `The question about the incoming text: ${question}\nDecide which of these answers fits best. Their order means nothing. If none really answers it, take 0.` : 'Decide which of these descriptions fits the incoming text. If several do, take the first.'}\n${ways
          .map((w, i) => (w ? `${i + 1}. ${w}` : ''))
          .filter(Boolean)
          .join('\n')}\n0. None of them\nAnswer with the number alone.`;
        const said = (
          await patiently(mind, { prompt: promptFor(ask, parts) }, signal, {
            waits: paid ? RETRY_LOOP : RETRY,
            onText: () => {},
            onUse: (u) => {
              used = u;
            },
            effort: 'low',
          })
        ).answer.trim();
        const way = Number(/^\d{1,2}\b/.exec(said)?.[0] ?? -1);
        if (way < 0 || way > ways.length) throw new Trouble(`${mind.name} didn’t pick one of the ways.`);
        outlet = outletOf(way);
      } else outlet = outletOf(ways.findIndex((w) => matches(w, text)) + 1);
      q.arrived.run(text, now(), now(), email, id);
      q.way.run(outlet, sure, email, id);
      if (by) q.by.run(by, email, id);
    } catch (err) {
      problem = signal.aborted ? 'Stopped.' : err instanceof Trouble ? err.message : 'Something went wrong here.';
      if (!signal.aborted && !(err instanceof Trouble)) console.error('a switch:', err);
      if (err.free) {
        counts = 0;
        if (paid) paid.spent--;
        spend(chain, -1);
      }
      failed(email, id, problem, err);
    }
    done(chain, id, { row, answer: text, problem, used, counts, outlet, outlets: goesBy(outlet) });
  }
  /** Ask an AI, and again after a pause or two when it's busy or can't be reached. */
  async function patiently(mind, what, signal, how, call = write) {
    const { asks } = mind;
    const once = async () => {
      // A pause can be long: the key may have been unplugged or paused in the meantime.
      const no = asks && notFor(mind.email, asks.pane, asks.use);
      if (no) throw free(no, false);
      let uses = [];
      const count = (more) => {
        if (asks) counted(mind.email, asks.want, { card: asks.use.card, uses, ...more });
      };
      try {
        const got = await call(mind, what, signal, {
          ...how,
          onUse: (u) => {
            uses = paidBy(mind, u.uses || []);
            how.onUse({ ...u, uses });
          },
        });
        count({});
        return got;
      } catch (err) {
        if (!signal.aborted || uses.length) count({ failed: 1, refused: !!err.keyless });
        throw err;
      }
    };
    for (const ms of how.waits || RETRY) {
      try {
        return await once();
      } catch (err) {
        if (!err.again || signal.aborted) throw err;
      }
      await pause(ms, signal);
    }
    return once();
  }
  /** One request outside a chain, for a card of Hetu's own that asks with words of its own (repo.js): { answer } or { problem }.
   *  It has no tools, so an answer is all that can come of it. It counts as a run and is in what the card used, like any other. */
  async function ask(email, { board, card, system, prompt }) {
    if (halted(email)) return { problem: haltedFor(email) };
    const e = who(email);
    let row = null,
      used = { in: 0, out: 0 },
      answer = '',
      problem = '',
      counts = 1;
    try {
      if (!left(e)) throw new Trouble(limit(e));
      const mind = { ...(await mindOf(e, { id: card })), email: e };
      row = q.start.run(e, card, now(), 'you', '', '[]').lastInsertRowid;
      const got = await patiently(mind, { prompt }, new AbortController().signal, {
        system,
        onText: () => {},
        onUse: (u) => {
          used = u;
        },
      });
      if (got.cut) throw new Trouble('The answer was too long and was cut off.');
      answer = got.answer;
    } catch (err) {
      problem = err instanceof Trouble ? err.message : 'Something went wrong here.';
      if (!(err instanceof Trouble)) console.error('semantic card:', err);
      if (err.free) counts = 0;
    }
    if (row !== null) q.end.run(now(), '', problem, used.in, used.out, counts, row);
    if (row !== null) usage.add(e, { board, card, uses: used.uses, runs: counts, failed: problem ? 1 : 0 });
    return problem ? { problem } : { answer };
  }
  /**
   * One question about a board (xray.js), asked of the AI the page named: { answer, cut, cost } or { problem, stopped? }. It has no tools, it isn't tried
   * again, and a computer that's off is said so at once. It counts as a run, and nothing of what was asked or answered is kept or logged: only that there was one.
   */
  async function aside(email, { board, who: as, model: which, system, prompt }, { signal, onText }) {
    const e = who(email);
    let row = null,
      used = { in: 0, out: 0 },
      got = null,
      problem = '',
      stopped = false,
      counts = 1;
    try {
      if (!left(e)) throw new Trouble(limit(e));
      const mind = {
        ...(await mindOf(e, {
          id: ASIDE,
          app: 'ai',
          hurry: true,
          ...(as === 'claude' ? {} : { who: as }),
          ...(which ? { model: which } : {}),
        })),
        email: e,
        quiet: true,
      };
      row = q.start.run(e, ASIDE, now(), 'you', '', '[]').lastInsertRowid;
      got = await patiently(mind, { prompt }, signal, {
        system,
        waits: [],
        effort: 'low',
        onText,
        onUse: (u) => {
          used = u;
        },
      });
    } catch (err) {
      stopped = signal.aborted;
      problem = stopped ? 'Stopped.' : err instanceof Trouble ? err.message : 'Something went wrong here.';
      if (!stopped && !(err instanceof Trouble)) console.error('x-ray:', err?.name);
      if (err.free) counts = 0;
    }
    const uses = used.uses || [],
      cost = uses.some((u) => u.cost === null) ? null : uses.reduce((n, u) => n + (u.cost || 0), 0);
    if (row !== null) {
      q.end.run(now(), '', problem ? 'It didn’t answer.' : '', used.in, used.out, counts, row);
      usage.add(e, { board, card: ASIDE, uses, runs: counts, failed: problem && !stopped ? 1 : 0 });
    }
    return problem ? { problem, stopped } : { answer: got.answer, cut: got.cut, cost };
  }

  return { choose, patiently, ask, aside };
}
