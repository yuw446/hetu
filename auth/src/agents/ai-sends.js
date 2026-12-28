import crypto from 'node:crypto';
import { Trouble as Unread } from '../repos/repo.js';
import { FROZEN } from '../../desk/cards/frozen-rules.js';
import { SOURCES, sourceKey } from '../../desk/cards/source-rules.js';
import { WAITS } from '../../desk/cords/patch.js';
// What waits for a person: a text to send outside, and a chain that stops at an Ask card.

export function makeAiSends(ai) {
  const {
    MAX_TRY,
    Trouble,
    tickets,
    sends,
    feeds,
    trail,
    allowed,
    isOwner,
    now,
    away,
    q,
    chains,
    who,
    layoutOf,
    failed,
    keep,
    goOn,
    done,
    comingIn,
    planOf,
    allowing,
    begin,
    short,
    letCall,
  } = ai;
  /** A Send webhook card: what came in goes to its address (sends.js), or waits there for a yes. yes: { text, parts, as }, one that had its yes. */
  async function sendOut(chain, pane, why, layout, signal, me, yes = null) {
    const { email } = chain,
      { id } = pane;
    let row = null,
      answer = '',
      problem = '',
      ask = null;
    try {
      await null; // go() is still at work on this board
      if (!sends)
        throw new Trouble(
          away
            ? 'Sending needs the internet, so this card doesn’t run here.'
            : 'Send webhook cards aren’t set up here.',
        );
      const parts = yes?.parts || (await comingIn(chain, layout, id)),
        text = yes?.text ?? parts.map((p) => p.text.trim()).join('\n\n');
      if (!text && layout.cables.some((c) => c.to === id && c.in === 'text'))
        throw new Trouble('Nothing came in to send yet.');
      const no = sends.check(email, id, text);
      if (no) throw new Trouble(no);
      const as =
          yes?.as ||
          (await sends.wiring(email, id).catch(() => {
            throw new Trouble('A note plugged in here can’t be read just now.');
          })),
        to = sends.info(email, id)?.host || '';
      if (signal.aborted) throw new Trouble('Stopped.');
      if (!yes && !sends.allowed(email, id, as)) {
        ask = { at: now(), why, parts, text, ...question(email, id, as) };
        return;
      }
      row = q.start.run(email, id, now(), why, '', JSON.stringify(parts)).lastInsertRowid;
      q.runBy.run(to, row);
      const got = await sends.send(email, id, text, as);
      if (got.problem) throw new Trouble(got.problem);
      answer = text;
      q.arrived.run(text, now(), now(), email, id);
      q.by.run(to, email, id);
      if (signal.aborted) {
        problem = 'Stopped.';
        failed(email, id, 'Stopped, but this one had gone out already.');
      }
    } catch (err) {
      const gone = err instanceof Trouble;
      problem = signal.aborted ? 'Stopped.' : gone ? err.message : 'Something went wrong here.';
      if (!gone) console.error('send webhook:', err);
      failed(email, id, row !== null && gone ? err.message : problem);
    } finally {
      if (!ask) done(chain, id, { row, answer, problem });
      else if (!chain.ended && chain.running.has(id)) {
        chain.running.delete(id);
        chain.held.set(id, ask);
        failed(email, id, '');
        keep(chain);
        goOn(email, chain.board);
      }
    }
  }
  const owed = new Map(); // Source cards to look again, by email and card
  /** A Source card: ask its source again (sources.js), and hand on what's new. When nothing is, the chain ends here. So it does when it
   *  fails the same way as last time: one that looks every few minutes shouldn't say so each time. */
  async function lookAgain(chain, pane, signal) {
    const { email } = chain,
      { id } = pane;
    // Triggered again right after it looked: once more when that's a while ago (tick), so the last news isn't missed. By hand it looks at once.
    if (feeds?.early(email, pane) && !(chain.pressed && chain.from === id)) {
      owed.set(`${email} ${id}`, { email, board: chain.board, card: id });
      await null;
      return done(chain, id, { stays: true });
    }
    owed.delete(`${email} ${id}`);
    const begun = now(),
      before = q.get.get(email, id)?.problem || '';
    let row = null,
      got = null,
      problem = '';
    try {
      await null; // go() is still at work on this board
      if (!feeds)
        throw new Trouble(
          away ? 'This needs the internet, so it doesn’t run here.' : 'Source cards aren’t set up here.',
        );
      if (!isOwner(email) && !SOURCES[pane.from]?.all)
        throw new Trouble('Source cards are for whoever this Hetu belongs to.');
      const same = () => {
        const p = layoutOf(email, chain.board)?.panes.find((x) => x.id === id);
        return !signal.aborted && !!p && sourceKey(p) === sourceKey(pane);
      };
      got = await Promise.race([
        feeds.check(email, pane, same),
        new Promise((_, no) => {
          signal.addEventListener('abort', () => no(new Trouble('Stopped.')), { once: true });
        }),
      ]);
      q.problem.run('', now(), email, id);
      if (got.changed) {
        row = q.start.run(email, id, begun, chain.from === id ? 'you' : 'chain', '', '[]').lastInsertRowid;
        q.runBy.run(SOURCES[pane.from].name, row);
      }
    } catch (err) {
      const known = err instanceof Trouble || err instanceof Unread;
      problem = signal.aborted ? 'Stopped.' : known ? err.message : 'Something went wrong here.';
      if (!known) console.error('source card:', err);
      failed(email, id, problem, err);
    }
    const again = !!problem && problem === before;
    done(chain, id, {
      row,
      answer: got?.news || '',
      problem,
      told: again,
      stays: again || got?.changed === false,
      ...(got ? { hands: { text: got.text, news: got.news }, outlets: ['text', ...(got.news ? ['news'] : [])] } : {}),
    });
  }
  /** What a Send webhook card asks: where to (to), whether a yes is for this text alone (each), and the question's own number, so that a yes
   *  is only for what was shown. */
  const question = (email, id, as) => ({
    as,
    to: sends.info(email, id)?.host || '',
    each: sends.eachTime(email, id),
    n: crypto.randomBytes(6).toString('hex'),
  });
  /** Yes on a Send webhook card, to the question with that number. It sends that text, and by itself from then on unless each has to be asked about. */
  async function letSend(chain, card, h, n) {
    const { email } = chain,
      changedNow = { status: 409, error: 'Something changed since. Look again before you say yes.' };
    if (!sends || !isOwner(email) || !allowed(email))
      return { status: 403, error: 'Send webhook cards are for whoever this Hetu belongs to.' };
    if (n !== h.n) return changedNow;
    let as;
    try {
      as = await sends.wiring(email, card);
    } catch {
      return { status: 503, error: 'A note plugged in here can’t be read just now. Try again.' };
    }
    if (chain.held.get(card) !== h) return { status: 404, error: 'That one was already answered, or stopped.' };
    if (h.n !== n) return changedNow;
    if (!as) return { status: 409, error: 'Give it an address first.' };
    if (as !== h.as || sends.eachTime(email, card) !== h.each) {
      Object.assign(h, question(email, card, as));
      keep(chain);
      return changedNow;
    }
    try {
      trail.act({
        do: 'answer',
        card,
        board: chain.board,
        about: ['send'],
        by: 'person',
        who: email,
        said: 'yes',
        asked: h.at,
        answered: now(),
      });
      if (!h.each) sends.allow(email, card, as);
    } catch (err) {
      if (err.unwritten) return { status: 503, error: err.message };
      throw err;
    }
    const layout = layoutOf(email, chain.board),
      pane = layout.panes.find((p) => p.id === card),
      abort = new AbortController(),
      me = { why: h.why, run: crypto.randomUUID().slice(0, 8), partial: '', stop: () => abort.abort() };
    chain.held.delete(card);
    chain.running.set(card, me);
    keep(chain);
    sendOut(chain, pane, h.why, layout, abort.signal, me, h);
    return { status: 200 };
  }
  /** A chain has reached an Ask me first card: it waits there, for days if need be, until someone answers. */
  async function hold(chain, id, why, layout) {
    let parts = [],
      problem = '';
    try {
      parts = await comingIn(chain, layout, id);
    } catch (err) {
      problem = err instanceof Trouble ? err.message : 'Something went wrong here.';
    }
    if (chain.ended || !chain.running.has(id)) return;
    if (problem) {
      failed(chain.email, id, problem);
      return done(chain, id, { answer: '', problem });
    }
    chain.running.delete(id);
    chain.held.set(id, { at: now(), why, parts, text: parts.map((p) => p.text.trim()).join('\n\n') });
    keep(chain);
    goOn(chain.email, chain.board);
  }
  /** Answer a card that waits for a yes. Ask me first: yes sends what came in on to the next cards, no ends the chain there.
   *  text: what goes on instead, when it was changed on the card. n: which question it answers, on a Send webhook card.
   *  A loop: yes starts it, with approve, the most AI runs it may make. once: an API call card's yes is for this request alone. */
  function decide(email, board, card, id, yes, text = null, n = '', approve = 0, once = false) {
    const e = who(email),
      chain = chains.find((c) => c.id === id && c.email === e && c.board === board),
      h = chain?.held.get(card);
    if (!h || h.job) return { status: 404, error: 'That one was already answered, or stopped.' };
    if (yes && h.shows) return letCall(chain, card, h, n, once);
    if (yes && h.n) return letSend(chain, card, h, n);
    const layout = layoutOf(e, board),
      pane = layout?.panes.find((p) => p.id === card);
    if (yes && pane?.app === 'loop') {
      if (chains.some((c) => c !== chain && c.email === e && c.loops.has(card)))
        return { status: 409, error: 'It’s going round for an earlier one. Stop that first, or wait.' };
      const plan = pane.frozen || pane.wait ? { problem: pane.frozen ? FROZEN : WAITS } : planOf(e, layout, pane),
        no = plan.problem || short(plan, approve);
      if (no) return { status: 409, error: no };
      const unwritten = allowing(e, board, card, plan.most, h.at);
      if (unwritten) return unwritten;
      chain.held.delete(card);
      chain.running.set(card, { why: h.why, partial: '', stop: () => {} });
      begin(chain, pane, layout, plan, h.text, h.first);
      return { status: 200 };
    }
    if (yes && text !== null) {
      if (typeof text !== 'string' || !text.trim() || text.length > MAX_TRY)
        return { status: 400, error: text?.length > MAX_TRY ? 'That’s too much text.' : 'Write what should go on.' };
      h.text = text.trim();
    }
    try {
      trail[yes ? 'act' : 'tell']({
        do: 'answer',
        card,
        board,
        about: [h.shows ? 'api' : h.n ? 'send' : pane?.app === 'loop' ? 'loop' : 'ask-me-first'],
        by: 'person',
        who: e,
        said: yes ? 'yes' : 'no',
        ...(yes && text !== null ? { changed: true } : {}),
        asked: h.at,
        answered: now(),
      });
    } catch (err) {
      if (err.unwritten) return { status: 503, error: err.message };
      throw err;
    }
    chain.held.delete(card);
    if (chain.ticket && pane?.app !== 'loop') {
      tickets?.decided(chain.ticket, yes, h.text);
      if (yes)
        for (const c of chains.filter((x) => x.ticket === chain.ticket)) {
          c.agreed = true;
          keep(c);
        }
    }
    const row = q.start.run(e, card, h.at, h.why, '', JSON.stringify(h.parts)).lastInsertRowid,
      problem = yes ? '' : 'You said no.';
    if (yes) q.arrived.run(h.text, now(), now(), e, card);
    else failed(e, card, problem);
    done(chain, card, { row, answer: yes ? h.text : '', problem, said: 'Didn’t run: you said no.' });
    return { status: 200 };
  }

  return { sendOut, owed, lookAgain, hold, decide };
}
