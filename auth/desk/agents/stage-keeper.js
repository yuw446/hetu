// Keeps, for the open board, how far each AI card's run is: the presses of Run that aren't answered yet, and what stage.js said of each card last.
import { stageOf } from './stage.js';

/** cardOf(id): what the server says of a card. inLine(id): whether it waits for its turn. mine(p): whether it's for one of their computers. jobOf(id): its
 *  job there. shown() draws the tags again, refresh() asks the server. */
export function makeStages({ cardOf, pane, inLine, mine, jobOf, shown, refresh }) {
  const sent = new Map(), // the cards whose Run was pressed → true until that's answered, then false until the server's news of it is here
    stages = new Map(); // a card → how far its run was, as stage() said last
  /** A press of Run goes to the server, or was answered (ok: it was taken). Gives back `on`. */
  function sending(id, on, ok = true) {
    if (on) sent.set(id, true);
    else if (ok) sent.set(id, false);
    else sent.delete(id);
    shown();
    if (!on && ok) refresh();
    return on;
  }
  /** Before the server is asked: gives what to call with its news, which forgets the presses that were answered by then. */
  function asking() {
    const answered = [...sent].filter(([, on]) => !on).map(([id]) => id);
    return () => {
      for (const id of answered) if (sent.get(id) === false) sent.delete(id);
    };
  }
  /** How far a card's run is (stage.js), or null when it isn't at work or stands in a line. */
  function stage(id) {
    const c = cardOf(id),
      p = pane(id);
    const is =
      p && !(c?.state === 'running' && inLine(id)) && (p.app !== 'route' || p.by)
        ? stageOf({ app: p.app, c, sending: sent.has(id), mine: mine(p), at: jobOf(id), had: stages.get(id) })
        : null;
    if (is) stages.set(id, is);
    else stages.delete(id);
    return is;
  }
  return { sending, asking, stage };
}
