import { haltedFor } from './halt.js';
import { FRAMES } from '../cards/painters.js';
import { picturesThrough, setOff } from '../../desk/cords/patch.js';
import { makeFillIn } from './fill-in.js';
import { ONLY_BOXES, hasBoxes, placedFor } from './ai-places.js';
// Cards that aren't answered by a text AI alone: a picture drawn, a chain inside a card, and a card that asks another.

/** Whether this run of a card is its person's own press on it: not a step of a chain, a loop, a timer, an agent's, or one done again after a restart. */
export const pressedOn = (chain, id) =>
  chain.pressed === true &&
  chain.from === id &&
  !chain.parent &&
  !chain.again &&
  !chain.loops.size &&
  !chain.ticket &&
  !Object.hasOwn(chain.out, id);

const MAX_WORDS = 32_000; // characters a picture may be described with

export function makeAiDraw(ai) {
  const {
    QUEUE,
    halted,
    RETRY,
    RETRY_LOOP,
    Trouble,
    album,
    now,
    q,
    chains,
    who,
    boardsOf,
    layoutOf,
    failed,
    picturesFor,
    styleFor,
    styled,
    keep,
    spend,
    end,
    go,
    tooLate,
    offFor,
    park,
    done,
    shown,
    cantJoin,
    patiently,
    comingIn,
    afford,
    pay,
    makerOf,
    make,
  } = ai;
  const fillIn = makeFillIn(ai);
  /** A Picture card: have a picture made from the text that came in and the card's own words, and keep it. What goes on is its id;
   *  the next card takes the picture itself from where it's kept (pictureFor). had: as in one(). */
  async function draw(chain, pane, why, layout, signal, me, had) {
    const { email } = chain,
      { id } = pane;
    let row = null,
      used = { in: 0, out: 0 },
      counts = 1,
      answer = '',
      problem = '',
      wait = null,
      paid = null;
    try {
      await null; // go() is still at work on this board
      const kept = pane.pinned && q.get.get(email, id)?.answer;
      if (kept && album?.has(email, kept)) {
        answer = kept;
        return;
      }
      if (had?.late) throw tooLate(had, email, pane);
      if (!album) throw new Trouble('Picture cards aren’t set up here.');
      const typed = had ? '' : q.get.get(email, id)?.ask.trim() || '',
        { ask, fills = [] } = had || (await fillIn(chain, layout, pane, typed));
      const over = chain.over?.card === id ? chain.over.parts : null,
        boxed = over?.find((p) => p.boxes);
      const parts = had
        ? had.parts
        : over
          ? over.filter((p) => !p.picture && !p.style && !p.boxes && !p.into)
          : await comingIn(chain, layout, id);
      const words = [...parts.map((p) => p.text.trim()), ask].filter(Boolean).join('\n\n');
      if (!words && !(over ? boxed : hasBoxes(layout, id)))
        throw new Trouble('Write what to show, or plug in some text first.');
      if (words.length > MAX_WORDS) throw new Trouble('That’s too much text for one picture. Plug in less.');
      if (signal.aborted) throw new Trouble('Stopped.');
      afford(chain, id);
      const maker = { ...(await makerOf(email, pane, pressedOn(chain, id))), email },
        later = { at: had?.at || now(), why, ask, parts: [...parts], fills },
        off = offFor(email, pane);
      if (off) {
        wait = { ...later, on: off };
        return;
      }
      const full = album.full(email);
      if (full) throw new Trouble(full);
      // Before anything is asked or taken: a maker that can't join them would leave some out without saying so.
      const several = over?.filter((p) => p.picture).length || picturesThrough(layout, id).length;
      if (several > (maker.joins || 1)) throw new Trouble(cantJoin(maker, several));
      const starts = await picturesFor(chain, id, layout, me, signal, maker.joins || 1);
      parts.unshift(...starts.map((s) => s.part));
      // A run done over gets the boxes it had, since they say which of its pictures is which.
      const placed = over ? boxed : placedFor(layout, id, starts);
      if (placed) parts.push(placed);
      const style = styleFor(email, layout, id);
      if (style) parts.push(styled(style));
      row = q.start.run(email, id, now(), why, ask, JSON.stringify([...parts, ...fills])).lastInsertRowid;
      q.runBy.run(maker.name, row);
      spend(chain, 1);
      paid = pay(chain, id, row);
      let made;
      try {
        made = await patiently(
          maker,
          {
            words: words || ONLY_BOXES,
            starts,
            placed,
            style,
            // The boxes were drawn in a shape, and in another they'd be somewhere else.
            frame: placed ? placed.frame : Object.hasOwn(FRAMES, pane.frame || '') ? pane.frame : 'square',
            fine: pane.fine === true,
          },
          signal,
          {
            waits: paid ? RETRY_LOOP : RETRY,
            onUse: (u) => {
              used = u;
            },
            onWent: (w) => q.went.run(JSON.stringify(w), row),
          },
          make,
        );
      } catch (err) {
        const gone = err.free && !signal.aborted && offFor(email, pane);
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
      answer = album.add(email, id, made, shown(email));
      if (!answer) throw new Trouble(`${maker.name} sent something that isn’t a picture Hetu can show.`);
      q.arrived.run(answer, now(), now(), email, id);
      q.by.run(maker.name, email, id);
      q.runBy.run(maker.name, row);
    } catch (err) {
      problem = signal.aborted ? 'Stopped.' : err instanceof Trouble ? err.message : 'Something went wrong here.';
      if (!signal.aborted && !(err instanceof Trouble)) console.error('picture card:', err);
      if (err.free) {
        counts = 0;
        if (paid) paid.spent--;
        if (row !== null) spend(chain, -1);
      }
      failed(email, id, problem, err);
    } finally {
      if (wait) park(chain, id, wait);
      else done(chain, id, { row, answer, problem, used, counts, outlet: 'image' });
    }
  }
  /** A chain card: run the cards of its board as a chain of their own, from the In card. giveBack() takes over when that ends. */
  async function inside(chain, pane, why, layout, signal, me) {
    const { email } = chain,
      { id } = pane;
    let row = null;
    try {
      const parts = await comingIn(chain, layout, id),
        text = parts.map((p) => p.text.trim()).join('\n\n');
      if (signal.aborted) throw new Trouble('Stopped.');
      const board = boardsOf(email).find((b) => b.id === pane.board);
      if (!board) throw new Trouble(pane.board ? 'That chain’s board is gone.' : 'Choose a chain first.');
      for (let c = chain; c; c = c.parent && chains.find((o) => o.id === c.parent.chain))
        if (c.board === board.id) throw new Trouble('This chain has itself inside, so it would never end.');
      const ins = board.layout.panes.filter((p) => p.app === 'enter'),
        first = [...new Set(ins.flatMap((p) => setOff(board.layout, p.id)))];
      if (!first.length) throw new Trouble(`Nothing is plugged into an In card on “${board.name}”.`);
      row = Number(q.start.run(email, id, now(), why, board.name, JSON.stringify(parts)).lastInsertRowid);
      for (const p of ins) q.arrived.run(text, now(), now(), email, p.id);
      const inner = {
        email,
        board: board.id,
        from: ins[0].id,
        ticket: chain.ticket,
        pressed: chain.pressed,
        meter: chain.meter,
        up: [...(chain.up || []), { board: chain.board, card: id }],
        agreed: chain.agreed,
        beside: chain.beside,
        given: Object.fromEntries(ins.map((p) => [p.id, text])),
        out: {},
        parent: { chain: chain.id, card: id, row },
        waiting: new Map(first.map((x) => [x, 'chain'])),
        running: new Map(),
        held: new Map(),
        away: new Map(),
        loops: new Map(),
      };
      inner.id = Number(q.addChain.run(email, board.id, '').lastInsertRowid);
      chains.push(inner);
      keep(inner);
      me.stop = () => stopInner(inner);
      me.inside = true;
      go(email, board.id);
    } catch (err) {
      const problem = err instanceof Trouble ? err.message : 'Something went wrong here.';
      if (!(err instanceof Trouble)) console.error('a chain card:', err);
      failed(email, id, problem);
      done(chain, id, { row, answer: '', problem });
    }
  }
  /** Run a board's cards once, for judge.js: what's in facts and words comes out of the In cards for that part, and only the facts
   *  set it off. Answers { reached: the ids of the Out cards something came to, problem, held: everything was stopped, before it or meanwhile }. */
  function consult(email, board, texts, ms) {
    const e = who(email);
    if (halted(e)) return Promise.resolve({ problem: haltedFor(e), held: true });
    const layout = layoutOf(e, board),
      ins = layout.panes.filter((p) => p.app === 'enter'),
      first = [...new Set(ins.filter((p) => p.part === 'facts').flatMap((p) => setOff(layout, p.id)))];
    if (!first.length) return Promise.resolve({ problem: 'Nothing is plugged into its In card.' });
    if (ins.some((p) => chains.filter((c) => c.email === e && c.board === board).length >= QUEUE))
      return Promise.resolve({ problem: 'Too many are waiting.' });
    return new Promise((answer) => {
      for (const p of ins) q.arrived.run(texts[p.part] || '', now(), now(), e, p.id);
      const c = {
        email: e,
        board,
        from: ins[0].id,
        beside: true,
        given: Object.fromEntries(ins.map((p) => [p.id, texts[p.part] || ''])),
        out: {},
        waiting: new Map(first.map((x) => [x, 'chain'])),
        running: new Map(),
        held: new Map(),
        away: new Map(),
        loops: new Map(),
      };
      const late = setTimeout(() => end(c), ms);
      c.tell = (stopped = '') => {
        clearTimeout(late);
        c.tell = null;
        answer({
          reached: layout.panes.filter((p) => p.app === 'leave' && c.out[p.id] === 'text').map((p) => p.id),
          problem: stopped || c.trouble || '',
          held: !!halted(e),
        });
      };
      c.id = Number(q.addChain.run(e, board, '').lastInsertRowid);
      chains.push(c);
      keep(c);
      go(e, board);
    });
  }
  const stopInner = (inner) => {
    if (chains.includes(inner)) end(inner);
  };
  /** A chain that ran for a chain card is over: that card gives out what reached its Out card. */
  function giveBack({ email, board, given, trouble, parent }, stopped = '') {
    const chain = chains.find((c) => c.id === parent.chain) || null,
      { card, row } = parent;
    if (!chain?.running.has(card)) return;
    const outs = (layoutOf(email, board)?.panes || [])
      .filter((p) => p.app === 'leave' && given[p.id] !== undefined)
      .map((p) => given[p.id])
      .filter(Boolean);
    const answer = outs.join('\n\n'),
      problem = stopped || (!outs.length && trouble) || '';
    if (problem) failed(email, card, problem);
    else {
      if (answer) q.arrived.run(answer, now(), now(), email, card);
      else failed(email, card, '');
      q.way.run(answer ? 'text' : 'none', null, email, card);
    }
    // Nothing reached Out, and nothing went wrong: it ended inside on purpose, so nothing goes on.
    done(chain, card, { row, answer, problem, outlet: answer ? 'text' : 'none', told: true }); // the card inside that failed was counted then
  }

  return { draw, inside, consult, stopInner, giveBack };
}
