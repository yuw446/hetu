import { PAINTERS, PAINTER, usualModel } from '../cards/painters.js';
import { PAINTS } from '../../desk/cards/style-rules.js';
import { asksOne, roundsOf, roundOf, sources, nextInLine, setOff } from '../../desk/cords/patch.js';
// Loops: their rounds, what they may cost, and when they end.

export function makeAiRounds(ai) {
  const {
    DAY,
    KEPT_ROUNDS,
    Trouble,
    album,
    trail,
    now,
    q,
    chains,
    left,
    boardsOf,
    layoutOf,
    failed,
    styleFor,
    limit,
    keep,
    goOn,
    done,
    comingIn,
    joinedInto,
    NO_TOOLS,
    stopped,
    free,
  } = ai;
  /** The most AI runs these steps can make in one go, on the boards of their Chain cards too. drawn: told how many of them are pictures, and what those cost, about. */
  function costOf(email, layout, steps, inside = [], drawn = { pictures: 0, about: 0 }) {
    let n = 0;
    for (const id of steps) {
      const p = layout.panes.find((x) => x.id === id);
      if (p.app === 'loop') throw new Trouble('A Loop can’t go round inside another Loop.');
      const kept = ['ai', 'paint'].includes(p.app) && p.pinned && q.get.get(email, id)?.answer;
      if (p.app === 'ai' && !kept && ai.uses?.toolsFor(email, id).length) throw new Trouble(NO_TOOLS);
      if (['ai', 'paint'].includes(p.app)) {
        if (kept && (p.app === 'ai' || album?.has(email, kept))) continue;
        n++;
        if (p.app === 'paint') {
          drawn.pictures++;
          const m = PAINTERS[p.who || PAINTER]?.models[p.model || usualModel(p.who || PAINTER)],
            into = joinedInto(email, layout, id) + Math.min(PAINTS, styleFor(email, layout, id)?.files.length || 0);
          drawn.about += m ? m.about[p.fine ? 1 : 0] + into * m.start : 0;
        }
      } else if (p.app === 'route') n += asksOne(p) ? 1 : 0;
      else if (p.app === 'chain') {
        const b = boardsOf(email).find((x) => x.id === p.board);
        if (!b || inside.includes(b.id)) continue; // that card will say what's wrong when it runs
        const all = new Set(),
          next = b.layout.panes.filter((x) => x.app === 'enter').flatMap((x) => setOff(b.layout, x.id));
        while (next.length) {
          const x = next.pop();
          if (!all.has(x)) {
            all.add(x);
            next.push(...nextInLine(b.layout, x));
          }
        }
        n += costOf(email, b.layout, all, [...inside, b.id], drawn);
      }
    }
    return n;
  }
  /** What a loop is about to do: { rounds, per, most } (the most AI runs, in a round and in all), or { problem }. resume: from where
   *  it stopped, which saved then holds. */
  function planOf(email, layout, pane, resume = false) {
    const steps = roundOf(layout, pane.id),
      rounds = roundsOf(pane);
    if (!steps.size) return { problem: 'Plug Round into the first card of a round.' };
    if (!sources(layout, pane.id, 'back').length) return { problem: 'Plug the last card of a round into Result.' };
    const saved = resume ? JSON.parse(q.loop.get(email, pane.id)?.doc || 'null') : null;
    if (resume && !(saved?.round <= rounds)) return { problem: 'There’s nothing to go on with.' };
    try {
      const drawn = { pictures: 0, about: 0 },
        per = costOf(email, layout, steps, [], drawn),
        left = resume ? rounds - saved.round + 1 : rounds;
      return {
        rounds,
        per,
        saved,
        most: per * left,
        ...(drawn.pictures
          ? { pictures: drawn.pictures * left, about: Math.ceil(drawn.about * left * 100 - 1e-6) / 100 }
          : {}),
      };
    } catch (err) {
      if (err instanceof Trouble) return { problem: err.message };
      throw err;
    }
  }
  /** Write down that somebody allowed a loop its runs, before any is made. Answers what to say when it couldn't be, and then the loop doesn't start. */
  function allowing(email, board, card, runs, asked) {
    try {
      trail.act({
        do: 'answer',
        card,
        board,
        about: ['loop'],
        by: 'person',
        who: email,
        said: 'yes',
        runs,
        ...(asked ? { asked } : {}),
        answered: now(),
      });
      return null;
    } catch (err) {
      if (err.unwritten) return { status: 503, error: err.message };
      throw err;
    }
  }
  /** Why what was allowed isn't enough, or ''. */
  const short = (plan, approve) =>
    Number(approve) >= plan.most
      ? ''
      : `It can now make up to ${plan.most} AI runs. Check that, and press Start again.`;
  const roundText = (st) =>
    [`Round ${st.round} of ${st.of}.`, st.start, st.last && `What the last round gave:\n\n${st.last}`]
      .filter(Boolean)
      .join('\n\n');
  function loopState(email, layout, pane, mine) {
    const st = mine.map((c) => c.loops.get(pane.id)).find(Boolean),
      plan = planOf(email, layout, pane),
      more = st ? {} : planOf(email, layout, pane, true);
    return {
      ...(plan.problem
        ? { problem: plan.problem }
        : { per: plan.per, most: plan.most, ...(plan.pictures ? { pictures: plan.pictures, about: plan.about } : {}) }),
      ...(st
        ? {
            going: {
              round: st.round,
              of: st.of,
              spent: st.spent,
              budget: st.budget,
              prompt: st.prompt,
              ...(st.held ? { held: true } : {}),
            },
          }
        : {}),
      ...(more.saved
        ? {
            goOn: {
              round: more.saved.round,
              most: more.most,
              ...(more.pictures ? { pictures: more.pictures, about: more.about } : {}),
            },
          }
        : {}),
    };
  }
  /** The loop that pays for a card's AI runs, or null. On the board of a Chain card, it may be the one that card is in. */
  function payer(chain, id) {
    const layout = layoutOf(chain.email, chain.board);
    for (const [loop, st] of chain.loops) if (layout && roundOf(layout, loop).has(id)) return { chain, st };
    const up = chain.parent && chains.find((c) => c.id === chain.parent.chain);
    return up ? payer(up, chain.parent.card) : null;
  }
  const allUsed = (st) => `The loop has made all ${st.budget} AI runs you allowed.`;
  /** Throws when there are no runs left to pay for this card's. */
  function afford(chain, id) {
    const by = payer(chain, id);
    if (by ? by.st.spent >= by.st.budget : !left(chain.email))
      throw new Trouble(by ? allUsed(by.st) : limit(chain.email));
  }
  /** Count a run that's about to be made towards its loop, before anything is sent. Answers that loop, or null. */
  function pay(chain, id, row) {
    const by = payer(chain, id);
    if (!by) return null;
    if (by.st.spent >= by.st.budget) {
      q.end.run(now(), '', '', 0, 0, 0, row);
      throw free(allUsed(by.st), false);
    } // nothing was asked
    by.st.spent++;
    q.byLoop.run(row);
    keep(by.chain);
    return by.st;
  }
  /** A chain came to a loop, or a round of it is over. Never throws. */
  async function goRound(chain, pane, why, layout) {
    const { email } = chain,
      { id } = pane,
      st = chain.loops.get(id);
    try {
      await null; // go() is still at work on this board
      if (st) return await roundOver(chain, pane, layout, st);
      const { approve } = chain,
        plan = planOf(email, layout, pane, chain.goOn && id === chain.from);
      if (plan.problem) throw new Trouble(plan.problem);
      const parts = plan.saved ? [] : await comingIn(chain, layout, id),
        text = parts.map((p) => p.text.trim()).join('\n\n');
      const first = plan.saved
        ? ''
        : (await comingIn(chain, layout, id, 'prompt', roundOf(layout, id))).map((p) => p.text.trim()).join('\n\n');
      if (chain.ended || !chain.running.has(id)) return;
      if (id === chain.from && !short(plan, approve || 0)) return begin(chain, pane, layout, plan, text, first);
      chain.running.delete(id);
      chain.held.set(id, { at: now(), why, parts, text, first });
      keep(chain);
      goOn(email, chain.board);
    } catch (err) {
      if (chain.ended || !chain.running.has(id)) return;
      if (!(err instanceof Trouble)) console.error('a loop:', err);
      const said = err instanceof Trouble ? err.message : 'Something went wrong here.';
      if (st) {
        stopped(chain, id, st, said);
        chain.loops.delete(id);
      } else failed(email, id, said);
      done(chain, id, { answer: '', problem: said, told: !!st && !!chain.trouble }); // the card in it that failed was counted then
    }
  }
  /** Start the first round, now that it's allowed plan.most runs. first: the prompt to start with, from a note say. */
  function begin(chain, pane, layout, plan, text, first = '') {
    const { saved } = plan,
      { id } = pane;
    const st = saved
      ? { ...saved, of: plan.rounds, budget: saved.spent + plan.most }
      : { round: 1, of: plan.rounds, budget: plan.most, spent: 0, start: text, last: '', prompt: first };
    q.saveLoop.run(chain.email, id, JSON.stringify(st));
    if (!saved) q.arrived.run('', now(), now(), chain.email, id);
    else failed(chain.email, id, '');
    q.way.run('', null, chain.email, id);
    chain.loops.set(id, st);
    nextRound(chain, id, layout);
  }
  function nextRound(chain, id, layout) {
    for (const x of roundOf(layout, id)) {
      delete chain.given[x];
      delete chain.out[x];
    }
    chain.trouble = undefined;
    chain.running.delete(id);
    for (const x of nextInLine(layout, id, 'round')) chain.waiting.set(x, 'round');
    keep(chain);
    goOn(chain.email, chain.board);
  }
  async function roundOver(chain, pane, layout, st) {
    const { email } = chain,
      { id } = pane;
    const read = async (inlet) => {
      const all = await comingIn(chain, layout, id, inlet);
      return all.map((p) => (all.length > 1 ? `**${p.title}**\n\n${p.text.trim()}` : p.text.trim())).join('\n\n');
    };
    const [back, better, enough] = [await read('back'), await read('prompt'), await read('enough')];
    if (chain.loops.get(id) !== st) return; // stopped meanwhile
    const result = enough || back;
    if (!result) throw new Trouble(chain.trouble || 'Nothing came back to Result.');
    const row = q.start.run(email, id, now(), 'round', `Round ${st.round} of ${st.of}`, '[]').lastInsertRowid;
    q.end.run(now(), result, '', 0, 0, 0, row);
    q.trim.run(email, id, now() - DAY, email, id, KEPT_ROUNDS);
    st.last = result;
    if (better) st.prompt = better;
    st.round++;
    q.arrived.run(result, now(), now(), email, id);
    if (enough) q.dropLoop.run(email, id);
    else q.saveLoop.run(email, id, JSON.stringify(st)); // with more rounds set, it can go on from its end too
    if (!enough && st.round <= st.of) {
      // Something plugged into Wait has more than it can take: the next round waits, and nothing is paid for meanwhile.
      if (!(st.held = !!(await read('wait'))) || chain.loops.get(id) !== st)
        return chain.loops.get(id) === st ? nextRound(chain, id, layout) : undefined;
      chain.running.delete(id);
      keep(chain);
      return goOn(email, chain.board);
    }
    chain.loops.delete(id);
    q.way.run('done', null, email, id);
    done(chain, id, { answer: result, outlet: 'done' });
  }
  const checking = new Set(); // loops whose Wait is being read
  /** Go on with a loop that waits, once nothing comes into its Wait any more. Never throws. */
  async function goesOn(chain, id) {
    const st = chain.loops.get(id);
    if (checking.has(st)) return;
    checking.add(st);
    try {
      const layout = layoutOf(chain.email, chain.board),
        more = await comingIn(chain, layout, id, 'wait');
      if (chain.ended || chain.loops.get(id) !== st || more.length) return;
      st.held = false;
      nextRound(chain, id, layoutOf(chain.email, chain.board));
    } catch (err) {
      if (!(err instanceof Trouble)) console.error('a loop:', err);
    } finally {
      // it can't be read just now: looked at again later
      checking.delete(st);
    }
  }

  return { planOf, allowing, short, roundText, loopState, payer, afford, pay, goRound, begin, goesOn };
}
