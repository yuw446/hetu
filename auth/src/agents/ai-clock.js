import { PAINTER } from '../cards/painters.js';
import { asksOne, eventFor, setOff, watches } from '../../desk/cords/patch.js';
// What starts a chain by itself: timers, and what's new in an app.

const REST = 3600 * 1000; // a Usage card goes off at most once in this long

export function makeAiClock(ai) {
  const {
    due,
    reached,
    describe,
    desk,
    keysNow,
    whatsNew,
    tickets,
    feeds,
    allowed,
    isOwner,
    halted,
    now,
    usage,
    q,
    chains,
    who,
    left,
    boardsOf,
    layoutOf,
    failed,
    run,
    end,
    go,
    owed,
    painters,
    notFor,
    cannot,
    minds,
    reading,
  } = ai;
  const asksAi = (p) => p.app === 'chain' || (['ai', 'paint'].includes(p.app) && !p.pinned) || asksOne(p);
  function goOff(b, p, text, over) {
    q.meter.run(b.email, p.id, watches(p), over ? 1 : 0, now(), null);
    run(b.email, b.id, p.id, 'usage', text);
  }
  /** Set off the Usage cards that reached their limit since the last look: once each, and again only after being under it, and an hour. */
  let looking = false;
  function look(email = null) {
    if (looking) return;
    looking = true;
    try {
      const marks = new Map(q.meters.all().map((r) => [`${r.email} ${r.card}`, r]));
      for (const b of desk.withStarters())
        for (const p of b.layout.panes) {
          if (p.app !== 'usage' || !p.on || (email && b.email !== email) || !allowed(b.email)) continue;
          const key = `${b.email} ${p.id}`,
            mark = marks.get(key),
            what = watches(p),
            value = reading(b.email, b.id, p),
            over = value >= p.limit;
          marks.delete(key);
          // Just turned on, or set to something else: it waits for the limit to be reached from here.
          if (!mark || mark.what !== what) q.meter.run(b.email, p.id, what, over ? 1 : 0, null, null);
          else if (mark.owed) {
            if (left(b.email)) goOff(b, p, mark.owed, over);
          } else if (!over) {
            if (mark.over) q.meter.run(b.email, p.id, what, 0, mark.fired_at, null);
          } else if (!mark.over && !(mark.fired_at > now() - REST)) {
            const text = reached(p, value);
            if (left(b.email) || !setOff(b.layout, p.id).some((id) => asksAi(b.layout.panes.find((x) => x.id === id))))
              goOff(b, p, text, true);
            else q.meter.run(b.email, p.id, what, 1, mark.fired_at, text); // the day's runs are used up: it goes off once there are some
          }
        }
      if (!email) for (const r of marks.values()) q.dropMeter.run(r.email, r.card); // turned off, or gone
    } finally {
      looking = false;
    }
  }
  /** The same, once what's going on now is done: a run may end in the middle of starting others. */
  const later = new Set();
  function soon(email) {
    if (later.has(email)) return;
    later.add(email);
    queueMicrotask(() => {
      later.delete(email);
      try {
        look(email);
      } catch (e) {
        console.error('usage cards:', e);
      }
    });
  }
  /** A custom card asked Claude itself (keys.js), or a clip was made (shots.js), with a saved key: uses, or a failure. */
  function spent(email, card, { uses = [], failed = 0 }) {
    const e = who(email),
      b = boardsOf(e).find((x) => x.layout.panes.some((p) => p.id === card));
    if (!b || (!uses.length && !failed)) return;
    look(e);
    usage.add(e, {
      board: b.id,
      card,
      uses: uses.map((u) => ({ ...u, way: 'metered' })),
      runs: uses.length ? 1 : 0,
      failed,
    });
    soon(e);
  }
  // ---------- chains that start by themselves: timers, and something new in an app ----------
  /** Set off what is due. Called twice a minute, whether or not anyone has the board open. */
  let ticking = false;
  async function tick() {
    if (ticking) return; // the apps can be slow to answer
    ticking = true;
    for (const c of [...chains]) go(c.email, c.board); // chains from before a restart, and those whose board or card is gone
    try {
      look();
      for (const [k, { email, board, card }] of owed) {
        const p = layoutOf(email, board)?.panes.find((x) => x.id === card);
        if (p && feeds.early(email, p)) continue;
        owed.delete(k);
        if (p) run(email, board, card, 'timer');
      }
      const at = now(),
        marks = new Map(q.timers.all().map((r) => [`${r.email} ${r.pane}`, r])),
        watching = [];
      for (const { email, id, layout } of desk.withStarters())
        for (const p of layout.panes) {
          if (
            !p.on ||
            p.wait ||
            !['timer', 'arrival'].includes(p.app) ||
            !allowed(email) ||
            (p.app === 'arrival' && !isOwner(email))
          )
            continue; // a Look-for card's page does the looking
          const mark = marks.get(`${email} ${p.id}`);
          marks.delete(`${email} ${p.id}`);
          if (mark && p.app === 'arrival' && halted(email)) continue; // what's new waits until it may go on
          const event = p.app === 'arrival' ? eventFor(layout, p.id) : null,
            what = p.app === 'timer' ? (p.daily ? `${p.daily} ${p.tz}` : `every ${p.every}`) : event?.type || '';
          // Just turned on, or set to something else: it starts from now.
          if (!mark || mark.what !== what) q.timer.run(email, p.id, at, what);
          else if (event?.type === 'ticket') newTickets(email, id, p, layout);
          else if (p.app === 'arrival') {
            if (event) watching.push({ email, board: id, pane: p, since: mark.since, type: event.type });
          } else if (due(p, mark.since, at)) {
            q.timer.run(email, p.id, at, what);
            run(email, id, p.id, 'timer');
          }
        }
      for (const r of marks.values()) q.dropTimer.run(r.email, r.pane); // turned off, or gone
      await arrivals(watching);
    } finally {
      ticking = false;
    }
  }
  /** New feedback: a chain for each ticket, so each gets an answer of its own. Those that can't start yet wait for a later look. */
  function newTickets(email, board, pane, layout) {
    // Runs count once an AI is asked, so those of chains still on their way there are set aside.
    const room = left(email) - chains.filter((c) => c.email === email && (c.waiting.size || c.running.size)).length;
    if (!tickets || room <= 0) return;
    const waiting = tickets.toSort(),
      stuck = (text) => {
        if ((q.get.get(email, pane.id)?.problem || '') !== text) failed(email, pane.id, text);
      };
    const to = setOff(layout, pane.id).map((id) => layout.panes.find((p) => p.id === id)),
      all = minds(email),
      makers = painters(email);
    if (waiting.length && !to.length) return stuck('Plug it into a Semantic card first.');
    const asked = to
        .filter((p) => ['ai', 'paint'].includes(p.app) || asksOne(p))
        .map(
          (p) =>
            (p.app === 'paint'
              ? makers.find((m) => m.id === (p.who || PAINTER))
              : all.find((m) => m.id === (p.who || 'claude'))) || null,
        ),
      lacks = asked.findIndex((m) => !m?.ready);
    if (waiting.length && lacks >= 0) return stuck(cannot(asked[lacks]));
    const seen = waiting.length ? keysNow(email) : null,
      barred =
        seen &&
        to
          .map((p) => (['ai', 'paint', 'route'].includes(p.app) ? notFor(email, p, undefined, seen) : ''))
          .find(Boolean);
    if (barred) return stuck(barred);
    for (const t of waiting.slice(0, room)) {
      const r = run(email, board, pane.id, 'arrival', t.text, null, null, null, t.id);
      if (r.skipped) return;
      if (r.status !== 200) return stuck(r.error);
      tickets.sorting(t.id);
    }
    stuck('');
  }
  /** The tickets being sorted: Map(id → whether it waits for a yes). After the yes, a chain is at the work itself. */
  const sorted = () =>
    new Map(chains.filter((c) => c.ticket && (!c.agreed || c.held.size)).map((c) => [c.ticket, c.held.size > 0]));
  /** A ticket was moved by hand to state, or deleted (none): end the chains that are no longer wanted. One still being sorted
   *  has nothing left to ask; one Fran said yes to goes on while the ticket does, and ends when it's put off or back to new. */
  function letGo(ticket, state = '') {
    const over = (c) => (state === 'new' ? c.agreed : ['yes', 'doing', 'done'].includes(state) ? !c.agreed : true);
    for (const c of chains.filter((x) => x.ticket === ticket && over(x)))
      if (chains.includes(c)) {
        end(c);
        go(c.email, c.board);
      }
  }
  async function arrivals(watching) {
    // Once the day's runs are used up, what's new waits for a later look.
    const open = watching.filter((w) => left(w.email));
    if (!open.length) return;
    // Each asks for its own kind, from its own time: an answer holds only so many, and others' would crowd it out.
    for (const { email, board, pane, since, type } of open) {
      let nodes = null;
      try {
        nodes = whatsNew ? await whatsNew(since, type) : null;
      } catch (e) {
        console.error('what’s new:', String(e.message || e));
      }
      if (!nodes) {
        failed(email, pane.id, 'Your apps can’t be checked just now. It keeps trying.');
        continue;
      }
      const mine = nodes.filter((n) => n.type === type && Date.parse(n.first_at) > since);
      if (!mine.length) {
        if (q.get.get(email, pane.id)?.problem) failed(email, pane.id, '');
        continue;
      }
      // Several at once make one run, with all of them in it.
      const text = mine.map(describe).join('\n\n');
      q.timer.run(email, pane.id, Math.max(...mine.map((n) => Date.parse(n.first_at))), type);
      run(email, board, pane.id, 'arrival', text);
    }
  }

  return { look, soon, spent, tick, sorted, letGo };
}
