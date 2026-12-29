// What leads to a card that sends something out (sends.js, api-calls.js): a yes to it covers every card and cord whose words can reach it, their prompts,
// their code and the notes among them. wiring() stands for all that, and eachTime() says when no such yes can be given.
import crypto from 'node:crypto';
import { joined } from '../../desk/boards/nest.js';
import { running } from '../../desk/agents/board-ai.js';
import { feeders, toolsOf, ways } from '../../desk/agents/uses.js';

/** The cards whose words change only when the board, a prompt, a note or its owner does. Any other kind is asked about each time: also those
 *  that hear or see, since anyone in the room or in a video can speak to them or hold up a text. */
const STEADY = new Set([
  'ai',
  'paint',
  'ask',
  'route',
  'chain',
  'enter',
  'leave',
  'send',
  'note',
  'button',
  'timer',
  'usage',
  'folder',
  'slider',
  'wave',
  'range',
  'mouse',
  'midi',
  'made',
  'pd',
  'key',
  'style',
  'places',
]);
/** What a yes doesn't look at in a card: where it sits, how it looks, and when it goes off. Anything else about it counts, so a setting that's new does too. */
const ASIDE = new Set([
  'x',
  'y',
  'w',
  'h',
  'fits',
  'collapsed',
  'sockets',
  'folded',
  'column',
  'arrange',
  'folder',
  'open',
  'view',
  'faces',
  'front',
  'names',
  'icon',
  'colour',
  'edge',
  'edgeColour',
  'value',
  'knob',
  'frozen',
  'keeps',
  'picks',
  'on',
  'busy',
  'every',
  'daily',
  'tz',
]);
const settings = (p) =>
  Object.entries(p)
    .filter(([k]) => !ASIDE.has(k))
    .sort(([a], [z]) => (a < z ? -1 : 1));
const sha = (v) => crypto.createHash('sha256').update(JSON.stringify(v)).digest('hex');
const who = (email) => String(email).toLowerCase();

/** The same as makeSends takes (sends.js). */
export function makeLeads({
  desk,
  stampOf = () => null,
  readNote = async () => null,
  asks = () => new Map(),
  strange = () => false,
  used = () => false,
  itemOn = () => '',
}) {
  /** What feeds a card, each as it runs (desk/agents/board-ai.js), so that a yes ends when the board's AI changes too. */
  const before = (e, card) => feeders(joined(desk.list(e).map(running)), card);
  /** Stands for the board's part and own, a list of what else the yes is to: all whose words can reach the card, by its cords. Not for where cards sit or how they look (ASIDE). */
  function onBoard(e, card, own, from = before(e, card)) {
    const said = asks(e),
      all = from.map(({ board, pane: p }) => [
        board.id,
        p.id,
        settings(p),
        p.made ? (stampOf(e, p.id) ?? null) : null,
        said.get(p.id) || '',
        board.layout.cables
          .filter((c) => c.to === p.id)
          .map((c) => [c.from, c.out, c.in])
          .sort(),
        ...(itemOn(e, p.id) ? [itemOn(e, p.id)] : []),
      ]);
    return sha([...own, all.sort((a, z) => (a[1] < z[1] ? -1 : 1))]);
  }
  /** The same with the notes among them. own(): read again once the notes are; null when there's nothing to say yes to, and then it's ''. Throws when a note can't be read. */
  async function wiring(e, card, own) {
    if (!own()) return '';
    const from = before(e, card),
      notes = [...new Set(from.flatMap((x) => [x.pane.piece, x.pane.opened?.piece]).filter(Boolean))].sort();
    const read = await Promise.all(
      notes.map(async (id) => {
        const n = await readNote(e, id);
        if (!n) throw new Error('a note can’t be read');
        return [id, n.version ?? n.head ?? null, n.title, n.body];
      }),
    );
    const is = own();
    return is ? `${onBoard(e, card, is)}.${sha(read)}` : '';
  }
  /** Why each time has to be asked about by itself: 'outside' (a stranger's words can reach the card), 'others' (words that change unseen), or ''. */
  function eachTime(email, card) {
    const e = who(email);
    if (strange(e, card)) return 'outside';
    return before(e, card).some(
      ({ board, pane: p }) =>
        p.id !== card && (!STEADY.has(p.app) || used(e, p.id) || toolsOf(board.layout, p.id).length),
    )
      ? 'others'
      : '';
  }
  /** The same for a card where only some cords matter. by(cord): whether what comes along it counts. closed(cords, cards): whether a stranger's words along them can do no harm,
   *  given every card on the way. */
  function eachInto(e, card, by, closed) {
    const boards = joined(desk.list(e).map(running)),
      cords = boards.flatMap((b) => ways(b.layout).filter((c) => c.to === card && by(c))),
      from = [...new Map(cords.flatMap((c) => feeders(boards, c.from)).map((x) => [x.pane.id, x])).values()].filter(
        (x) => x.pane.id !== card,
      );
    if (!cords.length) return '';
    const unseen = from.some(
      ({ board, pane: p }) => !STEADY.has(p.app) || used(e, p.id) || toolsOf(board.layout, p.id).length,
    );
    if (!strange(e, card)) return unseen ? 'others' : '';
    const panes = from.map((x) => x.pane);
    return !unseen && closed(cords, panes) ? '' : 'outside';
  }
  return { before, onBoard, wiring, eachTime, eachInto };
}
