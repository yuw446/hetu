// One custom card's place taken over by another artifact, for an agent (board_swap_card): so that boards which each got a copy of one card can all
// use the latest. The card on the board stays the one it was: its id, and with it what it saved, its cords, place, size, stack and name.
//
// - Hetu compares the code itself and tells the agent, and Fran in what waits for a yes: the same, an older version of it, or different.
//   Different code only goes in when the agent says that it knows (different: true).
// - Nothing is lost on the way: what the card saved is kept as an older save first, and a cord or a socket on a stack that wouldn't fit refuses it all.
// - Where the card's words came from stays known: a mark on the artifact it leaves goes onto the card, for good (boards/strangers.js, agents/app-after.js).
// - It never widens what code may reach. Code that Fran hasn't let run, that asks sites, or that would come to rows, items or real lights is left to Fran.
import { portsOf } from '../../desk/cords/patch.js';
import { changesRows, isToolCord } from '../../desk/agents/uses.js';
import { statedIn } from '../../desk/custom/schema.js';
import { unread, UNREAD } from '../boards/unread.js';
import { bare } from './lineage.js';

/**
 * What the code on a card is to the code that takes its place: 'same', 'older' (one of the target's older versions), 'newer' (the target is one of
 * its own older versions, as when a swap is taken back) or 'different'. had, target: { version, code }. hads, targets: their versions, as [{ n, code }].
 */
export function kinship(had, hads, target, targets) {
  const was = (versions, now, code) => versions.some((v) => v.n < now.version && bare(v.code) === bare(code));
  if (bare(had.code) === bare(target.code)) return 'same';
  if (was(targets, target, had.code)) return 'older';
  return was(hads, had, target.code) ? 'newer' : 'different';
}

/** The sockets of a card that something hangs on: cords, also those into it from other boards, and what a stack shows. As [{ side, name }]. */
export function usedSockets(boards, id) {
  const used = new Map(),
    add = (side, name) => used.set(`${side} ${name}`, { side, name }),
    its = (end) => end.split('.').at(-1) === id;
  for (const { layout } of boards) {
    for (const c of layout.cables) {
      if (its(c.from) && !isToolCord(layout, c)) add('out', c.out);
      if (its(c.to)) add('in', c.in);
    }
    for (const face of layout.panes.flatMap((p) => p.faces || [])) {
      const [side, card, ...name] = face.split(' ');
      if (card === id) add(side, name.join(' '));
    }
  }
  return [...used.values()];
}

/** kit: what made.js gives its tools, with what only this needs in swaps. */
export function makeSwap(kit) {
  const { No, desk, q, get, artifact, sensitive, boardFor, done, whole, takesItem, checks, now, strangers } = kit,
    { paneOf, handed, rowsIn, older, room, carried, lineage } = kit.swaps;
  /** Why code for this card is Fran's to change, or ''. */
  function reach(e, board, card, ids) {
    if (desk.lampsFrom(e).has(card)) return 'It leads to a real light';
    if (changesRows(board.layout, [card]).some((x) => rowsIn(e, x) > 0))
      return 'It can change the rows of a Records card';
    if (ids.some((id) => takesItem(e, id) || handed(e, id))) return 'It has an item from Invento';
    const has = room.about(e, card);
    return has.most || has.n ? 'It keeps things in room of its own' : '';
  }
  function board_swap_card(e, a) {
    const b = boardFor(e, a.board),
      p = b.layout.panes.find((x) => x.id === a.card);
    if (!p) throw new No(`There’s no card ${a.card} on ${b.name}.`);
    if (desk.isLocked(e, b.id)) throw new No(desk.shutTo(e, b.id));
    sensitive(e, p.id);
    if (unread(desk, e).cards.has(p.id)) throw new No(UNREAD);
    const had = p.app === 'made' && get(e, p.made);
    if (!had) throw new No('Only a custom card can be swapped for another.');
    const next = artifact(e, a.artifact);
    if (next.id === had.id) throw new No('That card already uses this artifact.');
    if (had.held || next.held)
      throw new No('Code that came from someone else and that Fran hasn’t let run yet can’t be swapped.');
    if (had.hosts.length || next.hosts.length)
      throw new No(
        'One of the two asks a site or uses a key, which Fran allows for one card at a time. Fran swaps it on the desk.',
      );
    const no = reach(e, b, p.id, [had.id, next.id]);
    if (no) throw new No(`${no}, so its code is Fran’s to change. Nothing was swapped.`);

    const type = (ports, { side, name }) => ports[side].find((x) => x.name === name)?.type,
      was = portsOf(p),
      will = portsOf({ ...p, ...paneOf(next) }),
      lost = usedSockets(desk.all(e), p.id).filter((s) => !type(will, s) || type(will, s) !== type(was, s));
    if (lost.length)
      throw new No(
        `${next.name} hasn’t these sockets that are in use: ${lost.map((s) => `${s.side === 'in' ? 'inlet' : 'outlet'} "${s.name}"`).join(', ')}. Nothing was swapped.`,
      );
    const code = kinship(had, q.whole.all(e, had.id), next, q.whole.all(e, next.id));
    if (code === 'different' && next.given)
      throw new No(
        `${next.name} came from someone else, and its code isn’t what this card runs. Fran swaps it on the desk.`,
      );
    if (code === 'different' && a.different !== true)
      throw new No(
        `The code of these two differs, and ${had.name} isn’t an older version of ${next.name} that Hetu knows of. Read both with artifact_get. If ${next.name} does all that this card does and reads what it saved, say different: true.`,
      );
    if (checks.current(e, next.id, p.id) && !statedIn(next.code).converts)
      throw new No(`What this card saved doesn’t fit what ${next.name} states in hetu/saves. Nothing was swapped.`);
    const theirs = strangers(e),
      stranger = theirs.card(p, b);
    return whole(() => {
      const r = q.card.get(e, p.id),
        saved = r?.state || 'null';
      if (older.before(e, p.id, saved, { made: had.id, code: had.version, at: r?.updated_at }) === null)
        throw new No('There’s no room to keep what the card has saved, so it wasn’t swapped.');
      done(
        desk.change(e, b.id, (layout) => {
          const x = layout.panes.find((y) => y.id === p.id);
          for (const k of Object.keys(paneOf(had))) delete x[k];
          Object.assign(x, { made: next.id }, paneOf(next));
          if (x.api === undefined) delete x.api;
        }),
      );
      // What the card saved may be a stranger's words, or an agent's from a day with an outside app. That stood on the artifact it leaves, so now it stands on the card.
      if (stranger) desk.markGiven(e, [p.id], theirs.conn(p, b));
      carried(e, had.id, p.id);
      lineage.swapped(e, p.id, had.id, next.id); // the story of the one goes on from the other's
      // A row for one that saved nothing too: a page that's still open with the old code hears by its turn that it may not save over this.
      const outs = Object.entries(JSON.parse(r?.outs || '{}')).filter(([name]) =>
        next.ports.out.some((o) => o.name === name),
      );
      q.saveCard.run(e, p.id, saved, JSON.stringify(Object.fromEntries(outs)), '', r?.called || '', now());
      q.turned.run(e, p.id);
      return {
        board: { id: b.id, name: b.name },
        card: p.id,
        artifact: next.id,
        name: next.name,
        code,
        saved: saved === 'null' ? 'The card had saved nothing.' : 'What the card saved is still in it.',
        before: { artifact: had.id, name: had.name },
        next: 'The old artifact and its versions are kept. To undo this, swap the card back to the artifact in before.',
      };
    });
  }
  return { board_swap_card };
}
