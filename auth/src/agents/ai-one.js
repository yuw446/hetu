import { EVOLVE, REMEMBERS, evolvePrompt, readEvolved } from './evolve.js';
import { askKeeping, goesBy, pluggedBlocks } from '../../desk/agents/going-out.js';
import { askGiving } from '../../desk/agents/given-outputs.js';
import { outputsOf } from '../../desk/cords/block-ports.js';
import { makeFitting } from './ai-outputs.js';
import { makeFillIn } from './fill-in.js';
import crypto from 'node:crypto';
import { ROUNDS, WORDS, kitOf, work } from './tooling.js';
import { WORDS as SEARCHING } from '../cards/web-search.js';
import { FORMATS, SYSTEM, promptFor } from '../../desk/agents/minds.js';
import { FROZEN } from '../../desk/cards/frozen-rules.js';
import { inWords } from '../../desk/cards/style-rules.js';
import * as byWords from './by-words.js';
import { looksAt, toolsStop, unlooked } from './ai-takes.js';
import { givesSeveral } from '../../desk/cords/passed.js';
import { WAITS, sources, reaches, onward } from '../../desk/cords/patch.js';
// One card's turn in a chain, from what comes in to what it gives on.

export function makeAiOne(ai) {
  const {
    DAY,
    KEPT,
    RETRY,
    RETRY_LOOP,
    Trouble,
    now,
    q,
    chains,
    changed,
    wrote,
    left,
    layoutOf,
    failed,
    friendsWords,
    pictureFor,
    styleFor,
    styled,
    keep,
    spend,
    park,
    done,
    draw,
    inside,
    choose,
    patiently,
    sendOut,
    callOut,
    toWork,
    lookAgain,
    hold,
    comingIn,
    payer,
    afford,
    pay,
    goRound,
    mindOf,
    tooLate,
    offFor,
    free,
  } = ai;
  const fitting = makeFitting({ Trouble, afford, patiently });
  const fillIn = makeFillIn(ai);
  /** A card that didn't finish: those waiting for it in this chain have nothing new to work from. */
  function cutOff(chain, id, said = 'Didn’t run: a card before it didn’t finish.') {
    const layout = layoutOf(chain.email, chain.board);
    for (const other of chain.waiting.keys())
      if (layout && reaches(onward(layout), id, other)) {
        chain.waiting.delete(other);
        failed(chain.email, other, said);
      }
  }
  /** Run one card, then those next in line. Never throws. had: what it was going to send, when it has waited for its computer. */
  async function one(chain, id, why, layout, had = null) {
    const { email } = chain,
      abort = new AbortController(),
      me = { why, at: now(), run: crypto.randomUUID().slice(0, 8), partial: '', stop: () => abort.abort() };
    chain.running.set(id, me);
    keep(chain);
    const pane = layout.panes.find((p) => p.id === id);
    if (pane.frozen || pane.wait) {
      const no = pane.frozen ? FROZEN : WAITS;
      await null;
      failed(email, id, no);
      return done(chain, id, { answer: '', problem: no, told: true });
    } // go() is still at work on this board
    // A friend's words in a note of theirs go nowhere until they press this very card (friends/visitors.js). What waited for its computer was let through before it did.
    const unread = !had && friendsWords(email, id, chain.pressed && chain.from === id && ['you', 'said'].includes(why));
    if (unread) {
      await null;
      failed(email, id, unread);
      return done(chain, id, { answer: '', problem: unread, told: true });
    }
    if (pane.app === 'loop') return goRound(chain, pane, why, layout);
    if (pane.app === 'ask') return hold(chain, id, why, layout);
    if (pane.app === 'paint') return draw(chain, pane, why, layout, abort.signal, me, had);
    if (pane.app === 'route') return choose(chain, pane, why, layout, abort.signal, me);
    if (pane.app === 'send') return sendOut(chain, pane, why, layout, abort.signal, me);
    if (pane.app === 'api') return callOut(chain, pane, why, layout, abort.signal, me);
    if (pane.app === 'job') return toWork(chain, pane, why);
    if (pane.app === 'source') return lookAgain(chain, pane, abort.signal);
    if (pane.app === 'chain') return inside(chain, pane, why, layout, abort.signal, me);
    let row = null,
      used = { in: 0, out: 0 },
      counts = 1,
      answer = '',
      problem = '',
      wait = null,
      same = false,
      paid = null;
    // What they wrote to it is for the card they wrote to, and stays there until they pass the result on.
    const say = id === chain.from ? chain.say || '' : '';
    /** Ask its AI, or wait for the computer that's on. */
    const send = async (ask, parts, fills = []) => {
      afford(chain, id);
      const mind = { ...(await mindOf(email, pane)), email },
        off = offFor(email, pane),
        byItself = onPlan(chain, pane, mind, had),
        later = { at: had?.at || now(), why, ask, parts: [...parts], fills, ...(byItself ? { byItself } : {}) };
      if (off) {
        wait = { ...later, on: off };
        return;
      }
      // A message to it doesn't wait for a picture, or fail without one.
      const from = sources(layout, id, 'image')[0],
        none =
          say &&
          !chain.pics?.get(`${id} ${from?.id}`) &&
          !chain.pics?.get(id) &&
          from?.app !== 'paint' &&
          !givesSeveral(from);
      const seen = none
        ? null
        : await pictureFor(chain, id, layout, me, abort.signal, from, !!mind.client).catch((err) => {
            if (say && !abort.signal.aborted) return null;
            throw err;
          });
      if (seen) parts.unshift(seen.part);
      const style = styleFor(email, layout, id);
      // It looks at the pictures of the style too, after the one plugged in: as many as this AI takes. What it doesn't get, it's told of.
      const files = style?.files || [],
        sizes = files.map((f) => f.size),
        refs = files.slice(0, looksAt(mind, sizes, !!seen)),
        unseen = files.length - refs.length;
      if (style && !refs.length && !inWords(style)) throw free(unlooked(mind.name, 0, unseen, false), false);
      if (style)
        parts.push({
          ...styled(style),
          text: [
            inWords(style),
            refs.length &&
              `${refs.length === 1 ? 'A picture' : `${refs.length} pictures`} to go by ${refs.length === 1 ? 'is' : 'are'} attached${seen ? `, after the ${seen.others?.length ? 'ones' : 'one'} to look at` : ''}.`,
            unseen &&
              `${unseen === 1 ? 'A picture' : `${unseen} pictures`} of this style ${unseen === 1 ? 'isn’t' : 'aren’t'} attached, so you can’t see ${unseen === 1 ? 'it' : 'them'}.`,
          ]
            .filter(Boolean)
            .join('\n'),
        });
      const current = pane.evolve ? q.get.get(email, id)?.answer || '' : '';
      const before = pane.evolve
        ? q.history
            .all(email, id, KEPT)
            .filter((r) => r.why === 'said' && !r.problem)
            .slice(0, REMEMBERS)
            .reverse()
        : [];
      // Searching the web, for a card that may and that nothing private has reached (web-search.js). It has no other tools then.
      const plain = !say && !had && !chain.over && !pane.evolve && !mind.client && !payer(chain, id),
        web = (plain && ai.searches?.kitFor(email, id, { layout, model: mind.model })) || null;
      const kit = web?.kit || kitOf(ai.uses?.toolsFor(email, id) || []);
      if (kit.length && payer(chain, id)) throw free(ai.NO_TOOLS, false);
      const cant = kit.length && mind.client && toolsStop(mind, kit, byItself);
      if (cant) throw free(cant, false);
      if (kit.length && !web && !chain.pressed && !pane.alone && !ai.uses.isOpen(email, chain.board))
        throw free(
          'It can use other cards, so nothing starts it by itself while its board is closed. You can allow that in its prompt page.',
          false,
        );
      // Whether text from outside Hetu is in what it works on. If so, that holds for what it writes too.
      // A past run done over works on what came in then, whatever is plugged in now.
      let outside =
        !!ai.uses &&
        (ai.uses.reached(email, id) ||
          (chain.over?.card === id && chain.over.outside !== 0) ||
          (!!pane.evolve && (ai.uses.outside(email, id) || before.some((r) => r.outside))));
      let raw = '';
      // The blocks of its answer that go to other cards keep their names, which came from an answer of its own: so that one's words are in this run too.
      // Its outputs are asked for where it's written (ai-asking.js), or here when it writes in the form of a card that evolves.
      const blocks = pluggedBlocks(layout, pane),
        outputs = outputsOf(pane),
        kept = askKeeping(ask, blocks),
        asked = pane.evolve && outputs.length ? `${kept}\n\n${askGiving(outputs)}` : kept;
      if (pane.blocks?.length) outside ||= !!ai.uses?.outside(email, id);
      const wording = !pane.evolve
        ? { prompt: promptFor(asked, parts), onText: (t) => wrote(chain, id, me, t) }
        : {
            prompt: evolvePrompt({ ask: asked, parts, current, before, say }),
            system: EVOLVE,
            onText: (t) => {
              raw += t;
              const { result } = readEvolved(raw);
              if (result && result.length > me.partial.length && result.startsWith(me.partial))
                wrote(chain, id, me, result.slice(me.partial.length));
            },
          };
      row = q.start.run(email, id, now(), why, say || ask, JSON.stringify([...parts, ...fills])).lastInsertRowid;
      q.stain.run(outside ? 1 : 0, row);
      q.runBy.run(mind.name, row);
      spend(chain, 1);
      paid = pay(chain, id, row);
      let begun = false,
        got,
        spentBefore = { in: 0, out: 0, uses: [] };
      const what = {
          prompt: wording.prompt,
          image: seen?.image,
          kept: seen?.kept,
          file: seen?.file,
          files: [...(seen?.others || []), ...refs],
        },
        how = {
          waits: paid ? RETRY_LOOP : RETRY,
          ...(wording.system ? { system: wording.system } : {}),
          onText: wording.onText,
          ...(pane.evolve ? {} : { outputs }),
          onUse: (u) => {
            used = { in: spentBefore.in + u.in, out: spentBefore.out + u.out, uses: [...spentBefore.uses, ...u.uses] };
          },
        };
      /** One more call in this run: it counts, and what it writes takes the place of what was written. */
      const oneMore = (n) => {
        counts = n;
        q.rounds.run(n, row);
        spend(chain, 1);
        spentBefore = used;
        raw = '';
        me.partial = '';
        me.run = crypto.randomUUID().slice(0, 8);
        changed(chain);
      };
      const budget = () =>
        Math.min(left(email), (pane.rounds || ROUNDS.usual) - q.countOf.get(email, id, now() - DAY).n);
      try {
        if (!kit.length) got = await patiently(mind, what, abort.signal, how);
        else {
          if (budget() < 0)
            throw free(
              `It has had its ${pane.rounds || ROUNDS.usual} steps for these 24 hours. Try again later, or allow more in its prompt page.`,
              false,
            );
          got = await work({
            kit,
            signal: abort.signal,
            outside,
            now,
            results: mind.client ? byWords.resultsOf : FORMATS[mind.format].results,
            ...(mind.client ? { ...byWords.PLAN, words: byWords } : {}),
            left: () => budget() + (begun ? 0 : 1), // the first round was counted when the run was written down
            begin: (n) => {
              begun = true;
              if (n > 1) oneMore(n);
            },
            ask: (round) =>
              patiently(mind, what, abort.signal, {
                ...how,
                system: `${wording.system || SYSTEM}\n\n${web ? SEARCHING : WORDS}`,
                ...round,
              }),
            use: (card, inputs, more) =>
              web
                ? web.use(card, inputs, more)
                : ai.uses.useFor(email, id, { card, inputs }, { ...more, readOnly: !!mind.client }),
            onOutside: () => {
              outside = true;
              q.stain.run(1, row);
              ai.uses?.mark(email, id);
            },
            step: (all) => {
              me.steps = structuredClone(all);
              q.steps.run(JSON.stringify(all), row);
              changed(chain);
            },
          });
          outside = got.outside;
        }
      } catch (err) {
        // Cards were used already, so it isn't begun again when that computer is back, and no other AI takes over.
        if (mind.client && counts > 1 && err instanceof Trouble && !abort.signal.aborted)
          throw Object.assign(
            new Trouble(`${err.message} It had used cards by then, so it doesn’t begin again by itself.`),
            {
              free: err.free,
            },
          );
        // It turned out to be asleep: the run counts for nothing, and waits like the others.
        const gone = err.free && !abort.signal.aborted && offFor(email, pane);
        if (!gone) throw err;
        if (paid) {
          paid.spent--;
          paid = null;
        }
        spend(chain, -1);
        q.end.run(now(), '', `${gone} didn’t answer, so it waited.`, 0, 0, 0, row);
        row = null;
        wait = { ...later, on: gone };
        return;
      }
      if (pane.evolve) {
        // Half a result would take the place of a whole one.
        if (got.cut)
          throw new Trouble(
            `The new version was too long for ${mind.name} to finish${current ? ', so the last one stays' : ''}.`,
          );
        const { said, result } = readEvolved(got.answer, true);
        q.said.run(said.slice(0, 2000), row);
        q.stain.run(outside ? 1 : 0, row);
        answer = result || current;
        same = !result || result === current;
        if (!answer && !say) throw new Trouble(said || `${mind.name} had nothing to write.`);
        if (same) {
          q.problem.run('', now(), email, id);
          return;
        }
        q.save.run(email, id, q.get.get(email, id)?.ask || '', now());
      }
      if (!pane.evolve && outputs.length)
        got = await fitting({
          ...{ mind, what, how, outputs, got, signal: abort.signal, run: { chain, id } },
          wrote: (text) => {
            answer = text;
          },
          again: () => {
            if (paid) paid = pay(chain, id, row);
            oneMore(counts + 1);
          },
        });
      answer = answer || got.answer;
      q.answer.run(
        answer,
        now(),
        got.cut ? 'The answer reached the length limit and was cut off.' : '',
        now(),
        email,
        id,
      );
      q.by.run(mind.name, email, id);
      if (ai.uses) {
        q.stain.run(outside ? 1 : 0, row);
        ai.uses.mark(email, id, outside);
      }
    };
    try {
      await null; // go() is still at work on this board
      const kept = ((pane.pinned && !say) || (chain.pass && id === chain.from)) && q.get.get(email, id)?.answer;
      if (kept) {
        answer = kept;
        return;
      } // pinned: what it has goes on as it is (finally, below)
      if (had?.late) throw tooLate(had, email, pane);
      if (had) {
        await send(had.ask, had.parts, had.fills);
        return;
      }
      if (pane.app === 'leave') {
        counts = 0;
        answer = (await comingIn(chain, layout, id)).map((p) => p.text.trim()).join('\n\n');
        q.arrived.run(answer, now(), now(), email, id);
        return;
      }
      // What's plugged into its prompt inlet is the prompt; the typed one is for when nothing has come in there.
      const typed = q.get.get(email, id)?.ask.trim(),
        whole = (await comingIn(chain, layout, id, 'prompt')).map((p) => p.text.trim()).join('\n\n');
      const { ask, fills } =
        whole || !typed
          ? { ask: whole, fills: [] }
          : await fillIn(chain, layout, pane, typed).catch((err) => {
              if (say) return { ask: typed, fills: [] };
              throw err;
            });
      if (!ask && !say) throw new Trouble('Write what it should do first.');
      const parts =
        chain.over?.card === id
          ? chain.over.parts.filter((p) => !p.picture && !p.into && !p.style)
          : await comingIn(chain, layout, id);
      if (abort.signal.aborted) throw new Trouble('Stopped.');
      await send(ask, parts, fills);
    } catch (err) {
      problem = abort.signal.aborted ? 'Stopped.' : err instanceof Trouble ? err.message : 'Something went wrong here.';
      if (!abort.signal.aborted && !(err instanceof Trouble)) console.error('semantic card:', err);
      if (err.free) {
        counts -= 1;
        if (paid) paid.spent--;
        if (row !== null) spend(chain, -1);
      } // the call that was turned away; those before it count
      failed(email, id, problem, err);
    } finally {
      if (wait) park(chain, id, wait);
      else
        done(chain, id, {
          ...{ row, answer, problem, used, counts, same, stays: !!chain.say && id === chain.from },
          outlets: goesBy(
            layoutOf(email, chain.board)?.panes.find((p) => p.id === id),
            answer,
          ),
        });
    }
  }
  /** A person's own Claude plan is for what they ask themselves. A run that nobody pressed, or a second time round in one that
   *  somebody did (a loop), uses it only when the card is set to. waited: what it kept when it had to wait. Answers whether it runs by itself. */
  function onPlan(chain, pane, mind, waited = null) {
    if (!mind.plan) return false;
    let first = chain;
    for (let up; first.parent && (up = chains.find((c) => c.id === first.parent.chain));) first = up;
    const key = `${chain.board}/${pane.id}`,
      again = !waited && first.planned?.includes(key);
    const byItself = !chain.pressed || again || !!waited?.byItself;
    if (byItself && !pane.auto)
      throw Object.assign(
        new Trouble(
          pane.app === 'ai'
            ? 'This card uses your Claude plan only when you press Run. To let timers and loops use it, open its model settings.'
            : 'Your Claude plan is only for runs you start yourself. Choose another AI for this card.',
        ),
        { free: true },
      );
    first.planned = [...new Set([...(first.planned || []), key])];
    keep(first);
    return byItself;
  }

  return { cutOff, one, onPlan };
}
