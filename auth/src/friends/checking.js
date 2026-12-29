// What may still go to friends of the cards that are shown (shows.js), looked at with each save of a board and every 2 seconds.
import { feeders } from '../../desk/agents/uses.js';
import { joined } from '../../desk/boards/nest.js';
import { unread } from '../boards/unread.js';
import { SIGNALS, isResult } from './kinds.js';

/** isOn(show): whether it's still this one that's shown. together, writing, results: together.js, writing.js, results.js. */
export function makeChecking({ desk, writing, together, results, isOn }) {
  /** Look again at what may go: cards that are gone or closed leave, and those that something hidden reaches are held back. */
  function check(s) {
    s.marked = desk.locks.list(s.email).join();
    const e = s.email,
      all = joined(desk.list(e), true),
      layout = desk.list(e).find((b) => b.id === s.board)?.layout,
      there = new Set(layout?.panes.map((p) => p.id) || []),
      shut = new Set([...desk.privateCards(e), ...desk.rowCards(e), ...unread(desk, e).cards, ...desk.locks.list(e)]);
    drop(
      s,
      s.cards.filter((c) => !there.has(c.real) || shut.has(c.real)),
    );
    s.stacks = s.stacks.filter((x) => there.has(x.real) && !shut.has(x.real));
    const on = new Set(s.cards.map((c) => c.real)),
      read = new Set(s.cards.filter((c) => c.piece || isResult(c.kind)).map((c) => c.real));
    let moved = false;
    for (const c of s.cards) {
      // An inlet without a cord may still have what a hidden card gave it before.
      c.corded = new Set(layout.cables.filter((x) => x.to === c.real).map((x) => x.in));
      // A note goes as its words, which its owner ticked, so what else is plugged into it doesn't matter.
      // A signal card goes as what it's set to, which no cord changes.
      if (c.held || c.piece || SIGNALS.has(c.kind)) continue;
      const behind = feeders(all, c.real).map((x) => x.pane.id),
        fed = behind.some((id) => read.has(id));
      // What it got of a note or an answer it may have saved: that goes by the rules of those words too.
      if (fed && !c.fed) c.out = { ...c.out, saved: writing.within(e, c.out.saved) };
      c.fed ||= fed;
      const hidden = behind.filter((id) => !on.has(id)),
        held = !!hidden.length && !(c.include && hidden.every((id) => c.knew.includes(id) && !shut.has(id)));
      if (!held) continue;
      // It stays so until its owner updates it, also once the cord is pulled: what the hidden card gave it is still in it.
      c.held = moved = true;
      s.state.delete(c.id);
      c.out = { ...c.out, saved: null };
      c.result = null;
    }
    if (moved) s.streams.send({ held: s.cards.filter((x) => x.held).map((x) => x.id) });
    if (s.what.together) together.send(s);
    if (!s.stays) void results.look(s, layout?.panes || [], () => isOn(s));
  }
  function drop(s, list) {
    if (!list.length) return;
    s.cards = s.cards.filter((c) => !list.includes(c));
    for (const c of list) {
      s.state.delete(c.id);
      s.cords = s.cords.filter((x) => x[0] !== c.id && x[2] !== c.id);
      s.gone.push(c.id);
    }
    s.seen = s.seen.filter((id) => !s.gone.includes(id));
    if (s.gone.includes(s.hand?.card)) s.hand = null;
    s.streams.send({ gone: s.gone });
  }
  return { check, drop };
}
